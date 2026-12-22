"""Assistant IA de supervision : accès, bascule Gemini → Grok, données envoyées."""

import io
import json
import tempfile
import urllib.error
from pathlib import Path
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from lits.models import BedCapacity
from sang.models import BloodStock
from sang.tests.helpers import make_request
from security.roles import Role
from users.tests.factories import api_client, make_facility, make_user

from .snapshot import network_snapshot

URL = '/api/assistant/ask/'
# Sans modèle Gemini de secours, sauf dans le test qui leur est consacré.
KEYS = {'GEMINI_API_KEY': 'cle-gemini', 'GROK_API_KEY': 'cle-grok', 'ASSISTANT_DONOR_GEMINI_MODELS': ''}
VOICE = {
    'ELEVENLABS_API_KEY': 'cle-voix',
    'ELEVENLABS_VOICE_ID': 'voix',
    'ASSISTANT_TTS_CACHE_DIR': str(Path(tempfile.gettempdir()) / 'jappo_tests_voix_supervision'),
}
WOLOF = {
    'langue': 'wo',
    'reponse': 'Léegi, am na 1 lit bu libre ci 16.',
    'francais': 'Il y a 1 lit libre sur 16.',
}


def reply(payload):
    """Réponse HTTP simulée de urlopen (utilisable comme gestionnaire de contexte)."""
    response = mock.MagicMock()
    response.__enter__.return_value = io.BytesIO(json.dumps(payload).encode())
    return response


def gemini_ok():
    return reply({'candidates': [{'content': {'parts': [{'text': 'Fann est en tension.'}]}}]})


def gemini_says(answer):
    return reply({'candidates': [{'content': {'parts': [{'text': json.dumps(answer)}]}}]})


def grok_ok():
    return reply({'choices': [{'message': {'content': 'Réponse de Grok.'}}]})


def http_error(code):
    return urllib.error.HTTPError(URL, code, 'erreur', {}, None)


class AssistantTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.fann = make_facility("CHU de Fann")
        BedCapacity.objects.create(
            facility=cls.fann, category=BedCapacity.Category.INTENSIVE_CARE, total_beds=16, occupied_beds=15
        )
        make_request(cls.fann, blood_group='O-', units_needed=4, urgency='critical')
        cls.admin = make_user('superviseur', Role.ADMIN)
        cls.bed_manager = make_user('lits', Role.BED_MANAGER, facility=cls.fann)
        cls.blood_manager = make_user('sang', Role.BLOOD_MANAGER, facility=cls.fann)
        cls.donor = make_user('donneur', Role.DONOR)
        cls.principal = make_facility("Hôpital Principal")
        BedCapacity.objects.create(
            facility=cls.principal, category=BedCapacity.Category.INTENSIVE_CARE, total_beds=8, occupied_beds=2
        )
        make_request(cls.principal, blood_group='AB-', units_needed=2)
        for facility, units in ((cls.fann, 7), (cls.principal, 31)):
            BloodStock.objects.create(facility=facility, blood_group='O-', component='red_cells', units_available=units)

    def ask(self, user, question='Situation de Fann ?'):
        return api_client(user).post(URL, {'question': question}, format='json')

    @override_settings(**KEYS)
    def test_gemini_repond_en_premier(self):
        with mock.patch('urllib.request.urlopen', return_value=gemini_ok()) as call:
            response = self.ask(self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['answer'], response.data['provider']), ('Fann est en tension.', 'gemini'))
        request = call.call_args.args[0]
        self.assertIn('generativelanguage.googleapis.com', request.full_url)
        self.assertEqual(request.headers['X-goog-api-key'], 'cle-gemini')
        self.assertIn('Situation de Fann ?', request.data.decode())

    @override_settings(**KEYS)
    def test_suit_la_conversation_et_parle_a_l_administrateur_par_son_prenom(self):
        history = [
            {'role': 'assistant', 'content': 'Bonjour !'},
            {'role': 'user', 'content': 'Quels hôpitaux sont saturés ?'},
            {'role': 'assistant', 'content': 'Fann surtout.'},
        ]
        with mock.patch('urllib.request.urlopen', return_value=gemini_ok()) as call:
            response = api_client(self.admin).post(URL, {'question': 'Et en réanimation ?', 'history': history}, format='json')
        self.assertEqual(response.status_code, 200)
        body = json.loads(call.call_args.args[0].data)
        roles = [turn['role'] for turn in body['contents']]
        # Le message d'accueil de Jappo est écarté : la conversation commence par l'utilisateur.
        self.assertEqual(roles, ['user', 'model', 'user'])
        self.assertIn('Et en réanimation ?', body['contents'][-1]['parts'][0]['text'])
        self.assertIn('Superviseur', body['systemInstruction']['parts'][0]['text'])

    def test_historique_trop_long_refuse(self):
        history = [{'role': 'user', 'content': 'x'}] * 9
        response = api_client(self.admin).post(URL, {'question': 'Et ?', 'history': history}, format='json')
        self.assertEqual(response.status_code, 400)

    @override_settings(**KEYS)
    def test_bascule_sur_grok_si_gemini_echoue(self):
        for failure in (http_error(429), http_error(401), TimeoutError()):
            with self.subTest(failure=failure), mock.patch('urllib.request.urlopen', side_effect=[failure, grok_ok()]) as call:
                response = self.ask(self.admin)
            self.assertEqual((response.data['answer'], response.data['provider']), ('Réponse de Grok.', 'grok'))
            grok_request = call.call_args.args[0]
            self.assertEqual(grok_request.full_url, 'https://api.x.ai/v1/chat/completions')
            self.assertEqual(grok_request.headers['Authorization'], 'Bearer cle-grok')

    @override_settings(**{**KEYS, 'ASSISTANT_DONOR_GEMINI_MODELS': 'modele-rapide:minimal'})
    def test_modele_principal_surcharge_un_modele_rapide_repond(self):
        with mock.patch('urllib.request.urlopen', side_effect=[http_error(503), gemini_ok()]) as call:
            response = self.ask(self.admin)
        self.assertEqual((response.data['answer'], response.data['provider']), ('Fann est en tension.', 'gemini'))
        self.assertIn('/modele-rapide:generateContent', call.call_args.args[0].full_url)

    @override_settings(GEMINI_API_KEY='', GROK_API_KEY='cle-grok')
    def test_sans_cle_gemini_grok_repond_directement(self):
        with mock.patch('urllib.request.urlopen', return_value=grok_ok()) as call:
            response = self.ask(self.admin)
        self.assertEqual(response.data['provider'], 'grok')
        self.assertEqual(call.call_count, 1)

    @override_settings(**KEYS)
    def test_503_si_les_deux_echouent(self):
        with mock.patch('urllib.request.urlopen', side_effect=[http_error(429), http_error(500)]):
            response = self.ask(self.admin)
        self.assertEqual(response.status_code, 503)

    @override_settings(GEMINI_API_KEY='', GROK_API_KEY='')
    def test_503_sans_aucune_cle(self):
        with mock.patch('urllib.request.urlopen') as call:
            response = self.ask(self.admin)
        self.assertEqual(response.status_code, 503)
        call.assert_not_called()

    @override_settings(**KEYS)
    def test_refuse_aux_donneurs_et_aux_anonymes(self):
        with mock.patch('urllib.request.urlopen') as call:
            self.assertEqual(self.ask(self.donor).status_code, 403)
            self.assertEqual(api_client(self.donor).get(URL).status_code, 403)
            self.assertEqual(api_client().post(URL, {'question': 'x'}, format='json').status_code, 401)
        call.assert_not_called()

    def seen_by(self, user):
        return {entry['nom']: entry for entry in network_snapshot(user)['etablissements']}

    def test_gestionnaire_des_lits_voit_les_lits_du_reseau_mais_pas_le_sang(self):
        seen = self.seen_by(self.bed_manager)
        self.assertEqual(set(seen), {'CHU de Fann', 'Hôpital Principal'})
        self.assertTrue(seen['CHU de Fann']['etablissement_de_l_utilisateur'])
        self.assertNotIn('etablissement_de_l_utilisateur', seen['Hôpital Principal'])
        for entry in seen.values():
            self.assertTrue(entry['services'])
            self.assertNotIn('demandes_de_sang_ouvertes', entry)
            self.assertNotIn('stock_de_sang', entry)

    def test_gestionnaire_du_sang_ne_voit_que_le_sang_de_son_etablissement(self):
        seen = self.seen_by(self.blood_manager)
        self.assertEqual(set(seen), {'CHU de Fann'})
        fann = seen['CHU de Fann']
        self.assertNotIn('services', fann)
        self.assertEqual(fann['demandes_de_sang_ouvertes'][0]['groupe'], 'O-')
        self.assertEqual(fann['stock_de_sang'][0]['poches_disponibles'], {'O-': 7})

    def test_totaux_calcules_par_le_serveur_dans_le_perimetre(self):
        totals = network_snapshot(self.admin)['totaux']
        self.assertEqual(totals['lits'], {'lits_total': 24, 'lits_occupes': 17, 'lits_reserves': 0, 'lits_libres': 7})
        self.assertEqual(totals['poches_manquantes_par_groupe'], {'O-': 4, 'AB-': 2})
        self.assertEqual(list(totals['stock_de_sang_par_produit'].values()), [{'O-': 38}])
        self.assertNotIn('poches_manquantes_par_groupe', network_snapshot(self.bed_manager)['totaux'])
        blood = network_snapshot(self.blood_manager)['totaux']
        self.assertNotIn('lits', blood)
        self.assertEqual(list(blood['stock_de_sang_par_produit'].values()), [{'O-': 7}])

    def test_cnts_voit_le_sang_de_sa_region_seulement(self):
        cnts = make_facility("CNTS", facility_type='blood_bank')
        make_facility("Hôpital de Thiès", region='thies')
        seen = self.seen_by(make_user('cnts', Role.BLOOD_MANAGER, facility=cnts))
        self.assertEqual(set(seen), {'CNTS', 'CHU de Fann', 'Hôpital Principal'})

    def test_personnel_polyvalent_sang_de_son_etablissement_lits_de_tous(self):
        seen = self.seen_by(make_user('mixte', Role.HOSPITAL_STAFF, facility=self.fann))
        self.assertIn('services', seen['Hôpital Principal'])
        self.assertNotIn('stock_de_sang', seen['Hôpital Principal'])
        self.assertIn('stock_de_sang', seen['CHU de Fann'])

    def test_gestionnaire_sans_etablissement_ne_voit_aucun_sang(self):
        user = make_user('orphelin', Role.BLOOD_MANAGER, facility=self.fann)
        with mock.patch('users.permissions.user_facility_id', return_value=None):
            self.assertEqual(self.seen_by(user), {})

    @override_settings(**KEYS)
    def test_la_requete_d_un_gestionnaire_ne_sort_pas_de_son_perimetre(self):
        with mock.patch('urllib.request.urlopen', return_value=gemini_ok()) as call:
            self.assertEqual(self.ask(self.blood_manager, 'Combien de poches O- ?').status_code, 200)
        body = json.loads(call.call_args.args[0].data)
        system, prompt = body['systemInstruction']['parts'][0]['text'], body['contents'][-1]['parts'][0]['text']
        self.assertIn('responsable du sang de son établissement', system)
        self.assertNotIn("L'administrateur supervise", system)
        self.assertNotIn('Hôpital Principal', prompt)
        self.assertNotIn('lits_libres', prompt)

    @override_settings(**KEYS, **VOICE)
    def test_les_gestionnaires_ont_le_micro(self):
        for user in (self.bed_manager, self.blood_manager):
            with self.subTest(user=user.username):
                self.assertEqual(api_client(user).get(URL).data, {'ia': True, 'micro': True, 'voix': True})
                response, _ = self.ask_aloud(reply({'text': 'Ñaata lit ñoo libre ?'}), gemini_says(WOLOF), user=user)
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data['answer'], WOLOF['reponse'])

    def ask_aloud(self, *answers, user=None, **extra):
        audio = SimpleUploadedFile('q.webm', b'son', content_type='audio/webm;codecs=opus')
        with mock.patch('urllib.request.urlopen', side_effect=answers) as call:
            return api_client(user or self.admin).post(URL, {'audio': audio, **extra}, format='multipart'), call

    @override_settings(**KEYS, **VOICE)
    def test_question_en_wolof_reponse_en_wolof_avec_traduction_et_voix(self):
        with mock.patch('urllib.request.urlopen', return_value=gemini_says(WOLOF)):
            response = self.ask(self.admin, 'Ñaata lit ñoo libre ?')
        self.assertEqual(response.data['language'], 'wo')
        self.assertEqual(response.data['answer'], WOLOF['reponse'])
        self.assertEqual(response.data['translation'], WOLOF['francais'])
        self.assertIsNone(response.data['transcript'])
        # Chemin relatif : lu par le site sur sa propre origine.
        self.assertTrue(response.data['audio'].startswith('/api/assistant/voix/audio/'))

    @override_settings(**KEYS, **VOICE)
    def test_question_parlee_transcrite_puis_repondue(self):
        history = json.dumps([{'role': 'user', 'content': 'Fann ?'}, {'role': 'assistant', 'content': 'Fees na.'}])
        response, call = self.ask_aloud(reply({'text': 'Ñaata lit ñoo libre ?'}), gemini_says(WOLOF), history=history)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['transcript'], 'Ñaata lit ñoo libre ?')
        self.assertEqual(response.data['answer'], WOLOF['reponse'])
        sent = json.loads(call.call_args.args[0].data)
        self.assertEqual([turn['role'] for turn in sent['contents']], ['user', 'model', 'user'])
        self.assertIn('Ñaata lit ñoo libre ?', sent['contents'][-1]['parts'][0]['text'])

    @override_settings(GEMINI_API_KEY='', GROK_API_KEY='', **VOICE)
    def test_question_parlee_sans_ia_rend_la_transcription(self):
        response, _ = self.ask_aloud(reply({'text': 'Naka la def ?'}))
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['transcript'], response.data['answer']), ('Naka la def ?', None))

    @override_settings(**KEYS, **VOICE)
    def test_silence_ne_part_pas_chez_l_ia(self):
        response, call = self.ask_aloud(reply({'text': ' '}))
        self.assertEqual((response.data['transcript'], response.data['answer']), ('', None))
        self.assertEqual(call.call_count, 1)

    @override_settings(**{**KEYS, **VOICE, 'ELEVENLABS_API_KEY': ''})
    def test_sans_elevenlabs_le_micro_est_annonce_indisponible(self):
        response, call = self.ask_aloud()
        self.assertEqual(response.status_code, 503)
        call.assert_not_called()
        self.assertEqual(api_client(self.admin).get(URL).data, {'ia': True, 'micro': False, 'voix': False})

    @override_settings(**KEYS)
    def test_json_coupe_bascule_sur_grok(self):
        cut = reply({'candidates': [{'content': {'parts': [{'text': '{"langue": "wo", "repon'}]}}]})
        with mock.patch('urllib.request.urlopen', side_effect=[cut, grok_ok()]):
            self.assertEqual(self.ask(self.admin).data['provider'], 'grok')

    def test_question_vide_ou_trop_longue_refusee(self):
        self.assertEqual(self.ask(self.admin, '').status_code, 400)
        self.assertEqual(self.ask(self.admin, 'x' * 501).status_code, 400)

    def test_donnees_agregees_sans_donnee_personnelle(self):
        snapshot = network_snapshot(self.admin)
        fann = snapshot['etablissements'][0]
        self.assertEqual(fann['nom'], 'CHU de Fann')
        self.assertEqual(fann['services'][0]['lits_libres'], 1)
        self.assertEqual(fann['demandes_de_sang_ouvertes'][0]['groupe'], 'O-')
        text = json.dumps(snapshot, ensure_ascii=False)
        for personal in ('superviseur', 'Superviseur', '+22177'):
            self.assertNotIn(personal, text)
