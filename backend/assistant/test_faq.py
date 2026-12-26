"""Réponse rapide : les questions fréquentes reconnues par mots-clés reçoivent leur réponse enregistrée, sans l'IA."""

from pathlib import Path
from unittest import mock

from django.conf import settings
from django.test import SimpleTestCase, TestCase, override_settings

from sang.tests.helpers import make_donor
from users.tests.factories import api_client

from .faq import FREQUENT, OFF_TOPIC, frequent_reply, match_base, match_frequent
from .test_donor_assistant import SETTINGS, URL, audio, transcription

# Questions de base dites simplement (avec les orthographes de Scribe) : l'application y répond seule.
BASE = {
    'Fan laa mën a joxe deret ?': 'where',
    'Ana centre bi gën a jege ?': 'where',
    'Dama bëgg joxe deret': 'where',
    'Fan la mën a xose dereet?': 'where',
    'Ndax mën naa joxe deret tey ?': 'eligibility',
    'Ndax mën na joxe?': 'eligibility',
    'Kañ laa mën a joxaat ?': 'eligibility',
    'Naka laay waajalee ?': 'prepare',
    'Naka lay waajalu?': 'prepare',
    'Lan laa wara def laata may joxe ?': 'prepare',
    'Am na ku soxla deret ?': 'alerts',
    'Ana alerte yi ?': 'alerts',
}

# Un détail de plus : l'IA répond.
NOT_BASE = (
    'Fan laa mën a joxe deret ci Thiès ?',  # un lieu
    'Fan la CNTS nekk ?',  # un centre précis
    'Ndax mën naa joxe ëllëg ?',  # un jour
    'Lu tax mënuma joxe ?',  # pourquoi
    'Dama feebar, ndax mën naa joxe ?',  # sa santé
    'Dama am, ndax mën na joxe?',  # Scribe pour « Dama ëmb » (enceinte)
    'Où est-ce que je peux donner mon sang ?',  # en français : l'IA répond en français
    'Ba kañ la centre bi di ubbi ?',
)

# Ce qu'ElevenLabs Scribe a vraiment écrit en écoutant les questions enregistrées
# (le wolof y est écrit à sa façon : « dereet », « xose », « nata », « cmts »…).
HEARD = {
    'Xose deret, ay gnaata minute lay jël?': 'duree',
    'Nata waxtu la wara def ca centre ba?': 'duree',
    'Ndax joxe dereet dafay metti?': 'douleur',
    'Pousseau bi ndax dafay metti?': 'douleur',
    'Ndax warna lekk, laata may joxe?': 'manger_avant',
    'Mën na ñëw joxe te lekkuma dara': 'manger_avant',
    'Lan la wara def? Bu ma joxe ba noppi': 'apres_don',
    'Ginnaaw may bi, naka la wara def?': 'apres_don',
    'Bu maa joxe ndax dina son?': 'fatigue',
    'Ndax goxé déret dafay sonal?': 'fatigue',
    'Ñaat deret lañuy jël?': 'quantite',
    'Ndax dañuy jël dere bu bari': 'quantite',
    'Lan la ñuy def ak sa ma déret?': 'utilite',
    'Deret bi maa joxe, kan laay dimba li?': 'utilite',
    'Ndax dañuy feeñ ñi joxe dereet': 'paiement',
    'Bu ma joxe, ndax dañu may jox xaalis': 'paiement',
    'Ndax mën na am feebar bu ma joxe deret?': 'maladie_don',
    'Ndax joxe déret dafa woor?': 'maladie_don',
    'Ñaata yoon laa mën a joxe ci benn at?': 'frequence',
    'Ci benn at, ñatta yoon lañuy joxe dereet?': 'frequence',
    'Ñaata weer la wara xaar ba joxaat?': 'delai',
    'Digante ñaari maaye. Ñata weerla?': 'delai',
    'Kan mën a joxe dee ret?': 'conditions',
    'Lan lañu wara am ngir joxe dereet?': 'conditions',
    'Xamuma sama groupe sanguin': 'groupe_inconnu',
    'Ndax mën na joxe té xamu ma sama groupe': 'groupe_inconnu',
    'Ndax mën na ñëw ak sa ma xarit?': 'accompagnant',
    'Sama xarit bëg na joxe itam, ndax mën na ñëw.': 'accompagnant',
    'Laan moy CMTS?': 'cnts',
    'CNTS, lan la ñuy defa?': 'cnts',
    'Dama am palu ndax mën na joxe?': 'palu',
    'Sama yaram dafa tang, ndax mën na joxe deret': 'palu',
    'Dama y naan garab, ndax mën na joxe?': 'medicaments',
    'Jigeen ju ëm, ndax mën na joxe deret.': 'enceinte',
    'Dama nekk ci sama règle, ndax mën na joxe': 'regles',
    'Bu maa defee tatouage, gnaata weer la wara xaar?': 'tatouage',
    'Ku am tension, ndax mën na joxe deret.': 'tension',
    'Sama yaram baaxul dara': 'malaise',
    'Dama fii bar lol, dama bëgg daanu': 'malaise',
    'Dama bëgg wax ak benn docteur': 'docteur',
    'Am naa alerte, naka lay def?': 'alerte',
    'Dama bëggu wo centre bi.': 'appeler',
    'Naka lay wó hopital bi?': 'appeler',
    'Jere juf': 'merci',
    'Jërëjëf lool, yaang yi baax': 'merci',
    'Salam Alaikum': 'salut',
    'Assalamu alaykum. Nanga def?': 'salut',
}

