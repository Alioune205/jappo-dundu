"""
Assistant vocal du donneur : question parlée (wolof ou français) → question connue.

1. ``transcribe`` envoie l'enregistrement à ElevenLabs Scribe, qui le met en
   texte (le wolof est pris en charge). L'audio n'est jamais conservé par
   Jappo Dundu : il passe en mémoire, part chez ElevenLabs, puis est oublié.
2. ``match_question`` reconnaît dans ce texte l'une des quatre questions de
   l'application (où donner, puis-je donner, me préparer, alertes) par des
   mots-clés wolof et français. Aucune réponse n'est générée : l'application
   lit ensuite la réponse enregistrée, calculée sur ses propres données.

Réglages (.env du backend) : ELEVENLABS_API_KEY, ELEVENLABS_STT_MODEL,
ELEVENLABS_STT_LANGUAGE, ELEVENLABS_TIMEOUT_SECONDS. La clé ne quitte jamais
le serveur.

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

import json
import logging
import re
import unicodedata
import urllib.error
import urllib.request
import uuid

from django.conf import settings

from . import connexions

logger = logging.getLogger('jappo_dundu.assistant')

STT_URL = 'https://api.elevenlabs.io/v1/speech-to-text'

QUESTIONS = ('where', 'eligibility', 'prepare', 'alerts')

# Langue choisie par le donneur dans l'application → code de langue de Scribe.
# Le wolof reste la langue réglée (ELEVENLABS_STT_LANGUAGE).
STT_LANGUAGES = {'fr': 'fra'}


class TranscriptionUnavailable(Exception):
    """ElevenLabs n'a pas pu transcrire (clé absente ou refusée, service injoignable)."""


def voice_enabled():
    return bool(settings.ELEVENLABS_API_KEY)


def _multipart(fields, file_field, filename, content_type, data):
    boundary = uuid.uuid4().hex
    parts = []
    for name, values in fields.items():
        for value in values if isinstance(values, (list, tuple)) else (values,):
            parts.append(
                f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
            )
    parts.append(
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
            f'Content-Type: {content_type}\r\n\r\n'
        ).encode()
        + data
        + b'\r\n'
    )
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), f'multipart/form-data; boundary={boundary}'


def transcribe(data, filename='question.m4a', content_type='audio/mp4', keyterms=(), language=None):
    """Texte prononcé dans l'enregistrement (chaîne vide si rien n'est entendu).

    ``keyterms`` : mots attendus (noms des hôpitaux, groupes…), que la transcription écrit alors correctement.
    ``language`` : langue choisie dans l'application ('fr' : le donneur parle français) ;
    sinon la langue réglée (le wolof).
    """
    if not voice_enabled():
        raise TranscriptionUnavailable
    fields = {'model_id': settings.ELEVENLABS_STT_MODEL, 'tag_audio_events': 'false'}
    if keyterms:
        fields['keyterms'] = keyterms
    code = STT_LANGUAGES.get(language) or settings.ELEVENLABS_STT_LANGUAGE
    if code:
        # Langue imposée : sans elle, une question courte en wolof peut être prise pour du français.
        fields['language_code'] = code
    body, multipart_type = _multipart(fields, 'file', filename, content_type, data)
    request = urllib.request.Request(
        STT_URL,
        data=body,
        headers={'Content-Type': multipart_type, 'Accept': 'application/json', 'xi-api-key': settings.ELEVENLABS_API_KEY},
        method='POST',
    )
    try:
        with connexions.urlopen(request, timeout=settings.ELEVENLABS_TIMEOUT_SECONDS) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as error:
        # 401 : clé refusée ; 429 : quota ; 422 : audio illisible. Le corps n'est pas journalisé.
        logger.warning("Assistant vocal : transcription refusée par ElevenLabs (HTTP %s).", error.code)
        raise TranscriptionUnavailable from error
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
        logger.warning("Assistant vocal : ElevenLabs injoignable (%s).", type(error).__name__)
        raise TranscriptionUnavailable from error
    text = payload.get('text') if isinstance(payload, dict) else None
    return text.strip() if isinstance(text, str) else ''


