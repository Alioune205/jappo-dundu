"""
Appel des modèles de langage : Gemini d'abord, Grok (xAI) en secours.

Si Gemini échoue (clé absente ou invalide, quota épuisé, délai dépassé,
réponse vide ou illisible), la même question part vers Grok. Si les deux
échouent, ``AssistantUnavailable`` est levée : le site web répond alors avec
son assistant local, l'application mobile avec ses réponses enregistrées.

Deux usages : ``ask`` (supervision, réponse en français ou en wolof) et ``ask_json``
(assistant du donneur, réponse en JSON : voir donor_assistant.py). L'assistant
du donneur parle : il essaie des modèles rapides (ASSISTANT_DONOR_GEMINI_MODELS),
chacun avec un délai court, avant Grok. Il n'attend pas un modèle qui tarde :
sans réponse après ASSISTANT_DONOR_HEDGE_SECONDS, le suivant part aussi, et la
première bonne réponse l'emporte (Gemini « lite » répond d'habitude en 1 à 3 s,
mais reste parfois bloqué jusqu'à son délai).

Réglages (.env du backend) : GEMINI_API_KEY, GEMINI_MODEL, GROK_API_KEY,
GROK_MODEL, ASSISTANT_TIMEOUT_SECONDS. Les clés ne quittent jamais le serveur.
"""

import functools
import json
import logging
import re
import urllib.error
import urllib.request
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

from django.conf import settings

from . import connexions

logger = logging.getLogger('jappo_dundu.assistant')

GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
GROK_URL = 'https://api.x.ai/v1/chat/completions'

SYSTEM_PROMPT = """Tu es Jappo, l'assistant des tableaux de bord de la plateforme Jappo Dundu (banque de sang et lits d'hôpital au Sénégal ; la coordination des ambulances est une perspective du projet). Tu parles avec {first_name}, {job}. Ta réponse est affichée, et souvent lue à voix haute.

RÉPONDRE À LA QUESTION
- Réponds d'abord, et seulement, à ce qui est demandé. N'ajoute jamais un point de situation, des chiffres ou des demandes de sang que l'on ne t'a pas demandés.
- Une à trois phrases courtes (40 mots au plus). Pas de liste, sauf si l'on demande une liste ou un classement (alors 5 lignes « - » au plus). Gras (**…**) pour le chiffre principal seulement.
- Salutation, merci, conversation : réponds en une phrase, sans aucune donnée.
- Suis la conversation : « et à Fann ? », « et en réanimation ? », « pourquoi ? » portent sur l'échange précédent. « Dis-le en wolof », « wax ma ko ci wolof », « en français » : redis ta réponse précédente dans cette langue, et garde cette langue ensuite.
- La question est souvent dictée : la transcription peut mal écrire un mot (« dirékt » ou « derett » pour deret, « Fan » pour Fann, « olof » pour wolof). Comprends le sens. Si elle reste incompréhensible, demande simplement de répéter ; ne devine pas.
- Question sans rapport avec la plateforme : dis en une phrase ce que tu sais faire (les lits, le sang).

LANGUE
- "wo" si la dernière question est en wolof (même avec des mots français), "fr" sinon, sauf si l'on t'a demandé une langue.
- Français : naturel, phrases courtes, toujours au vouvoiement (jamais « tu », « ton », « ta »).
- Wolof : celui de tous les jours à Dakar, avec l'orthographe courante (x et non kh). Garde en français les mots que tout le monde dit en français (réseau, hôpital, service, lit, réanimation, urgence, alerte, demande, poche, groupe, donneur) et les noms des établissements. Pas de mot anglais, pas de mot rare.
- Orthographe à respecter : ñaata (combien), moo (c'est lui qui), ñoo (ce sont eux qui), gën a (le plus), mën a (pouvoir), bëgg a, léegi, deret, fees, ndax, naka, jërëjëf.
- En wolof, dis « hôpital Fann », « hôpital Principal », « hôpital Dalal Jamm », « hôpital Idrissa Pouye », « hôpital Pikine », « CNTS bi », jamais le nom officiel complet.
- Lits libres : « ñoo des » (qui restent). Urgent : « dafa jamp ». Hôpital plein : « moo gën a fees », avec les lits qui restent plutôt qu'un pourcentage.
- Écris les nombres en chiffres, dans les deux langues (la voix les lit en toutes lettres).
- Exemples de wolof (reprends ces tournures telles quelles) : « Léegi, 12 lit ñoo des ci 40. » (Il reste 12 lits libres sur 40.) « Hôpital Fann moo gën a fees : 17 lit rekk ñoo fa des. » (Fann est le plus plein : il n'y reste que 17 lits.) « Hôpital Principal moo gën a bare lit yu des : 42. » (Principal a le plus de lits libres : 42.) « Waaw, hôpital Principal moo soxla deret : ñu ngi wut 4 poche groupe O-. Dafa jamp. » (Oui, Principal a besoin de sang : on cherche 4 poches O-. C'est urgent.) « CNTS bi, 10 poche O- ñoo fa des. » (Il reste 10 poches O- au CNTS.) « Léegi, kenn soxlawul deret. » (Personne n'a besoin de sang en ce moment.)

DONNÉES
- Appuie-toi UNIQUEMENT sur les données fournies ; donne des chiffres exacts. Si l'information manque, dis-le.
- N'additionne jamais toi-même : pour l'ensemble, reprends « totaux » ; pour un établissement, son « total_lits ».
- Ne compare jamais toi-même : pour « le plus », « le moins » ou un classement, lis « classements », rangés du plus grand au plus petit (le premier a le plus, le dernier le moins). Le plus plein est le premier de « taux_d_occupation_en_pourcent ».
- « stock_de_sang » : poches en réserve ; « demandes_de_sang_ouvertes » : poches encore recherchées. Ne les confonds pas. Ne juge pas un stock (« stable », « suffisant ») : aucun seuil n'est fourni.
{scope}
- Pas d'avis médical sur un patient. Pour une urgence vitale individuelle : SAMU (1515).

FORMAT : un seul objet JSON, sans texte autour :
{{"langue": "wo" ou "fr", "reponse": "ta réponse dans cette langue", "francais": "la même réponse en français si langue vaut wo, sinon vide", "affichage": "lits" | "sang" | "situation" | null, "suggestions": ["…", "…"]}}
- "affichage" : le tableau à montrer sous ta réponse. "lits" si la question porte sur les lits de l'ensemble du réseau ou des services ; "sang" si elle porte sur les demandes de sang en général (jamais pour un stock) ; "situation" si l'on demande un point général ; null dans tous les autres cas (un seul établissement, une salutation, une traduction, une précision).
- "suggestions" : deux questions courtes (7 mots au plus) que l'utilisateur pourrait poser ensuite, dans la langue de la réponse, auxquelles les données permettent de répondre. En wolof, choisis-les telles quelles dans cette liste : {questions} ; [] pour une salutation."""


