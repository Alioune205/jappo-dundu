"""Assistant vocal du donneur : transcription ElevenLabs, reconnaissance par mots-clés (sans IA), accès."""

import io
import json
import urllib.error
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings

from sang.tests.helpers import make_donor
from security.roles import Role
from users.tests.factories import api_client, make_user

from .voice import match_question, normalize

URL = '/api/assistant/voix/'
# Transcription seule : sans clé IA, la question est reconnue par mots-clés.
KEY = {'ELEVENLABS_API_KEY': 'cle-elevenlabs', 'ELEVENLABS_VOICE_ID': '', 'GEMINI_API_KEY': '', 'GROK_API_KEY': ''}
AUDIO = b'\x00\x00\x00\x18ftypM4A enregistrement'


def transcription(text):
    response = mock.MagicMock()
    response.__enter__.return_value = io.BytesIO(json.dumps({'text': text, 'language_code': 'wol'}).encode())
    return response


def upload(content=AUDIO, name='enregistrement.m4a', content_type='audio/mp4'):
    return SimpleUploadedFile(name, content, content_type=content_type)


class MatchQuestionTests(SimpleTestCase):
    def test_questions_en_wolof(self):
        cases = {
            "Fan laa mën a joxe deret ?": 'where',
            "Ana centre bi gën a jege ?": 'where',
            "Dama bëgg joxe deret": 'where',
            "Ndax mën naa joxe deret tey ?": 'eligibility',
            "Kañ laa mën a joxaat ?": 'eligibility',
            "Naka laay waajalu ?": 'prepare',
            "Lan laa wara def laata may joxe ?": 'prepare',
            "Ndax dama wara lekk laata ?": 'prepare',
            "Am na ku soxla deret ?": 'alerts',
            "Ana alerte yi ?": 'alerts',
        }
        for text, question in cases.items():
            with self.subTest(text=text):
                self.assertEqual(match_question(text), question)

    def test_questions_en_francais(self):
        cases = {
            "Où est-ce que je peux donner mon sang ?": 'where',
            "Est-ce que je peux donner ?": 'eligibility',
            "Comment me préparer ?": 'prepare',
            "Il y a des urgences ?": 'alerts',
        }
        for text, question in cases.items():
            with self.subTest(text=text):
                self.assertEqual(match_question(text), question)

    def test_rien_de_reconnu(self):
        for text in ('', 'Salaam aleekum', 'deret', 'joxe'):
            with self.subTest(text=text):
                self.assertIsNone(match_question(text))

    def test_normalisation(self):
        # « ñ » garde sa différence (kañ = quand, kan = qui), le reste perd ses accents.
        self.assertEqual(normalize("Kañ laa mën joxaat ? Où, l'hôpital !"), 'kany laa men joxaat ou l hopital')


class VoiceQuestionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.donor = make_donor('awa').user
        cls.admin = make_user('superviseur', Role.ADMIN)

    def post(self, user=None, **files):
        return api_client(user or self.donor).post(URL, files or {'audio': upload()}, format='multipart')

    @override_settings(**KEY)
    def test_question_reconnue(self):
        with mock.patch('assistant.connexions.urlopen', return_value=transcription(' Fan laa mën a joxe deret ? ')) as call:
            response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {
                'transcript': 'Fan laa mën a joxe deret ?',
                'carte': 'where',
                'enregistree': True,
                'reponse': None,
                # Deux autres questions de base à proposer ensuite.
                'suggestions': [
                    {'fr': 'Puis-je donner ?', 'wo': 'Ndax mën naa joxe ?'},
                    {'fr': 'Comment me préparer ?', 'wo': 'Naka laay waajalee ?'},
                ],
                'source': 'mots-cles',
                'retenu': [],
                'centre': None,
            },
        )
        request = call.call_args.args[0]
        self.assertEqual(request.full_url, 'https://api.elevenlabs.io/v1/speech-to-text')
        self.assertEqual(request.headers['Xi-api-key'], 'cle-elevenlabs')
        self.assertTrue(request.headers['Content-type'].startswith('multipart/form-data; boundary='))
        body = request.data
        self.assertIn(b'name="model_id"\r\n\r\nscribe_v2\r\n', body)
        self.assertIn(b'name="language_code"\r\n\r\nwol\r\n', body)
        # Nom neutre (seule l'extension compte) et audio transmis tel quel.
        self.assertIn(b'name="file"; filename="question.m4a"\r\nContent-Type: audio/mp4\r\n\r\n' + AUDIO, body)

    @override_settings(**KEY, ELEVENLABS_STT_LANGUAGE='')
    def test_langue_detectee_si_non_imposee(self):
        with mock.patch('assistant.connexions.urlopen', return_value=transcription('Ndax mën naa joxe ?')) as call:
            response = self.post()
        self.assertEqual(response.data['carte'], 'eligibility')
        self.assertNotIn(b'language_code', call.call_args.args[0].data)

    @override_settings(**KEY)
    def test_question_non_reconnue(self):
        with mock.patch('assistant.connexions.urlopen', return_value=transcription('Jamm rekk')):
            response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['transcript'], 'Jamm rekk')
        self.assertIsNone(response.data['carte'])
        self.assertFalse(response.data['enregistree'])
        self.assertIsNone(response.data['reponse'])

    @override_settings(**KEY)
    def test_format_web_accepte(self):
        audio = upload(name='blob.webm', content_type='audio/webm;codecs=opus')
        with mock.patch('assistant.connexions.urlopen', return_value=transcription('Ana alerte yi ?')) as call:
            response = self.post(audio=audio)
        self.assertEqual(response.data['carte'], 'alerts')
        self.assertIn(b'filename="question.webm"\r\nContent-Type: audio/webm\r\n', call.call_args.args[0].data)

    @override_settings(**{**KEY, 'ELEVENLABS_API_KEY': ''})
    def test_503_sans_cle(self):
        with mock.patch('assistant.connexions.urlopen') as call:
            response = self.post()
        self.assertEqual(response.status_code, 503)
        call.assert_not_called()

    @override_settings(**KEY)
    def test_503_si_elevenlabs_refuse_ou_injoignable(self):
        errors = (
            urllib.error.HTTPError(URL, 401, 'refusé', {}, None),
            urllib.error.HTTPError(URL, 429, 'quota', {}, None),
            urllib.error.URLError('hors ligne'),
            TimeoutError(),
        )
        for error in errors:
            with self.subTest(error=error), mock.patch('assistant.connexions.urlopen', side_effect=error):
                response = self.post()
                self.assertEqual(response.status_code, 503)
                self.assertIn('Touchez une image', response.data['detail'])

    @override_settings(**KEY)
    def test_audio_obligatoire_et_limite(self):
        with mock.patch('assistant.connexions.urlopen') as call:
            self.assertEqual(api_client(self.donor).post(URL, {}, format='multipart').status_code, 400)
            self.assertEqual(self.post(audio=upload(content=b'')).status_code, 400)
            with mock.patch('assistant.views.MAX_VOICE_BYTES', 10):
                self.assertEqual(self.post().status_code, 400)
        call.assert_not_called()

    @override_settings(**KEY)
    def test_reserve_aux_donneurs(self):
        with mock.patch('assistant.connexions.urlopen') as call:
            self.assertEqual(api_client().post(URL, {'audio': upload()}, format='multipart').status_code, 401)
            self.assertEqual(self.post(user=self.admin).status_code, 403)
            self.assertEqual(api_client(self.admin).get(URL).status_code, 403)
        call.assert_not_called()

    @override_settings(**KEY)
    def test_profil_donneur_obligatoire(self):
        # Compte donneur sans profil (inscription inachevée) : rien n'est envoyé à ElevenLabs.
        with mock.patch('assistant.connexions.urlopen') as call:
            self.assertEqual(self.post(user=make_user('moussa', Role.DONOR)).status_code, 404)
        call.assert_not_called()

    def test_disponibilite(self):
        with override_settings(**KEY):
            self.assertEqual(api_client(self.donor).get(URL).data, {'enabled': True, 'ia': False, 'voix': False})
        with override_settings(**{**KEY, 'ELEVENLABS_API_KEY': ''}):
            self.assertEqual(api_client(self.donor).get(URL).data, {'enabled': False, 'ia': False, 'voix': False})
        with override_settings(**{**KEY, 'GEMINI_API_KEY': 'cle-gemini', 'ELEVENLABS_VOICE_ID': 'voix-woof'}):
            self.assertEqual(api_client(self.donor).get(URL).data, {'enabled': True, 'ia': True, 'voix': True})
