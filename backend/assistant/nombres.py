"""
Texte à dire : ce que la voix de synthèse lit mal est écrit en toutes lettres.

En wolof, la voix bute sur les chiffres (« 491 » devient incompréhensible) :
``spoken`` les écrit comme on les dit (« ñeenti téeméer ak juróom ñeent fukk ak
benn »). Les groupes sanguins (« O- ») sont développés dans les deux langues.
Le texte affiché garde ses chiffres, plus rapides à lire.

Formes à faire relire par l'équipe, comme les autres textes en wolof.
"""

import re

UNITS = (
    '', 'benn', 'ñaar', 'ñett', 'ñeent', 'juróom',
    'juróom benn', 'juróom ñaar', 'juróom ñett', 'juróom ñeent',
)
TENS = {1: 'fukk', 3: 'fanweer'}
LIMIT = 1_000_000

# Devant ces mots, le nombre prend sa forme liée : « juróomi lit », « fukki poche ».
NOUNS = (
    r'lits?|poches?|demandes?|services?|h[oô]pital|h[oô]pitaux|[eé]tablissements?|centres?|cliniques?|groupes?|'
    r'alertes?|urgences?|patients?|donneurs?|r[eé]gions?|jours?|fan|waxtu|minutes?|minit|at|kilos?|kilo|nit'
)

NUMBER = re.compile(
    r'(?<![\w/.,:+-])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?![\d/:]|[.,]\d|[A-Za-zÀ-ÿ])'
    r'(?:[ \u00a0\u202f]?(%))?'
    rf'(?=(\s+(?:{NOUNS})\b)?)',
    re.IGNORECASE,
)
BLOOD_GROUP = re.compile(r'(?<!\w)(AB|A|B|O)([+\-−])(?![\w+\-−])')
SAMU = re.compile(r'(?<!\d)1515(?!\d)')


def _linked(words):
    """Forme liée, devant un nom ou devant « téeméer » et « junni » : ñaar → ñaari."""
    if words in ('benn', 'junni') or words.endswith('junni'):
        return words
    return f'{words}i'


def wolof_number(n):
    """Nombre entier (0 à 999 999) en toutes lettres, en wolof."""
    if n == 0:
        return 'tus'
    parts = []
    thousands, rest = divmod(n, 1000)
    if thousands:
        parts.append('junni' if thousands == 1 else f'{_linked(wolof_number(thousands))} junni')
    hundreds, rest = divmod(rest, 100)
    if hundreds:
        parts.append('téeméer' if hundreds == 1 else f'{_linked(UNITS[hundreds])} téeméer')
    tens, units = divmod(rest, 10)
    if tens:
        parts.append(TENS.get(tens) or f'{UNITS[tens]} fukk')
    if units:
        parts.append(UNITS[units])
    return ' ak '.join(parts)


def _say(match):
    whole, decimals, percent, noun = match.groups()
    n = int(re.sub(r'\D', '', whole))
    if n >= LIMIT:
        return match.group(0)
    words = wolof_number(n)
    if decimals:
        words = f'{words} virgule {wolof_number(int(decimals))}'
    if percent:
        return f'{words} ci téeméer'
    return _linked(words) if noun and not decimals and n else words


def spoken(text, language):
    """``text`` tel que la voix doit le dire, en ``language`` ('wo' ou 'fr')."""
    text = BLOOD_GROUP.sub(lambda m: f"{m[1]} {'positif' if m[2] == '+' else 'négatif'}", text)
    if language != 'wo':
        return text
    text = SAMU.sub('fukk ak juróom, fukk ak juróom', text)
    return NUMBER.sub(_say, text)