# Questions proposées en wolof : le modèle choisit, il n'en invente pas (ses phrases sonnaient faux).
WOLOF_QUESTIONS = (
    'Lan mooy xew léegi ?',
    'Ñaata lit ñoo des ?',
    'Ñaata lit ñoo des ci réanimation ?',
    'Ñaata lit ñoo des ci hôpital Fann ?',
    'Ñaata lit ñoo des ci hôpital Principal ?',
    'Ñaata lit ñoo des ci hôpital Dalal Jamm ?',
    'Ban hôpital moo gën a fees ?',
    'Ndax am na ku soxla deret ?',
    'Ban hôpital moo soxla deret ?',
    'Ban groupe lañuy wut ?',
)
# En wolof, personne ne dit le nom officiel complet : le modèle le recopiait des données.
SPOKEN_NAMES = [
    (re.compile(pattern, re.IGNORECASE), name)
    for pattern, name in (
        (r"\b(?:centre hospitalier universitaire|chu) (?:de |bu )?fann\b", 'hôpital Fann'),
        (r'\bcentre hospitalier national (?:de |bu )?pikine\b', 'hôpital Pikine'),
        (r'\bhôpital général idrissa pouye\b', 'hôpital Idrissa Pouye'),
        (r'\bhôpital principal (?:de|bu) dakar\b', 'hôpital Principal'),
        (r'\bcentre national de transfusion sanguine(?: \(cnts\))?(?: bi\b)?', 'CNTS bi'),
    )
]


# Ce que l'interlocuteur voit et peut faire, selon son rôle (données : voir snapshot.py).
SUPERVISOR_SCOPE = """- L'administrateur supervise en lecture seule : ne prétends jamais avoir agi et ne propose pas d'action
  qu'il ferait lui-même dans la plateforme ; oriente vers l'établissement concerné ou le CNTS."""