# Questions écrites (pas encore entendues par Scribe) : allaitement, jeûne, peur, âge, travail après le don.
WRITTEN = {
    'Damay nàmpal, ndax mën naa joxe ?': 'allaitement',
    'Damay woor, ndax mën naa joxe deret ?': 'jeune',
    'Ci weeru koor, ndax mën naa joxe ?': 'jeune',
    'Dama ragal pikiir bi, lan laa wara def ?': 'peur_aiguille',
    'Dama ragal puso bi': 'peur_aiguille',
    'Fukk ak juróom ñaari at laa am, ndax mën naa joxe ?': 'conditions',
    'Am naa 17 at, ndax mën naa joxe deret ?': 'conditions',
    'Su ma joxee deret ba pare, ndax mën naa liggéey ?': 'apres_don',
}

# Réponses fréquentes dont le MP3 n'est pas encore enregistré : la voix générée les dit en attendant.
A_ENREGISTRER = set()

# Pas de réponse fréquente : les quatre questions de base, les questions sur
# les données du donneur, le français, et les cas où le doute est permis.
NOT_FREQUENT = (
    'Fan laa mën a joxe deret ?',
    'Ndax mën naa joxe ?',
    'Kañ laa mën a joxaat ?',
    'Naka laay waajalee ?',
    'Ana alerte yi ?',
    'Lan laa wara def laata joxe ?',
    'Ba kañ la centre bi di ubbi ?',
    'Sama groupe sanguin, lan la ?',
    'Fan la CNTS nekk ?',
    # « Je suis malade, puis-je donner ? » n'est pas « Attrape-t-on une maladie en donnant ? ».
    'Dama feebar, ndax mën naa joxe ?',
    'Ndax wóor na ne mën naa joxe tey ?',
    'Est-ce que ça fait mal ?',
    'Combien de temps dure un don ?',
    # Salut ou merci suivi d'une vraie question : c'est la question qui compte.
    'Salaam aleekum, fan laa mën a joxe deret ci Pikine ?',
    'Jërëjëf, kañ laa mën a joxaat ?',
    # Dépend de son groupe : l'IA répond avec « son_sang_peut_aller_a ».
    'Ñan lañu mën a jox sama deret ?',
    # « Benn at » est une durée, pas un âge.
    'Am naa benn at ginnaaw sama maye bu jëkk, ndax mën naa joxaat ?',
)


