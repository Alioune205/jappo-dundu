"""Assistant du donneur avec l'IA : contexte envoyé, réponse dans la langue du donneur, voix générée, replis."""

import io
import json
import shutil
import tempfile
import time
import urllib.error
from datetime import timedelta
from unittest import mock

from asgiref.sync import async_to_sync
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.signals import request_finished
from django.db import close_old_connections
from django.test import TestCase, override_settings
from django.utils import timezone

from sang.tests.helpers import make_donor, make_request
from users.tests.factories import api_client, make_facility

from . import memory, speech
from .donor_assistant import BASE_FRENCH, FRENCH_CHOSEN
from .faq import OFF_TOPIC
from .views import _async_chunks

URL = '/api/assistant/voix/'
MEMORY_URL = '/api/assistant/voix/memoire/'
SETTINGS = {
    'ELEVENLABS_API_KEY': 'cle-elevenlabs',
    'ELEVENLABS_VOICE_ID': '',
    'GEMINI_API_KEY': 'cle-gemini',
    'GROK_API_KEY': '',
    'ASSISTANT_DONOR_GEMINI_MODELS': 'gemini-rapide',
    'ASSISTANT_DONOR_TIMEOUT_SECONDS': 6,
}


def http_reply(payload):
    response = mock.MagicMock()
    response.__enter__.return_value = io.BytesIO(json.dumps(payload).encode())
    return response


def transcription(text):
    return http_reply({'text': text, 'language_code': 'wol'})


def gemini(answer):
    text = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
    return http_reply({'candidates': [{'content': {'parts': [{'text': text}]}}]})


def grok(answer):
    return http_reply({'choices': [{'message': {'content': json.dumps(answer, ensure_ascii=False)}}]})


def mp3(data=b'ID3 voix'):
    response = mock.MagicMock()
    response.__enter__.return_value = io.BytesIO(data)
    return response


HOURS = {
    'langue': 'fr',
    'wolof': 'Hôpital A dafa ubbi ba juróom ñetti waxtu.',
    'francais': "L'hôpital A est ouvert jusqu'à 17 h.",
    'carte': 'where',
    'standard': False,
    'suggestions': [
        {'fr': 'Comment me préparer ?', 'wo': 'Naka laay waajalu ?'},
        {'fr': 'Quand puis-je redonner ?', 'wo': 'Kañ laa mën a joxaat ?'},
        {'fr': '', 'wo': 'incomplète'},
        'pas un objet',
        {'fr': 'Une de trop ?', 'wo': 'Benn bu ëpp ?'},
        {'fr': 'Encore une ?', 'wo': 'Beneen ?'},
    ],
}

WHERE_WOLOF = {
    'langue': 'wo',
    'wolof': 'Centre bi la gën a jege, mooy hôpital A.',
    'francais': "Le centre le plus proche est l'hôpital A.",
    'carte': 'where',
    'standard': True,
    'suggestions': [{'fr': 'Puis-je donner ?', 'wo': 'Ndax mën naa joxe ?'}],
}


def sent_context(request):
    """Données jointes à la question envoyée à Gemini."""
    prompt = json.loads(request.data)['contents'][-1]['parts'][0]['text']
    return json.loads(prompt.split('\n', 1)[1].rsplit('\n\nQuestion du donneur', 1)[0])


def close_response(response):
    """Ferme une réponse en flux (la voix) comme le client de test de Django.

    Un ``response.close()`` direct envoie le signal de fin de requête avec
    close_old_connections branché : sous PostgreSQL (intégration continue), il
    coupe la connexion ouverte par la transaction du test, et tous les tests
    suivants échouent (« connection already closed »). SQLite en mémoire
    ignore cette fermeture, d'où des tests verts en local.
    """
    request_finished.disconnect(close_old_connections)
    try:
        response.close()
    finally:
        request_finished.connect(close_old_connections)


def audio(content=b'\x00\x00\x00\x18ftypM4A question'):
    return SimpleUploadedFile('question.m4a', content, content_type='audio/mp4')