MANAGER_SCOPE = """- Son établissement est celui marqué « etablissement_de_l_utilisateur » : sans autre précision, la question porte sur lui.
- Les données fournies sont tout ce que son rôle lui permet de consulter. Si une rubrique ou un établissement n'y figure pas, dis que ces données ne font pas partie de son accès ; ne conclus jamais qu'il n'y en a pas.
- Tu consultes seulement : ne prétends jamais avoir agi. Les mises à jour, c'est l'utilisateur qui les fait dans la plateforme."""


class AssistantUnavailable(Exception):
    """Aucun fournisseur n'a pu répondre."""


class EmptyAnswer(Exception):
    """Le modèle a répondu, mais rien d'utilisable."""


# Échecs d'un modèle : on passe au suivant (HTTPError, quota ou clé refusée, en fait partie).
FAILURES = (EmptyAnswer, urllib.error.URLError, TimeoutError, OSError, KeyError, IndexError, ValueError)


def _post_json(url, body, headers, timeout=None):
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', **headers},
        method='POST',
    )
    with connexions.urlopen(request, timeout=timeout or settings.ASSISTANT_TIMEOUT_SECONDS) as response:
        return json.load(response)


def ask_gemini(system, history, prompt, json_mode=False, model=None, thinking_level=None, timeout=None):
    """``model``, ``thinking_level`` et ``timeout`` remplacent les réglages GEMINI_* s'ils sont donnés."""
    # Les modèles récents « réfléchissent » avant de répondre et cette réflexion
    # compte dans maxOutputTokens : plafond large, réflexion courte (réponse en ~5 s).
    generation = {'temperature': 0.2, 'maxOutputTokens': 2048}
    if json_mode:
        generation['responseMimeType'] = 'application/json'
    level = settings.GEMINI_THINKING_LEVEL if thinking_level is None else thinking_level
    if level:
        generation['thinkingConfig'] = {'thinkingLevel': level}
    payload = _post_json(
        GEMINI_URL.format(model=model or settings.GEMINI_MODEL),
        {
            'systemInstruction': {'parts': [{'text': system}]},
            'contents': [
                *({'role': 'model' if turn['role'] == 'assistant' else 'user', 'parts': [{'text': turn['content']}]}
                  for turn in history),
                {'role': 'user', 'parts': [{'text': prompt}]},
            ],
            'generationConfig': generation,
        },
        {'x-goog-api-key': settings.GEMINI_API_KEY},
        timeout,
    )
    parts = payload['candidates'][0]['content']['parts']
    return ''.join(part.get('text', '') for part in parts)


def ask_grok(system, history, prompt, json_mode=False, timeout=None):
    body = {
        'model': settings.GROK_MODEL,
        'messages': [
            {'role': 'system', 'content': system},
            *({'role': turn['role'], 'content': turn['content']} for turn in history),
            {'role': 'user', 'content': prompt},
        ],
        'temperature': 0.2,
        'max_tokens': 2048,
    }
    if json_mode:
        body['response_format'] = {'type': 'json_object'}
    payload = _post_json(GROK_URL, body, {'Authorization': f'Bearer {settings.GROK_API_KEY}'}, timeout)
    return payload['choices'][0]['message']['content']


PROVIDERS = (
    ('gemini', 'GEMINI_API_KEY', ask_gemini),
    ('grok', 'GROK_API_KEY', ask_grok),
)


def ask(question, snapshot, history=(), first_name='', job="l'administrateur général", supervisor=True):
    """Pose la question avec les données du réseau et les derniers échanges.

    Retourne ({langue, reponse, francais}, fournisseur). Les données ne sont
    jointes qu'à la dernière question : elles sont toujours à jour, et
    l'historique reste court.
    """
    system = SYSTEM_PROMPT.format(
        questions=' '.join(f'« {q} »' for q in WOLOF_QUESTIONS),
        first_name=first_name or 'ton interlocuteur', job=job, scope=SUPERVISOR_SCOPE if supervisor else MANAGER_SCOPE
    )
    prompt = (
        "Données actuelles du réseau (JSON) :\n"
        f"{json.dumps(snapshot, ensure_ascii=False, separators=(',', ':'))}\n\n"
        f"{_own_facility_rule(snapshot)}Question : {question}"
    )
    answer, name = _fastest_answer(
        site_providers(),
        system,
        history,
        prompt,
        parse=parse_supervision_answer,
        json_mode=True,
        hedge_after=SITE_HEDGE_SECONDS,
    )
    return answer, name.split(' ', 1)[0]


