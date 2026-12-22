"""
Voix des réponses de l'assistant du donneur : synthèse ElevenLabs.

Une réponse générée par l'IA est dite avec la voix « woof » de l'équipe (la
même que les enregistrements de l'application), dans la langue du donneur.

1. ``prepare`` réserve la voix d'une réponse et retourne son identifiant :
   une empreinte signée (HMAC avec SECRET_KEY) du texte et des réglages.
   Rien n'est encore facturé ; l'API répond aussitôt avec le texte.
2. ``audio`` donne la voix à la première écoute, puis la garde : une réponse
   réécoutée, ou identique à une précédente, n'est payée qu'une fois. La
   première écoute part au fur et à mesure qu'ElevenLabs dit le texte
   (ELEVENLABS_TTS_STREAM) : le son commence en une seconde environ, au lieu
   d'attendre le fichier entier (trois à quatre secondes).

L'identifiant ne se devine pas et ne contient pas le texte : l'adresse du MP3
peut être lue sans jeton de connexion (le lecteur audio du téléphone n'en
envoie pas). Les fichiers sont effacés après ASSISTANT_TTS_CACHE_HOURS.

Réglages (.env du backend) : ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID,
ELEVENLABS_TTS_MODEL, ELEVENLABS_TTS_STABILITY, ELEVENLABS_TTS_SIMILARITY,
ELEVENLABS_TTS_FORMAT, ELEVENLABS_TTS_STREAM, ASSISTANT_TTS_CACHE_DIR,
ASSISTANT_TTS_CACHE_HOURS. Sans ELEVENLABS_VOICE_ID, les réponses s'affichent
sans voix générée.

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

import contextlib
import http.client
import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from django.conf import settings
from django.utils.crypto import salted_hmac

from . import connexions
from .nombres import spoken

logger = logging.getLogger('jappo_dundu.assistant')

TTS_URL = 'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}'
AUDIO_ID = re.compile(r'^[0-9a-f]{64}$')
# Morceaux relayés au téléphone : 4 Ko, un quart de seconde de voix.
CHUNK_BYTES = 4096
PRUNE_EVERY_SECONDS = 3600
_next_prune = 0.0


class SpeechUnavailable(Exception):
    """ElevenLabs n'a pas pu dire le texte (clé ou voix refusée, quota, service injoignable)."""


def speech_enabled():
    return bool(settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID)


def _cache_dir():
    return Path(settings.ASSISTANT_TTS_CACHE_DIR)


def _voice_settings():
    return {
        'model': settings.ELEVENLABS_TTS_MODEL,
        'voice': settings.ELEVENLABS_VOICE_ID,
        'stability': settings.ELEVENLABS_TTS_STABILITY,
        'similarity': settings.ELEVENLABS_TTS_SIMILARITY,
        'format': settings.ELEVENLABS_TTS_FORMAT,
    }


def audio_id(text, language):
    """Empreinte du texte et des réglages de voix (64 caractères hexadécimaux)."""
    value = json.dumps([_voice_settings(), language, text], ensure_ascii=False, sort_keys=True)
    return salted_hmac('assistant.speech', value, algorithm='sha256').hexdigest()


def prepare(text, language):
    """Identifiant de la voix de ``text`` (dit en ``language`` : 'wo' ou 'fr'), ou None sans voix."""
    text = spoken((text or '').strip(), language)
    if not speech_enabled() or not text:
        return None
    key = audio_id(text, language)
    folder = _cache_dir()
    try:
        folder.mkdir(parents=True, exist_ok=True)
        _prune_later(folder)
        if not (folder / f'{key}.mp3').exists():
            (folder / f'{key}.json').write_text(json.dumps({'text': text, 'language': language}), encoding='utf-8')
    except OSError as error:
        logger.warning("Assistant vocal : dossier des voix inaccessible (%s).", type(error).__name__)
        return None
    return key


def _job(key):
    """MP3 de ``key`` et, s'il n'est pas encore généré, (texte, langue) à dire.

    LookupError : identifiant inconnu (jamais préparé, ou effacé).
    """
    if not AUDIO_ID.match(key or ''):
        raise LookupError(key)
    mp3 = _cache_dir() / f'{key}.mp3'
    if mp3.exists():
        return mp3, None
    try:
        job = json.loads(mp3.with_suffix('.json').read_text(encoding='utf-8'))
        return mp3, (job['text'], job['language'])
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise LookupError(key) from error


def _partial(mp3):
    """Fichier en cours d'écriture : le MP3 n'apparaît sous son nom qu'une fois complet."""
    return mp3.with_name(f'{mp3.stem}.{uuid.uuid4().hex}.part')


def _keep(partial, mp3):
    os.replace(partial, mp3)
    mp3.with_suffix('.json').unlink(missing_ok=True)


def audio_path(key):
    """Chemin du MP3 de ``key``, généré en entier au besoin.

    LookupError : identifiant inconnu (jamais préparé, ou effacé).
    SpeechUnavailable : ElevenLabs n'a pas pu générer la voix.
    """
    mp3, job = _job(key)
    if job is not None:
        partial = _partial(mp3)
        partial.write_bytes(synthesize(*job))
        _keep(partial, mp3)
    return mp3