@override_settings(**SETTINGS)
class DonorAssistantTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.near = make_facility("Hôpital A", east_km=2, opening_hours='8 h - 17 h', phone_number='+221338000000')
        cls.far = make_facility("Hôpital B", east_km=40)
        cls.closed = make_facility("Hôpital fermé", east_km=1, is_active=False)
        make_request(cls.near, blood_group='O+', units_needed=3, urgency='critical')
        make_request(cls.near, blood_group='O-', units_needed=1)  # un donneur O+ ne peut pas donner à O-
        cls.donor = make_donor('awa', 'O+', sex='F')

    def setUp(self):
        self.cache_dir = tempfile.mkdtemp()
        patcher = override_settings(ASSISTANT_TTS_CACHE_DIR=self.cache_dir)
        patcher.enable()
        self.addCleanup(patcher.disable)
        self.addCleanup(shutil.rmtree, self.cache_dir, ignore_errors=True)

    def ask_voice(self, *responses, **fields):
        with mock.patch('assistant.connexions.urlopen', side_effect=list(responses)) as call:
            response = api_client(self.donor.user).post(URL, {'audio': audio(), **fields}, format='multipart')
        return response, call

    def ask_text(self, text, *responses, **fields):
        with mock.patch('assistant.connexions.urlopen', side_effect=list(responses)) as call:
            response = api_client(self.donor.user).post(URL, {'texte': text, **fields}, format='json')
        return response, call

    # --- Réponse de l'IA -----------------------------------------------------

    def test_question_libre_en_francais(self):
        response, call = self.ask_voice(transcription("Jusqu'à quelle heure c'est ouvert ?"), gemini(HOURS))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {
                'transcript': "Jusqu'à quelle heure c'est ouvert ?",
                'carte': 'where',
                'centre': None,
                'enregistree': False,
                'reponse': {
                    'langue': 'fr',
                    'wolof': HOURS['wolof'],
                    'francais': HOURS['francais'],
                    # Réponse de l'IA : pas d'enregistrement de l'application.
                    'clip': None,
                    # Pas d'ELEVENLABS_VOICE_ID : la réponse s'affiche sans voix.
                    'audio': None,
                },
                # Suggestions incomplètes écartées, trois au plus.
                'suggestions': HOURS['suggestions'][:2] + [HOURS['suggestions'][4]],
                'source': 'gemini',
                'retenu': [],
            },
        )
        self.assertEqual(call.call_count, 2)  # transcription, puis Gemini

    def test_donnees_envoyees_a_gemini(self):
        self.donor.last_donation_date = timezone.localdate() - timedelta(days=30)
        self.donor.save()
        _, call = self.ask_voice(transcription('Ndax mën naa joxe ëllëg ?'), gemini(HOURS))
        request = call.call_args_list[1].args[0]
        self.assertIn('gemini', request.full_url)
        self.assertEqual(request.headers['X-goog-api-key'], 'cle-gemini')
        body = json.loads(request.data)
        self.assertEqual(body['generationConfig']['responseMimeType'], 'application/json')
        self.assertIn('Tu es Jappo', body['systemInstruction']['parts'][0]['text'])
        prompt = body['contents'][-1]['parts'][0]['text']
        self.assertTrue(prompt.endswith('Question du donneur : Ndax mën naa joxe ëllëg ?'))
        context = sent_context(request)
        self.assertEqual(context['donneur']['prenom'], 'Awa')
        self.assertEqual(context['donneur']['groupe_sanguin'], 'O+')
        self.assertFalse(context['donneur']['peut_donner_aujourd_hui'])
        self.assertCountEqual(context['donneur']['son_sang_peut_aller_a'], ['O+', 'A+', 'B+', 'AB+'])
        self.assertEqual(context['donneur']['dons_enregistres'], 0)
        # Femme : quatre mois (120 jours) après le dernier don.
        expected = (timezone.localdate() + timedelta(days=90)).strftime('%d/%m/%Y')
        self.assertEqual(context['donneur']['prochain_don_possible'], expected)
        self.assertEqual(context['position'], 'profil')
        # Établissements actifs les plus proches, avec ce que l'écran affiche.
        self.assertEqual([c['nom'] for c in context['centres_proches']], ['Hôpital A', 'Hôpital B'])
        self.assertEqual(context['centres_proches'][0]['horaires'], '8 h - 17 h')
        self.assertEqual(context['centres_proches'][0]['distance_km'], 2.0)
        # Seules les demandes compatibles avec un donneur O+.
        self.assertEqual(len(context['alertes_proches']), 1)
        self.assertEqual(context['alertes_proches'][0]['groupe_demande'], 'O+')
        self.assertEqual(context['alertes_proches'][0]['poches_manquantes'], 3)

    def test_position_du_telephone_puis_inconnue(self):
        _, call = self.ask_text('Fan laa mën a joxe ëllëg ?', gemini(HOURS), latitude=10.0, longitude=-12.0)
        context = sent_context(call.call_args.args[0])
        self.assertEqual(context['position'], 'téléphone')
        self.assertEqual(context['centres_proches'], [])  # aucun centre à 150 km de ce point

        self.donor.latitude = self.donor.longitude = None
        self.donor.save()
        _, call = self.ask_text('Fan laa mën a joxe ëllëg ?', gemini(HOURS))
        context = sent_context(call.call_args.args[0])
        self.assertEqual((context['position'], context['centres_proches']), ('inconnue', []))

    def test_question_de_base_en_wolof_garde_l_enregistrement(self):
        # Question de base que les mots-clés laissent à l'IA (« xam ») : l'IA la reconnaît.
        response, _ = self.ask_voice(transcription('Dama bëgg xam fan laa mën a joxe deret.'), gemini(WHERE_WOLOF))
        self.assertEqual(response.data['carte'], 'where')
        self.assertTrue(response.data['enregistree'])
        self.assertIsNone(response.data['reponse'])
        self.assertEqual(response.data['suggestions'], WHERE_WOLOF['suggestions'])

    def test_question_de_base_en_francais_repond_en_francais(self):
        answer = {**WHERE_WOLOF, 'langue': 'fr'}
        response, _ = self.ask_voice(transcription('Où donner mon sang ?'), gemini(answer))
        self.assertFalse(response.data['enregistree'])
        self.assertEqual(response.data['reponse']['francais'], WHERE_WOLOF['francais'])

    # --- Français choisi dans l'application --------------------------------------

    def test_francais_choisi_micro_et_reponse_en_francais(self):
        # L'IA se trompe de langue : la réponse reste celle choisie par le donneur.
        answer = {**HOURS, 'langue': 'wo'}
        response, call = self.ask_voice(transcription("Jusqu'à quelle heure c'est ouvert ?"), gemini(answer), langue='fr')
        self.assertEqual(response.status_code, 200)
        stt, ai = (c.args[0] for c in call.call_args_list)
        self.assertIn(b'name="language_code"\r\n\r\nfra\r\n', stt.data)
        prompt = json.loads(ai.data)['contents'][-1]['parts'][0]['text']
        self.assertTrue(prompt.endswith(FRENCH_CHOSEN))
        self.assertEqual(sent_context(ai)['donneur']['prenom'], self.donor.user.first_name or None)
        self.assertEqual(response.data['reponse']['langue'], 'fr')
        self.assertEqual(response.data['reponse']['francais'], HOURS['francais'])

    def test_francais_choisi_question_de_base_a_l_ia(self):
        # En wolof, cette question a sa réponse enregistrée ; en français, l'IA la dit en français.
        response, call = self.ask_text('Fan laa mën a joxe deret ?', gemini(WHERE_WOLOF), langue='fr')
        self.assertEqual(call.call_count, 1)
        self.assertEqual(response.data['carte'], 'where')
        self.assertFalse(response.data['enregistree'])
        self.assertEqual(response.data['reponse']['langue'], 'fr')
        self.assertEqual(response.data['reponse']['francais'], WHERE_WOLOF['francais'])

    def test_francais_choisi_reponse_frequente_et_hors_sujet(self):
        response, call = self.ask_text('Ñaata weer la wara xaar ba joxaat?', langue='fr')
        self.assertEqual(call.call_count, 0)  # réponse rapide, sans l'IA
        said = response.data['reponse']
        self.assertEqual((said['langue'], said['clip']), ('fr', None))  # voix générée, pas l'enregistrement wolof
        self.assertTrue(said['francais'])

        response, _ = self.ask_text('Qui a gagné le match hier ?', gemini({**HOURS, 'hors_sujet': True}), langue='fr')
        said = response.data['reponse']
        self.assertEqual((said['langue'], said['francais'], said['clip']), ('fr', OFF_TOPIC.francais, None))

    def test_salutation_et_tatouage_dits_en_francais(self):
        for question, start in (('Bonjour', 'Bonjour'), ('Bonsoir docteur', 'Bonjour'), ("J'ai un tatouage, je peux donner ?", 'Après un tatouage')):
            with self.subTest(question):
                response, call = self.ask_text(question)
                self.assertEqual(call.call_count, 0)  # tout de suite, sans l'IA
                said = response.data['reponse']
                self.assertEqual((said['langue'], said['clip']), ('fr', None))
                self.assertTrue(said['francais'].startswith(start), said['francais'])
                self.assertIsNone(response.data['carte'])  # pas de carte qui dirait le contraire
        # Un vrai sujet en plus : l'IA répond à l'ensemble.
        _, call = self.ask_text("J'ai un tatouage et je prends des médicaments, je peux donner ?", gemini(HOURS))
        self.assertEqual(call.call_count, 1)

    def test_francais_choisi_sans_ia(self):
        with override_settings(GEMINI_API_KEY=''):
            response, call = self.ask_text('Où est-ce que je peux donner ?', langue='fr')
            unknown, _ = self.ask_text('Qui sera le prochain président ?', langue='fr')
        self.assertEqual(call.call_count, 0)
        self.assertEqual(response.data['carte'], 'where')
        self.assertFalse(response.data['enregistree'])
        self.assertEqual(response.data['reponse'], {'langue': 'fr', 'wolof': '', 'francais': BASE_FRENCH['where'], 'clip': None, 'audio': None})
        # Rien de reconnu : « pas compris », comme en wolof.
        self.assertIsNone(unknown.data['carte'])
        self.assertIsNone(unknown.data['reponse'])

    def test_langue_inconnue_refusee(self):
        response, call = self.ask_text('Où donner ?', langue='en')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(call.call_count, 0)

    def test_historique_de_la_conversation(self):
        history = [
            {'question': 'Fan laa mën a joxe ?', 'reponse': "Le centre le plus proche est l'hôpital A."},
            {'question': '', 'reponse': 'échange incomplet, ignoré'},
        ]
        _, call = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS), historique=history)
        contents = json.loads(call.call_args.args[0].data)['contents']
        self.assertEqual(
            [(turn['role'], turn['parts'][0]['text']) for turn in contents[:2]],
            [('user', 'Fan laa mën a joxe ?'), ('model', "Le centre le plus proche est l'hôpital A.")],
        )
        self.assertEqual(len(contents), 3)

    def test_historique_en_multipart(self):
        history = json.dumps([{'question': 'Ndax mën naa joxe ?', 'reponse': 'Oui.'}])
        response, call = self.ask_voice(transcription('Te ëllëg ?'), gemini(HOURS), historique=history)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(json.loads(call.call_args.args[0].data)['contents']), 3)

    # --- Réponses enregistrées, sans texte de l'IA -------------------------------

    def test_question_de_base_sans_appel_a_l_ia(self):
        response, call = self.ask_voice(transcription('Fan laa mën a joxe deret ?'))
        self.assertEqual(call.call_count, 1)  # la transcription, rien d'autre
        self.assertEqual(response.data['carte'], 'where')
        self.assertTrue(response.data['enregistree'])
        self.assertIsNone(response.data['reponse'])
        self.assertEqual(response.data['source'], 'mots-cles')
        suggested = [suggestion['wo'] for suggestion in response.data['suggestions']]
        self.assertEqual(suggested, ['Ndax mën naa joxe ?', 'Naka laay waajalee ?'])

    def test_question_de_base_avec_un_detail_pour_l_ia(self):
        response, call = self.ask_text('Fan laa mën a joxe deret ci Thiès ?', gemini(HOURS))
        self.assertEqual((response.data['source'], call.call_count), ('gemini', 1))

    def test_centre_prefere_ou_conversation_en_cours_pour_l_ia(self):
        memory.remember(self.donor.user, ['Préfère donner au CNTS.'])
        response, call = self.ask_text('Fan laa mën a joxe deret ?', gemini(HOURS))
        self.assertEqual((response.data['source'], call.call_count), ('gemini', 1))
        history = [{'question': 'Dama am palu.', 'reponse': 'Xaaral ba nga wér.'}]
        response, call = self.ask_text('Ndax mën naa joxe ?', gemini(HOURS), historique=history)
        self.assertEqual((response.data['source'], call.call_count), ('gemini', 1))

    def test_hors_sujet_phrase_enregistree(self):
        # Le refus rédigé par l'IA est remplacé par la phrase relue et enregistrée.
        answer = {**HOURS, 'hors_sujet': True, 'wolof': 'Man A diisoo…', 'francais': "Je m'occupe…", 'a_retenir': ['x']}
        response, _ = self.ask_text('Qui a gagné le match hier ?', gemini(answer))
        reply = response.data['reponse']
        self.assertEqual((reply['wolof'], reply['clip']), (OFF_TOPIC.wolof, 'assistant_hors_sujet'))
        self.assertIsNone(reply['audio'])  # l'enregistrement de l'application, pas de voix générée
        self.assertIsNone(response.data['carte'])
        self.assertEqual(response.data['source'], 'gemini')
        self.assertEqual(len(response.data['suggestions']), 2)
        self.assertEqual(response.data['retenu'], [])

    def test_question_incomprise_pas_compris(self):
        answer = {**HOURS, 'compris': False, 'wolof': 'Lan nga wax ?'}
        response, _ = self.ask_voice(transcription('Ba ba yi ndox'), gemini(answer))
        self.assertEqual(response.data['transcript'], 'Ba ba yi ndox')
        self.assertIsNone(response.data['carte'])
        self.assertFalse(response.data['enregistree'])
        self.assertIsNone(response.data['reponse'])

    # --- Replis ----------------------------------------------------------------

    @override_settings(ASSISTANT_DONOR_GEMINI_MODELS='gemini-rapide, gemini-secours:minimal')
    def test_modele_surcharge_puis_modele_de_secours(self):
        overloaded = urllib.error.HTTPError(URL, 503, 'surchargé', {}, None)
        with mock.patch('assistant.connexions.urlopen', side_effect=[overloaded, gemini(HOURS)]) as call:
            response = api_client(self.donor.user).post(URL, {'texte': 'Ba kañ lay ubbi ?'}, format='json')
        self.assertEqual(response.data['source'], 'gemini')
        first, second = (c.args[0] for c in call.call_args_list)
        self.assertIn('/models/gemini-rapide:generateContent', first.full_url)
        self.assertNotIn('thinkingConfig', json.loads(first.data)['generationConfig'])
        self.assertIn('/models/gemini-secours:generateContent', second.full_url)
        self.assertEqual(json.loads(second.data)['generationConfig']['thinkingConfig'], {'thinkingLevel': 'minimal'})
        # Délai court : l'assistant parle, il ne doit pas faire attendre.
        self.assertEqual([c.kwargs['timeout'] for c in call.call_args_list], [6, 6])

    @override_settings(ASSISTANT_DONOR_GEMINI_MODELS='gemini-bloque,gemini-secours', ASSISTANT_DONOR_HEDGE_SECONDS=0.05)
    def test_modele_qui_tarde_le_suivant_part_aussi(self):
        def answer(request, timeout):
            if 'gemini-bloque' in request.full_url:
                time.sleep(0.8)  # Gemini bloqué : il finirait par répondre, trop tard
                return gemini({**HOURS, 'francais': 'Réponse tardive.'})
            return gemini(HOURS)

        started = time.monotonic()
        with mock.patch('assistant.connexions.urlopen', side_effect=answer) as call:
            response = api_client(self.donor.user).post(URL, {'texte': 'Ba kañ lay ubbi ?'}, format='json')
        self.assertLess(time.monotonic() - started, 0.7)
        self.assertEqual(response.data['reponse']['francais'], HOURS['francais'])
        self.assertEqual(call.call_count, 2)

    @override_settings(ASSISTANT_DONOR_GEMINI_MODELS='gemini-rapide,gemini-secours', ASSISTANT_DONOR_HEDGE_SECONDS=5)
    def test_reponse_rapide_le_secours_ne_part_pas(self):
        response, call = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        self.assertEqual(response.data['source'], 'gemini')
        self.assertEqual(call.call_count, 1)

    @override_settings(GROK_API_KEY='cle-grok')
    def test_reponse_illisible_de_gemini_puis_grok(self):
        response, call = self.ask_text('Ba kañ lay ubbi ?', gemini('pas du JSON'), grok(HOURS))
        self.assertEqual(response.data['source'], 'grok')
        self.assertEqual(json.loads(call.call_args.args[0].data)['response_format'], {'type': 'json_object'})

    def test_bloc_de_code_accepte(self):
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini('```json\n' + json.dumps(HOURS) + '\n```'))
        self.assertEqual(response.data['source'], 'gemini')

    def test_ia_indisponible_mots_cles(self):
        # Question de base dite simplement (ici en français, donc envoyée à l'IA) : sa carte malgré la panne.
        failures = (
            urllib.error.HTTPError(URL, 429, 'quota', {}, None),
            gemini('pas du JSON'),
            gemini(['une liste']),
            gemini({**HOURS, 'langue': 'fr', 'francais': ''}),  # rien à dire dans la langue du donneur
        )
        for failure in failures:
            with self.subTest(failure=failure):
                response, _ = self.ask_voice(transcription('Est-ce que je peux donner ?'), failure)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data['source'], 'mots-cles')
                self.assertEqual(response.data['carte'], 'eligibility')
                self.assertTrue(response.data['enregistree'])

    def test_ia_indisponible_un_mot_cle_ne_suffit_pas(self):
        overloaded = urllib.error.HTTPError(URL, 503, 'surchargé', {}, None)
        # « prochain » est un mot-clé de « Puis-je donner ? », « ëllëg » un détail que seule l'IA sait traiter.
        for text in ('Qui sera le prochain président ?', 'Ndax mën naa joxe ëllëg ?'):
            with self.subTest(text=text):
                response, _ = self.ask_text(text, overloaded)
                self.assertEqual(response.data['source'], 'mots-cles')
                self.assertIsNone(response.data['carte'])
                self.assertFalse(response.data['enregistree'])

    def test_centre_nomme_par_la_reponse(self):
        # La carte montre le centre dont parle l'IA, pourvu qu'il soit parmi les centres proches envoyés.
        response, call = self.ask_text('Et au plus loin ?', gemini({**HOURS, 'centre': self.far.pk}))
        self.assertEqual(response.data['centre'], self.far.pk)
        self.assertEqual([c['id'] for c in sent_context(call.call_args.args[0])['centres_proches']], [self.near.pk, self.far.pk])
        for value in (self.closed.pk, 999999, str(self.far.pk), True, None):
            with self.subTest(centre=value):
                response, _ = self.ask_text('Et au plus loin ?', gemini({**HOURS, 'centre': value}))
                self.assertIsNone(response.data['centre'])
        # Pas de centre sans la carte « where ».
        response, _ = self.ask_text('Et au plus loin ?', gemini({**HOURS, 'carte': 'prepare', 'centre': self.far.pk}))
        self.assertIsNone(response.data['centre'])

    def test_valeurs_inattendues_corrigees(self):
        answer = {**HOURS, 'langue': 'en', 'carte': 'ailleurs', 'wolof': '  Waaw.  ', 'suggestions': 'aucune'}
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(answer))
        self.assertEqual(response.data['reponse']['langue'], 'wo')
        self.assertEqual(response.data['reponse']['wolof'], 'Waaw.')
        self.assertIsNone(response.data['carte'])
        self.assertEqual(response.data['suggestions'], [])

    def test_rien_entendu_sans_appel_a_l_ia(self):
        response, call = self.ask_voice(transcription('  '))
        self.assertEqual(response.data['transcript'], '')
        self.assertIsNone(response.data['carte'])
        self.assertIsNone(response.data['reponse'])
        self.assertEqual(call.call_count, 1)

    def test_question_ecrite_sans_micro(self):
        # Suggestion touchée : pas besoin de la transcription.
        with override_settings(ELEVENLABS_API_KEY=''):
            response, call = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data['transcript'])
        self.assertEqual(call.call_count, 1)

    def test_audio_ou_texte(self):
        client = api_client(self.donor.user)
        with mock.patch('assistant.connexions.urlopen') as call:
            self.assertEqual(client.post(URL, {}, format='json').status_code, 400)
            both = client.post(URL, {'audio': audio(), 'texte': 'Fan ?'}, format='multipart')
            self.assertEqual(both.status_code, 400)
            self.assertEqual(client.post(URL, {'texte': 'x' * 301}, format='json').status_code, 400)
            bad_history = client.post(URL, {'texte': 'Fan ?', 'historique': {'question': 'a'}}, format='json')
            self.assertEqual(bad_history.status_code, 400)
            half_position = client.post(URL, {'texte': 'Fan ?', 'latitude': 14.7}, format='json')
            self.assertEqual(half_position.status_code, 400)
        call.assert_not_called()

    # --- Voix générée ------------------------------------------------------------

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof')
    def test_voix_generee_a_la_premiere_ecoute_puis_gardee(self):
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        url = response.data['reponse']['audio']
        self.assertRegex(url, r'^http://testserver/api/assistant/voix/audio/[0-9a-f]{64}/$')
        path = url.removeprefix('http://testserver')

        with mock.patch('assistant.connexions.urlopen', return_value=mp3()) as call:
            first = self.client.get(path)  # sans connexion : le lecteur audio n'envoie pas de jeton
            self.assertEqual(first.status_code, 200)
            self.assertEqual(first['Content-Type'], 'audio/mpeg')
            self.assertEqual(b''.join(first.streaming_content), b'ID3 voix')
            close_response(first)
            again = self.client.get(path)
            self.assertEqual(again.status_code, 200)
            close_response(again)
        self.assertEqual(call.call_count, 1)  # deuxième écoute : lue sur le disque
        request = call.call_args.args[0]
        # Première écoute relayée au fur et à mesure (le son commence avant la fin de la synthèse).
        self.assertEqual(
            request.full_url, 'https://api.elevenlabs.io/v1/text-to-speech/voix-woof/stream?output_format=mp3_44100_64'
        )
        self.assertEqual(request.headers['Xi-api-key'], 'cle-elevenlabs')
        body = json.loads(request.data)
        # Langue du donneur : le texte français est dit en français.
        self.assertEqual(body['text'], HOURS['francais'])
        self.assertEqual(body['language_code'], 'fr')
        self.assertEqual(body['model_id'], 'eleven_v4')
        self.assertEqual(body['voice_settings'], {'stability': 0.5, 'similarity_boost': 0.75})

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof', ELEVENLABS_TTS_STREAM=False)
    def test_voix_en_fichier_entier(self):
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        with mock.patch('assistant.connexions.urlopen', return_value=mp3()) as call:
            heard = self.client.get(response.data['reponse']['audio'].removeprefix('http://testserver'))
            self.assertEqual(b''.join(heard.streaming_content), b'ID3 voix')
            close_response(heard)
        self.assertTrue(call.call_args.args[0].full_url.endswith('/voix-woof?output_format=mp3_44100_64'))

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof')
    def test_ecoute_interrompue_rien_n_est_garde(self):
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        path = response.data['reponse']['audio'].removeprefix('http://testserver')
        key = path.rstrip('/').rsplit('/', 1)[-1]
        with mock.patch('assistant.connexions.urlopen', side_effect=[mp3(b'ID3' + b'x' * 10000), mp3()]) as call:
            # Premier morceau, puis le téléphone s'en va : Django ferme le relais (``close``).
            # Relais pris directement : une réponse du client de test lue à moitié puis fermée
            # rebranche close_old_connections avant le signal de fin et coupe la base (PostgreSQL).
            cut = speech.audio(key)
            next(iter(cut))
            cut.close()
            self.assertEqual(list(speech._cache_dir().glob('*.mp3')), [])
            self.assertEqual(list(speech._cache_dir().glob('*.part')), [])
            again = self.client.get(path)  # la voix est redemandée en entier
            self.assertEqual(b''.join(again.streaming_content), b'ID3 voix')
            close_response(again)
        self.assertEqual(call.call_count, 2)
        self.assertEqual(len(list(speech._cache_dir().glob('*.mp3'))), 1)

    def test_morceaux_relayes_sous_asgi(self):
        closed = []

        class Voice:
            def __iter__(self):
                return iter([b'ID3', b' voix'])

            def close(self):
                closed.append(True)

        async def collect():
            return [chunk async for chunk in _async_chunks(Voice())]

        self.assertEqual(async_to_sync(collect)(), [b'ID3', b' voix'])
        self.assertEqual(closed, [True])

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof')
    def test_voix_en_wolof(self):
        answer = {**HOURS, 'langue': 'wo'}
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(answer))
        with mock.patch('assistant.connexions.urlopen', return_value=mp3()) as call:
            close_response(self.client.get(response.data['reponse']['audio'].removeprefix('http://testserver')))
        body = json.loads(call.call_args.args[0].data)
        self.assertEqual((body['text'], body['language_code']), (HOURS['wolof'], 'wo'))

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof')
    def test_pas_de_voix_pour_une_reponse_enregistree(self):
        response, _ = self.ask_voice(transcription('Dama bëgg xam fan laa mën a joxe deret.'), gemini(WHERE_WOLOF))
        self.assertIsNone(response.data['reponse'])
        self.assertEqual(list(speech._cache_dir().glob('*')), [])

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof')
    def test_voix_inconnue_ou_indisponible(self):
        self.assertEqual(self.client.get('/api/assistant/voix/audio/inconnue/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/assistant/voix/audio/{"0" * 64}/').status_code, 404)
        response, _ = self.ask_text('Ba kañ lay ubbi ?', gemini(HOURS))
        path = response.data['reponse']['audio'].removeprefix('http://testserver')
        error = urllib.error.HTTPError(URL, 422, 'langue refusée', {}, None)
        with mock.patch('assistant.connexions.urlopen', side_effect=error):
            self.assertEqual(self.client.get(path).status_code, 503)
        # Le texte reste en attente : une nouvelle écoute retente la synthèse.
        with mock.patch('assistant.connexions.urlopen', return_value=mp3()):
            ok = self.client.get(path)
            self.assertEqual(ok.status_code, 200)
            close_response(ok)

    @override_settings(ELEVENLABS_VOICE_ID='voix-woof', ASSISTANT_TTS_CACHE_HOURS=0)
    def test_anciennes_voix_effacees(self):
        old = speech._cache_dir() / f'{"a" * 64}.mp3'
        old.parent.mkdir(parents=True, exist_ok=True)
        old.write_bytes(b'ancienne voix')
        speech._prune(old.parent)
        self.assertFalse(old.exists())

    def test_empreinte_signee_et_liee_aux_reglages(self):
        with override_settings(ELEVENLABS_VOICE_ID='voix-woof'):
            key = speech.audio_id('Jërëjëf', 'wo')
            self.assertEqual(key, speech.audio_id('Jërëjëf', 'wo'))
            self.assertNotEqual(key, speech.audio_id('Jërëjëf', 'fr'))
        with override_settings(ELEVENLABS_VOICE_ID='autre-voix'):
            self.assertNotEqual(key, speech.audio_id('Jërëjëf', 'wo'))
        with override_settings(ELEVENLABS_VOICE_ID='voix-woof', SECRET_KEY='autre-secret'):
            self.assertNotEqual(key, speech.audio_id('Jërëjëf', 'wo'))