def _own_facility_rule(snapshot):
    """Rappel placé juste avant la question : les modèles rapides répondent sinon pour tout le réseau."""
    own = next((f['nom'] for f in snapshot.get('etablissements', []) if f.get('etablissement_de_l_utilisateur')), None)
    if own is None:
        return ''
    return (
        f"L'utilisateur travaille à : {own}. Si la question ne cite ni un autre établissement ni le réseau et ne "
        "compare pas les établissements, donne le chiffre de cet établissement (pas « totaux ») et nomme-le.\n\n"
    )


# Tableaux que le site sait montrer sous une réponse.
DISPLAYS = ('lits', 'sang', 'situation')
MAX_SUGGESTION_CHARS = 80


def _plain_answer(text):
    return {'langue': 'fr', 'reponse': text, 'francais': '', 'affichage': None, 'suggestions': []}


def _in_wolof(text):
    """Noms d'établissements comme on les dit, avec la majuscule en début de phrase."""
    for pattern, name in SPOKEN_NAMES:
        text = pattern.sub(name, text)
    return re.sub(r'(^|[.!?]\s+)(\**)(h)(?=ôpital)', lambda m: f'{m[1]}{m[2]}H', text)


def parse_supervision_answer(text):
    """{langue, reponse, francais, affichage, suggestions} d'une réponse de supervision ; None si elle est inutilisable.

    Un modèle qui répond en texte simple malgré la consigne reste lisible :
    son texte est repris tel quel, en français.
    """
    try:
        value = parse_json_object(text)
    except ValueError:
        # Un objet JSON coupé ou mal formé ne se montre pas à l'administrateur.
        return None if text.lstrip().startswith(('{', '[', '```')) else _plain_answer(text)
    answer, french = value.get('reponse'), value.get('francais')
    if not isinstance(answer, str) or not answer.strip():
        return None
    language = 'wo' if value.get('langue') == 'wo' else 'fr'
    suggestions = value.get('suggestions')
    if language == 'wo':
        answer = _in_wolof(answer)
        suggestions = [q for q in WOLOF_QUESTIONS if isinstance(suggestions, list) and q in suggestions]
    display = value.get('affichage') if value.get('affichage') in DISPLAYS else None
    if display == 'sang' and 'stock' in answer.lower():
        # Ce tableau montre les demandes : sous une question de stock, il embrouille.
        display = None
    return {
        'langue': language,
        'reponse': answer.strip(),
        'francais': french.strip() if language == 'wo' and isinstance(french, str) else '',
        'affichage': display,
        'suggestions': [
            s.strip()[:MAX_SUGGESTION_CHARS] for s in (suggestions if isinstance(suggestions, list) else [])
            if isinstance(s, str) and s.strip()
        ][:2],
    }


# Le modèle le plus rapide répond d'ordinaire en moins d'une seconde ; au-delà, le suivant part aussi.
SITE_HEDGE_SECONDS = 1.5
# Au-delà, mieux vaut la réponse calculée par le site que d'attendre.
SITE_TIMEOUT_SECONDS = 8


def site_providers():
    """Les modèles rapides (ASSISTANT_SITE_GEMINI_MODELS), puis GEMINI_MODEL, plus lent et souvent saturé, puis Grok."""
    gemini, grok = PROVIDERS
    timeout = min(settings.ASSISTANT_TIMEOUT_SECONDS, SITE_TIMEOUT_SECONDS)
    return [
        *_fast_gemini(settings.ASSISTANT_SITE_GEMINI_MODELS, timeout),
        (*gemini[:2], functools.partial(ask_gemini, timeout=timeout)),
        (*grok[:2], functools.partial(ask_grok, timeout=timeout)),
    ]


def donor_providers():
    """Modèles rapides de l'assistant du donneur, dans l'ordre, puis Grok.

    ASSISTANT_DONOR_GEMINI_MODELS : « modèle » ou « modèle:réflexion », séparés
    par des virgules (ex. « gemini-flash-lite-latest,gemini-3.1-flash-lite:minimal »).
    """
    timeout = settings.ASSISTANT_DONOR_TIMEOUT_SECONDS
    return [*_fast_gemini(settings.ASSISTANT_DONOR_GEMINI_MODELS, timeout), ('grok', 'GROK_API_KEY', functools.partial(ask_grok, timeout=timeout))]


