"""Connexions gardées ouvertes : réutilisées, rouvertes si le serveur a raccroché, mêmes erreurs qu'urllib."""

import http.client
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from django.test import SimpleTestCase

from . import connexions


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    clients = []

    def do_POST(self):
        self.rfile.read(int(self.headers['Content-Length']))
        Handler.clients.append(self.client_address)
        body = b'occupe' if self.path == '/quota' else b'bonjour'
        self.send_response(429 if self.path == '/quota' else 200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        # Raccroche sans prévenir : la connexion gardée par le client est morte.
        self.close_connection = self.path == '/raccroche'

    def log_message(self, *args):
        pass


class ConnexionsTests(SimpleTestCase):
    def setUp(self):
        Handler.clients = []
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        for patch in (
            mock.patch.object(http.client, 'HTTPSConnection', http.client.HTTPConnection),
            mock.patch.object(connexions, '_idle', {}),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def post(self, path='/'):
        request = urllib.request.Request(f'https://127.0.0.1:{self.server.server_port}{path}', data=b'{}', method='POST')
        with connexions.urlopen(request, timeout=5) as response:
            return response.read()

    def test_une_seule_connexion_pour_deux_questions(self):
        self.assertEqual([self.post(), self.post()], [b'bonjour', b'bonjour'])
        self.assertEqual(len(set(Handler.clients)), 1)

    def test_connexion_raccrochee_rouverte(self):
        self.post('/raccroche')
        self.assertEqual(self.post(), b'bonjour')
        self.assertEqual(len(set(Handler.clients)), 2)

    def test_quota_epuise_comme_urllib(self):
        with self.assertRaises(urllib.error.HTTPError) as refused:
            self.post('/quota')
        self.assertEqual(refused.exception.code, 429)
        self.assertEqual(self.post(), b'bonjour')
        self.assertEqual(len(set(Handler.clients)), 1)

    def test_reponse_abandonnee_connexion_fermee(self):
        request = urllib.request.Request(f'https://127.0.0.1:{self.server.server_port}/', data=b'{}', method='POST')
        connexions.urlopen(request, timeout=5).close()
        self.assertFalse(any(connexions._idle.values()))

    def test_serveur_injoignable(self):
        request = urllib.request.Request('https://127.0.0.1:1/', data=b'{}', method='POST')
        with self.assertRaises(urllib.error.URLError):
            # Windows met deux secondes à refuser une connexion : 5 s, sinon le test expire avant.
            connexions.urlopen(request, timeout=5)
