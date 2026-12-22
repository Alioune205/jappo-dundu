"""
Connexions gardées ouvertes vers Gemini, Grok et ElevenLabs.

``urllib`` ouvre une connexion chiffrée par question : près d'une seconde perdue
avant même que le modèle ne lise la question. Ici, une connexion qui a servi est
gardée pour la question suivante. ``urlopen`` s'emploie comme celui d'urllib
(gestionnaire de contexte, mêmes erreurs).
"""

import contextlib
import http.client
import io
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

# Au-delà, le serveur d'en face a sans doute raccroché.
IDLE_SECONDS = 120
MAX_IDLE = 4

_idle = {}
_lock = threading.Lock()


def urlopen(request, timeout):
    if urllib.request.getproxies():
        # Derrière un proxy, urllib sait faire.
        return urllib.request.urlopen(request, timeout=timeout)
    url = urllib.parse.urlsplit(request.full_url)
    headers = dict(request.header_items())
    connection = _take(url.netloc)
    while True:
        reused = connection is not None
        connection = connection or http.client.HTTPSConnection(url.netloc, timeout=timeout)
        connection.timeout = timeout
        try:
            if reused:
                connection.sock.settimeout(timeout)
            connection.request(request.get_method(), urllib.parse.urlunsplit(('', '', url.path, url.query, '')), request.data, headers)
            response = connection.getresponse()
            break
        except TimeoutError:
            connection.close()
            raise
        except (http.client.HTTPException, OSError) as error:
            connection.close()
            if not reused:
                raise urllib.error.URLError(error) from error
            # Connexion gardée, mais raccrochée entre-temps : on en ouvre une neuve.
            connection = None
    if response.status >= 300:
        with _Reply(connection, response, url.netloc):
            body = response.read()
        raise urllib.error.HTTPError(request.full_url, response.status, response.reason, response.headers, io.BytesIO(body))
    return _Reply(connection, response, url.netloc)


def warm(url):
    """Ouvre d'avance, en arrière-plan, la connexion dont la prochaine question aura besoin."""
    host = urllib.parse.urlsplit(url).netloc
    with _lock:
        if any(_fresh(since) for _, since in _idle.get(host, [])):
            return
    threading.Thread(target=_connect, args=(host,), daemon=True).start()


def _connect(host):
    connection = http.client.HTTPSConnection(host, timeout=10)
    with contextlib.suppress(OSError):
        connection.connect()
        _give(host, connection)


def _fresh(since):
    return time.monotonic() - since < IDLE_SECONDS


def _take(host):
    with _lock:
        waiting = _idle.get(host, [])
        while waiting:
            connection, since = waiting.pop()
            if _fresh(since):
                return connection
            connection.close()
    return None


def _give(host, connection):
    with _lock:
        waiting = _idle.setdefault(host, [])
        if len(waiting) < MAX_IDLE:
            waiting.append((connection, time.monotonic()))
            return
    connection.close()


class _Reply:
    """Réponse HTTP ; lue en entier, elle rend sa connexion, sinon elle la ferme."""

    def __init__(self, connection, response, host):
        self._connection, self._response, self._host = connection, response, host

    def __getattr__(self, name):
        return getattr(self._response, name)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def close(self):
        connection, self._connection = self._connection, None
        if connection is None:
            return
        if self._response.isclosed() and connection.sock is not None:
            _give(self._host, connection)
        else:
            self._response.close()
            connection.close()