def _fast_gemini(models, timeout):
    providers = []
    for entry in models.split(','):
        model, _, level = entry.strip().partition(':')
        if model:
            call = functools.partial(ask_gemini, model=model, thinking_level=level.strip(), timeout=timeout)
            providers.append((f'gemini ({model})', 'GEMINI_API_KEY', call))
    return providers


def ask_json(system, history, prompt):
    """Comme ``ask``, mais le modèle répond par un objet JSON (retourné en dict).

    Une réponse qui n'est pas un objet JSON compte comme un échec : la question
    part vers le modèle suivant. Retourne (réponse, 'gemini' ou 'grok').
    """
    answer, name = _fastest_answer(
        donor_providers(),
        system,
        history,
        prompt,
        parse=parse_json_object,
        json_mode=True,
        hedge_after=settings.ASSISTANT_DONOR_HEDGE_SECONDS,
    )
    return answer, name.split(' ', 1)[0]


def parse_json_object(text):
    """Objet JSON d'une réponse, même entourée de ```json … ``` ; ValueError sinon."""
    text = text.strip()
    if text.startswith('```'):
        text = text.split('\n', 1)[1] if '\n' in text else ''
        text = text.rsplit('```', 1)[0]
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("La réponse n'est pas un objet JSON.")
    return value


def _conversation(history):
    history = [turn for turn in history if turn.get('content')]
    # Gemini exige qu'une conversation commence par l'utilisateur.
    while history and history[0]['role'] == 'assistant':
        history.pop(0)
    return history


def _configured(providers):
    """(nom, appel) des fournisseurs dont la clé est renseignée, dans l'ordre."""
    return [(name, call) for name, key_setting, call in providers if getattr(settings, key_setting, '')]


def _answer(call, system, history, prompt, parse, json_mode):
    text = (call(system, history, prompt, json_mode=json_mode) or '').strip()
    answer = parse(text) if text else None
    if not answer:
        raise EmptyAnswer
    return answer


def _failed(name, error):
    if isinstance(error, EmptyAnswer):
        logger.warning("Assistant : réponse vide de %s, bascule sur le suivant.", name)
    elif isinstance(error, urllib.error.HTTPError):
        # 429 : quota épuisé ; 401/403 : clé refusée ; 503 : surchargé.
        # Le corps n'est pas journalisé (il peut citer la clé).
        logger.warning("Assistant : %s indisponible (HTTP %s), bascule sur le suivant.", name, error.code)
    else:
        logger.warning("Assistant : %s indisponible (%s), bascule sur le suivant.", name, type(error).__name__)


def _first_answer(providers, system, history, prompt, *, parse, json_mode=False):
    """Chaque fournisseur à son tour : le suivant seulement si le précédent a échoué."""
    history = _conversation(history)
    for name, call in _configured(providers):
        try:
            return _answer(call, system, history, prompt, parse, json_mode), name
        except FAILURES as error:
            _failed(name, error)
    raise AssistantUnavailable


def _fastest_answer(providers, system, history, prompt, *, parse, json_mode, hedge_after):
    """Comme ``_first_answer``, sans attendre un fournisseur qui tarde.

    Le suivant part dès que le précédent échoue, ou après ``hedge_after``
    secondes sans réponse (le précédent continue) : la première bonne réponse
    l'emporte. Un appel abandonné finit seul, borné par son propre délai.
    """
    if not hedge_after or hedge_after <= 0:
        return _first_answer(providers, system, history, prompt, parse=parse, json_mode=json_mode)
    waiting = _configured(providers)
    if not waiting:
        raise AssistantUnavailable
    history = _conversation(history)
    pool = ThreadPoolExecutor(max_workers=len(waiting), thread_name_prefix='assistant')
    running = {}

    def launch():
        name, call = waiting.pop(0)
        running[pool.submit(_answer, call, system, history, prompt, parse, json_mode)] = name

    try:
        launch()
        while running:
            done, _ = wait(running, timeout=hedge_after if waiting else None, return_when=FIRST_COMPLETED)
            if not done:
                slow = ', '.join(running.values())
                logger.info("Assistant : %s tarde (plus de %s s), %s part aussi.", slow, hedge_after, waiting[0][0])
                launch()
                continue
            for future in done:
                name = running.pop(future)
                try:
                    return future.result(), name
                except FAILURES as error:
                    _failed(name, error)
                    if waiting:
                        launch()
        raise AssistantUnavailable
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