@override_settings(**SETTINGS)
class DonorMemoryTests(TestCase):
    """Ce que l'assistant retient d'une conversation à l'autre (jamais la santé), et son contrôle par le donneur."""

    @classmethod
    def setUpTestData(cls):
        cls.donor = make_donor('awa', 'O+')
        cls.other = make_donor('moussa', 'A+')

    def ask(self, text, answer, user=None):
        with mock.patch('assistant.connexions.urlopen', side_effect=[gemini(answer)]) as call:
            response = api_client((user or self.donor).user).post(URL, {'texte': text}, format='json')
        return response, sent_context(call.call_args.args[0])

    def test_preference_retenue_puis_rappelee(self):
        answer = {**HOURS, 'a_retenir': ['Préfère donner au CNTS.', 'Libre le samedi matin.', 'Une de trop.']}
        response, context = self.ask("Moi je donne toujours au CNTS, le samedi matin", answer)
        self.assertEqual(response.data['retenu'], ['Préfère donner au CNTS.', 'Libre le samedi matin.'])
        self.assertNotIn('souvenirs_du_donneur', context)

        _, context = self.ask('Fan laa mën a joxe ?', HOURS)
        self.assertEqual(context['souvenirs_du_donneur'], ['Préfère donner au CNTS.', 'Libre le samedi matin.'])
        # Chaque donneur a sa propre mémoire.
        _, context = self.ask('Ba kañ lay ubbi ?', HOURS, user=self.other)
        self.assertNotIn('souvenirs_du_donneur', context)

    def test_jamais_la_sante_ni_les_doublons(self):
        memory.remember(self.donor.user, ['Préfère donner au CNTS.'])
        proposed = [
            'Prend un traitement contre le diabète.',
            'Est enceinte de trois mois.',
            'Dafa feebar.',
            'A un tatouage récent.',
            'préfère donner au CNTS',  # doublon (casse et ponctuation ignorées)
            'x' * (memory.MAX_NOTE_CHARS + 1),
            42,
            'Vient en bus.',
        ]
        # Deux propositions au plus par réponse : ici, les deux parlent de santé, rien n'est gardé.
        response, _ = self.ask('Ba kañ lay ubbi ?', {**HOURS, 'a_retenir': proposed})
        self.assertEqual(response.data['retenu'], [])
        # Filtre seul : seule la phrase sans santé, nouvelle et assez courte, est gardée.
        self.assertEqual(memory.remember(self.donor.user, proposed), ['Vient en bus.'])
        self.assertEqual(memory.remembered(self.donor.user), ['Préfère donner au CNTS.', 'Vient en bus.'])

    def test_limite_de_souvenirs(self):
        for index in range(memory.MAX_NOTES + 3):
            memory.remember(self.donor.user, [f'Préférence numéro {index}.'])
        notes = memory.remembered(self.donor.user)
        self.assertEqual(len(notes), memory.MAX_NOTES)
        self.assertEqual(notes[-1], f'Préférence numéro {memory.MAX_NOTES + 2}.')  # les plus anciennes partent

    def test_ecran_du_donneur(self):
        memory.remember(self.donor.user, ['Préfère donner au CNTS.', 'Vient en bus.'])
        client = api_client(self.donor.user)
        state = client.get(MEMORY_URL).data
        self.assertTrue(state['actif'])
        self.assertEqual([note['texte'] for note in state['souvenirs']], ['Préfère donner au CNTS.', 'Vient en bus.'])

        first = state['souvenirs'][0]['id']
        state = client.delete(f'{MEMORY_URL}{first}/').data
        self.assertEqual([note['texte'] for note in state['souvenirs']], ['Vient en bus.'])
        self.assertEqual(client.delete(f'{MEMORY_URL}{first}/').status_code, 404)

        self.assertEqual(client.delete(MEMORY_URL).data, {'actif': True, 'souvenirs': []})

    def test_memoire_coupee(self):
        memory.remember(self.donor.user, ['Préfère donner au CNTS.'])
        client = api_client(self.donor.user)
        # Couper la mémoire efface tout ce qui était retenu.
        self.assertEqual(client.patch(MEMORY_URL, {'actif': False}, format='json').data, {'actif': False, 'souvenirs': []})
        response, context = self.ask('Je viens toujours en bus', {**HOURS, 'a_retenir': ['Vient en bus.']})
        self.assertEqual(response.data['retenu'], [])
        self.assertNotIn('souvenirs_du_donneur', context)
        self.assertEqual(client.patch(MEMORY_URL, {'actif': True}, format='json').data['actif'], True)
        self.assertEqual(client.patch(MEMORY_URL, {}, format='json').status_code, 400)

    def test_reserve_au_donneur(self):
        from security.roles import Role
        from users.tests.factories import make_user

        admin = make_user('superviseur', Role.ADMIN)
        self.assertEqual(api_client().get(MEMORY_URL).status_code, 401)
        self.assertEqual(api_client(admin).get(MEMORY_URL).status_code, 403)
        self.assertEqual(api_client(admin).delete(MEMORY_URL).status_code, 403)