def audio(key):
    """Voix de ``key`` à écouter : le MP3 gardé (Path), sinon ses morceaux (itérateur
    d'octets) au fur et à mesure qu'ElevenLabs les produit ; une fois complet, le
    MP3 est gardé pour l'écoute suivante. Sans ELEVENLABS_TTS_STREAM : le fichier
    entier, comme ``audio_path``.

    LookupError et SpeechUnavailable comme ``audio_path`` ; une voix refusée ou
    vide est signalée avant le premier morceau.
    """
    mp3, job = _job(key)
    if job is None or not settings.ELEVENLABS_TTS_STREAM:
        return audio_path(key)
    if not speech_enabled():
        raise SpeechUnavailable
    stack = contextlib.ExitStack()
    try:
        response = stack.enter_context(
            connexions.urlopen(_request(*job, stream=True), timeout=settings.ELEVENLABS_TIMEOUT_SECONDS)
        )
        first = response.read1(CHUNK_BYTES)
    except urllib.error.HTTPError as error:
        stack.close()
        logger.warning("Assistant vocal : synthèse refusée par ElevenLabs (HTTP %s).", error.code)
        raise SpeechUnavailable from error
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
        stack.close()
        logger.warning("Assistant vocal : ElevenLabs injoignable (%s).", type(error).__name__)
        raise SpeechUnavailable from error
    if not first:
        stack.close()
        raise SpeechUnavailable
    return Relay(stack, response, first, mp3)


class Relay:
    """Morceaux de la voix, relayés dès qu'ils arrivent et écrits à côté ; le MP3 n'est gardé que complet.

    ``close`` (appelé par Django à la fin de la réponse) libère la connexion à
    ElevenLabs, même si l'écoute n'a jamais commencé.
    """

    def __init__(self, stack, response, first, mp3):
        self._stack = stack
        self._closed = False
        self._chunks = self._read(response, first, mp3)

    def __iter__(self):
        return self._chunks

    def close(self):
        self._closed = True
        # Un morceau peut être en cours de lecture dans un autre fil (ASGI) : la connexion fermée l'arrête.
        with contextlib.suppress(ValueError):
            self._chunks.close()
        self._stack.close()

    def _read(self, response, first, mp3):
        partial = _partial(mp3)
        complete = False
        try:
            with self._stack, partial.open('wb') as out:
                chunk = first
                while chunk:
                    out.write(chunk)
                    yield chunk
                    chunk = response.read1(CHUNK_BYTES)
                # Une connexion fermée par ``close`` se lit aussi comme une fin : ce n'en est pas une.
                complete = not self._closed
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError) as error:
            logger.warning("Assistant vocal : voix interrompue par ElevenLabs (%s).", type(error).__name__)
        finally:
            # Écoute interrompue (téléphone parti) ou coupure : rien n'est gardé, la prochaine écoute régénère.
            if complete:
                _keep(partial, mp3)
            else:
                partial.unlink(missing_ok=True)


def _request(text, language, *, stream=False):
    url = TTS_URL.format(voice_id=urllib.parse.quote(settings.ELEVENLABS_VOICE_ID, safe=''))
    if stream:
        url += '/stream'
    url += '?' + urllib.parse.urlencode({'output_format': settings.ELEVENLABS_TTS_FORMAT})
    body = {
        'text': text,
        'model_id': settings.ELEVENLABS_TTS_MODEL,
        'language_code': language,
        'voice_settings': {
            'stability': settings.ELEVENLABS_TTS_STABILITY,
            'similarity_boost': settings.ELEVENLABS_TTS_SIMILARITY,
        },
    }
    return urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Accept': 'audio/mpeg', 'xi-api-key': settings.ELEVENLABS_API_KEY},
        method='POST',
    )


def synthesize(text, language):
    """MP3 de ``text`` dit par la voix configurée (fichier entier)."""
    if not speech_enabled():
        raise SpeechUnavailable
    try:
        with connexions.urlopen(_request(text, language), timeout=settings.ELEVENLABS_TIMEOUT_SECONDS) as response:
            data = response.read()
    except urllib.error.HTTPError as error:
        # 401 : clé refusée ; 404 : voix inconnue ; 422 : modèle ou langue refusés ; 429 : quota.
        logger.warning("Assistant vocal : synthèse refusée par ElevenLabs (HTTP %s).", error.code)
        raise SpeechUnavailable from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        logger.warning("Assistant vocal : ElevenLabs injoignable (%s).", type(error).__name__)
        raise SpeechUnavailable from error
    if not data:
        raise SpeechUnavailable
    return data


def _prune_later(folder):
    """Ménage en arrière-plan, une fois par heure : la réponse ne l'attend pas."""
    global _next_prune
    if time.monotonic() < _next_prune:
        return
    _next_prune = time.monotonic() + PRUNE_EVERY_SECONDS
    threading.Thread(target=_prune, args=(folder,), daemon=True).start()


def _prune(folder):
    """Efface les voix (et les textes en attente) plus vieux que ASSISTANT_TTS_CACHE_HOURS."""
    limit = time.time() - settings.ASSISTANT_TTS_CACHE_HOURS * 3600
    for entry in os.scandir(folder):
        try:
            if entry.is_file() and entry.stat().st_mtime < limit:
                os.remove(entry.path)
        except OSError:
            continue