class FrequentMatchTests(SimpleTestCase):
    def test_transcriptions_de_scribe(self):
        for heard, expected in HEARD.items():
            with self.subTest(heard=heard):
                found = match_frequent(heard)
                self.assertEqual(found.id if found else None, expected)

    def test_questions_ecrites(self):
        for written, expected in WRITTEN.items():
            with self.subTest(written=written):
                found = match_frequent(written)
                self.assertEqual(found.id if found else None, expected)

    def test_questions_qui_partent_vers_l_ia(self):
        for question in NOT_FREQUENT:
            with self.subTest(question=question):
                self.assertIsNone(match_frequent(question))

    def test_sujet_precis_avant_question_generale(self):
        # « ñaata weer … xaar » est aussi une question de délai : le tatouage l'emporte.
        self.assertEqual(match_frequent('Bu ma defee tatouage, ñaata weer laa wara xaar ?').id, 'tatouage')

    def test_reponse_de_l_api(self):
        entry = match_frequent('Alerte bi, lan laa wara def ?')
        answer = frequent_reply(entry)
        self.assertEqual(answer['carte'], 'alerts')
        self.assertEqual(answer['reponse']['clip'], 'assistant_alerte')
        self.assertEqual(answer['reponse']['langue'], 'wo')
        self.assertEqual(answer['source'], 'frequente')
        self.assertEqual(len(answer['suggestions']), 2)

    def test_chaque_reponse_a_son_enregistrement(self):
        folder = Path(settings.BASE_DIR).parent / 'mobile' / 'assets' / 'audio' / 'wo'
        if not folder.is_dir():
            self.skipTest("Application mobile absente (backend seul).")
        for entry in (*FREQUENT, OFF_TOPIC):
            with self.subTest(clip=entry.clip):
                recorded = (folder / f'{entry.clip}.mp3').is_file()
                if entry.id in A_ENREGISTRER:
                    # Enregistré : le retirer de A_ENREGISTRER, pour que ce test le surveille.
                    self.assertFalse(recorded, f"{entry.clip}.mp3 existe : retirer '{entry.id}' de A_ENREGISTRER.")
                else:
                    self.assertTrue(recorded)

    def test_hors_sujet_jamais_par_mots_cles(self):
        self.assertEqual(OFF_TOPIC.cues, ())
        self.assertIsNone(match_frequent('Jéggalu, ci mbirum maye deret rekk laa lay mën a dimbali.'))


class BaseQuestionTests(SimpleTestCase):
    def test_question_de_base_dite_simplement(self):
        for text, card in BASE.items():
            with self.subTest(text=text):
                self.assertEqual(match_base(text), card)

    def test_un_detail_de_plus_pour_l_ia(self):
        for text in NOT_BASE:
            with self.subTest(text=text):
                self.assertIsNone(match_base(text))

    def test_secours_sans_ia_aussi_en_francais(self):
        simple = {
            'Où est-ce que je peux donner mon sang ?': 'where',
            'Quel est le centre le plus proche ?': 'where',
            'Est-ce que je peux donner ?': 'eligibility',
            'Quand puis-je redonner ?': 'eligibility',
            'Comment me préparer ?': 'prepare',
            'Il y a des urgences ?': 'alerts',
            **BASE,
        }
        for text, card in simple.items():
            with self.subTest(text=text):
                self.assertEqual(match_base(text, french=True), card)
        # Un seul mot-clé ne fait pas une question de base.
        for text in ('Qui sera le prochain président ?', 'Je veux un rendez-vous chez le dentiste', *NOT_BASE[:-2]):
            with self.subTest(text=text):
                self.assertIsNone(match_base(text, french=True))

    def test_questions_frequentes_jamais_prises_pour_une_question_de_base(self):
        for heard in HEARD:
            with self.subTest(heard=heard):
                self.assertIsNone(match_base(heard))


@override_settings(**SETTINGS)
class FrequentAnswerApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.donor = make_donor('awa', 'O+', sex='F')

    def test_question_ecrite_sans_appel_a_l_ia(self):
        with mock.patch('assistant.connexions.urlopen') as call:
            response = api_client(self.donor.user).post(URL, {'texte': 'Ndax joxe deret dafay metti ?'}, format='json')
        call.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['source'], 'frequente')
        self.assertFalse(response.data['enregistree'])
        self.assertEqual(response.data['reponse']['clip'], 'assistant_douleur')
        self.assertTrue(response.data['reponse']['wolof'].startswith('Déedéet'))
        self.assertEqual(response.data['retenu'], [])

    def test_question_parlee_seule_la_transcription(self):
        heard = transcription('Ñaata weer la wara xaar ba joxaat?')
        with mock.patch('assistant.connexions.urlopen', side_effect=[heard]) as call:
            response = api_client(self.donor.user).post(URL, {'audio': audio()}, format='multipart')
        self.assertEqual(call.call_count, 1)  # ElevenLabs, puis rien d'autre
        self.assertEqual(response.data['reponse']['clip'], 'assistant_delai')
        self.assertEqual(response.data['transcript'], 'Ñaata weer la wara xaar ba joxaat?')

    @override_settings(GEMINI_API_KEY='', GROK_API_KEY='')
    def test_sans_ia(self):
        response = api_client(self.donor.user).post(URL, {'texte': 'Lan mooy CNTS ?'}, format='json')
        self.assertEqual(response.data['reponse']['clip'], 'assistant_cnts')