# --- Reconnaissance de la question ------------------------------------------
#
# Chaque indice est une expression cherchée dans le texte normalisé (minuscules,
# sans accents ni ponctuation, « ñ » écrit « ny »), avec un poids. La question
# qui cumule le plus de points l'emporte, à condition d'atteindre MIN_SCORE et
# de ne pas être à égalité : sinon l'application dit « je n'ai pas compris ».
#
# Exemples : « Fan laa mën a joxe deret ? » → where ; « Ndax mën naa joxe ? » →
# eligibility ; « Lan laa wara def laata joxe ? » → prepare ; « Am na ku soxla
# deret ? » → alerts. Les mots communs à toutes les questions (joxe, deret)
# ne comptent pas.

CUES = {
    'where': (
        (r'\bfan\b', 3),  # où
        (r'\bana\b', 1),  # où est (aussi « ana alerte yi »)
        (r'\bcentre', 3),
        (r'\b[hl]?opita', 3),  # hôpital, lopitaan
        (r'\bcnts\b', 3),
        (r'\bjege', 3),  # proche
        (r'\byoon', 2),  # chemin
        (r'\bitineraire', 3),
        (r'\bdem\b', 1),  # aller
        (r'\bbegg\b', 2),  # « dama bëgg joxe deret » : je veux donner
        (r'\bou (est|se|puis|peut|aller|donner|je|trouver)', 4),  # « où est-ce que je peux » : où l'emporte
        (r'\bproche', 3),
        (r'\badresse', 2),
        (r'\bveux donner', 2),
    ),
    'eligibility': (
        (r'\bndax\b', 2),  # est-ce que
        (r'\bmen naa\b', 2),  # je peux
        (r'\bmen\b', 1),
        (r'\bkany\b', 3),  # quand
        (r'\bban (bes|jamono)', 3),  # quel jour, quel moment
        (r'\bjox(aat|eet|ati|eeti)', 3),  # redonner
        (r'\btey\b', 1),  # aujourd'hui
        (r'\bleegi\b', 1),  # maintenant
        (r'\b(apte|eligible)', 3),
        (r'\bpuis ?je\b', 2),
        (r'\best ce que je peux\b', 2),
        (r'\bpeux\b', 1),
        (r'\bquand\b', 3),
        (r'\bprochain', 2),
    ),
    'prepare': (
        (r'\bwa{1,2}j', 3),  # waajal, waajalu : se préparer
        (r'\blaata\b', 2),  # avant
        (r'\blekk', 3),  # manger
        (r'\bnaan', 2),  # boire
        (r'\bndox\b', 2),  # eau
        (r'\bnaka\b', 1),  # comment
        (r'\bdef\b', 1),  # faire
        (r'\blan\b', 1),  # quoi
        (r'\byobb', 2),  # apporter
        (r'\bprepar', 3),
        (r'\b(manger|boire|conseil)', 3),
        (r'\bavant\b', 2),
    ),
    'alerts': (
        (r'\bsoxla', 3),  # avoir besoin
        (r'\balerte', 3),
        (r'\burgen', 3),
        (r'\bbesoin', 3),
        (r'\bdemande', 2),
        (r'\bku\b', 1),  # quelqu'un
        (r'\bkan\b', 1),  # qui
        (r'\b(malaad|feebar)', 2),  # malade
    ),
}

MIN_SCORE = 2

_COMPILED = {question: [(re.compile(pattern), weight) for pattern, weight in cues] for question, cues in CUES.items()}


def normalize(text):
    """Minuscules, « ñ » → « ny », sans accents ni ponctuation, espaces simples."""
    text = (text or '').lower().replace('ñ', 'ny')
    text = ''.join(c for c in unicodedata.normalize('NFD', text) if unicodedata.category(c) != 'Mn')
    text = re.sub(r"[^a-z0-9]+", ' ', text)
    return text.strip()


def question_scores(text):
    """Points de chaque question pour ce texte (utile pour régler les mots-clés)."""
    normalized = normalize(text)
    return {
        question: sum(weight for pattern, weight in cues if pattern.search(normalized))
        for question, cues in _COMPILED.items()
    }


def match_question(text):
    """La question reconnue ('where', 'eligibility', 'prepare', 'alerts') ou None."""
    scores = question_scores(text)
    best = max(scores.values())
    if best < MIN_SCORE:
        return None
    winners = [question for question, score in scores.items() if score == best]
    return winners[0] if len(winners) == 1 else None
