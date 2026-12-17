"""
Voix des réponses de l'assistant du donneur : synthèse ElevenLabs.

Une réponse générée par l'IA est dite avec la voix « woof » de l'équipe (la
même que les enregistrements de l'application), dans la langue du donneur.

1. ``prepare`` réserve la voix d'une réponse et retourne son identifiant :
   une empreinte signée (HMAC avec SECRET_KEY) du texte et des réglages.
   Rien n'est encore facturé ; l'API répond aussitôt avec le texte.
2. ``audio_path`` génère le MP3 à la première écoute, puis le garde : une
   réponse réécoutée, ou identique à une précédente, n'est payée qu'une fois.

L'identifiant ne se devine pas et ne contient pas le texte : l'adresse du MP3
peut être lue sans jeton de connexion (le lecteur audio du téléphone n'en
envoie pas). Les fichiers sont effacés après ASSISTANT_TTS_CACHE_HOURS.

Réglages (.env du backend) : ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID,
ELEVENLABS_TTS_MODEL, ELEVENLABS_TTS_STABILITY, ELEVENLABS_TTS_SIMILARITY,
ELEVENLABS_TTS_FORMAT, ASSISTANT_TTS_CACHE_DIR, ASSISTANT_TTS_CACHE_HOURS.
Sans ELEVENLABS_VOICE_ID, les réponses s'affichent sans voix générée.

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

import json
import logging
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from django.conf import settings
from django.utils.crypto import salted_hmac

logger = logging.getLogger('jappo_dundu.assistant')

TTS_URL = 'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}'
AUDIO_ID = re.compile(r'^[0-9a-f]{64}$')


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
    text = (text or '').strip()
    if not speech_enabled() or not text:
        return None
    key = audio_id(text, language)
    folder = _cache_dir()
    try:
        folder.mkdir(parents=True, exist_ok=True)
        _prune(folder)
        if not (folder / f'{key}.mp3').exists():
            (folder / f'{key}.json').write_text(json.dumps({'text': text, 'language': language}), encoding='utf-8')
    except OSError as error:
        logger.warning("Assistant vocal : dossier des voix inaccessible (%s).", type(error).__name__)
        return None
    return key


def audio_path(key):
    """Chemin du MP3 de ``key``, généré au besoin.

    LookupError : identifiant inconnu (jamais préparé, ou effacé).
    SpeechUnavailable : ElevenLabs n'a pas pu générer la voix.
    """
    if not AUDIO_ID.match(key or ''):
        raise LookupError(key)
    folder = _cache_dir()
    mp3 = folder / f'{key}.mp3'
    if mp3.exists():
        return mp3
    pending = folder / f'{key}.json'
    try:
        job = json.loads(pending.read_text(encoding='utf-8'))
        text, language = job['text'], job['language']
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise LookupError(key) from error
    data = synthesize(text, language)
    partial = folder / f'{key}.{uuid.uuid4().hex}.part'
    partial.write_bytes(data)
    os.replace(partial, mp3)
    pending.unlink(missing_ok=True)
    return mp3


def synthesize(text, language):
    """MP3 de ``text`` dit par la voix configurée."""
    if not speech_enabled():
        raise SpeechUnavailable
    url = TTS_URL.format(voice_id=urllib.parse.quote(settings.ELEVENLABS_VOICE_ID, safe=''))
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
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Accept': 'audio/mpeg', 'xi-api-key': settings.ELEVENLABS_API_KEY},
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=settings.ELEVENLABS_TIMEOUT_SECONDS) as response:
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


def _prune(folder):
    """Efface les voix (et les textes en attente) plus vieux que ASSISTANT_TTS_CACHE_HOURS."""
    limit = time.time() - settings.ASSISTANT_TTS_CACHE_HOURS * 3600
    for entry in os.scandir(folder):
        try:
            if entry.is_file() and entry.stat().st_mtime < limit:
                os.remove(entry.path)
        except OSError:
            continue
