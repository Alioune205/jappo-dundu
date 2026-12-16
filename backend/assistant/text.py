"""
Outils de texte pour le français tel qu'on le tape : sans accents, avec des
fautes, des abréviations et quelques mots wolof.

``normalize`` ramène une phrase à une forme comparable, ``tokens`` la découpe
en racines (pluriels et suffixes courants retirés) sans les mots vides.
"""

import re
import unicodedata

# Mots vides : n'apportent rien à la recherche.
STOPWORDS = frozenset(
    """
    a au aux avec ce ces cet cette c d de des du elle en et eux il ils je j la le les leur leurs lui
    ma mais me meme mes moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te
    tes toi ton tu un une vos votre vous y est sont etre ai as avons avez ont suis es etait fait faire
    l s t m n dans plus tres bien alors donc aussi comme quand si ici la-bas cela ca ceci svp stp merci
    bonjour salut peux peut pouvez pourrais pourriez voudrais veux dis dire moi-meme mbaa nanga def
    """.split()
)

# Abréviations, fautes fréquentes et mots wolof ramenés au terme de la base.
ALIASES = {
    'rea': 'reanimation', 'reani': 'reanimation', 'reanim': 'reanimation', 'usi': 'reanimation',
    'neonat': 'neonatologie', 'neonatal': 'neonatologie', 'maternite': 'maternite', 'mater': 'maternite',
    'pedia': 'pediatrie', 'pediatrique': 'pediatrie', 'chir': 'chirurgie', 'urgence': 'urgences',
    'ambulence': 'ambulance', 'ambulences': 'ambulances', 'ambulans': 'ambulance', 'anbulance': 'ambulance',
    'hopitale': 'hopital', 'hopitaux': 'hopital', 'hospital': 'hopital', 'hosto': 'hopital',
    'sangs': 'sang', 'sanguin': 'sang', 'sanguine': 'sang', 'sanguins': 'sang', 'transfusionnel': 'transfusion',
    'poche': 'poches', 'unites': 'poches', 'unite': 'poches', 'cgr': 'globules',
    'dispo': 'disponible', 'dispos': 'disponibles', 'dispon': 'disponible',
    'samu': 'samu', 'regul': 'regulation', 'regulateur': 'regulation',
    'penurie': 'penurie', 'rupture': 'penurie', 'manque': 'penurie',
    'prevision': 'prevision', 'prediction': 'prevision', 'predictions': 'prevision', 'previsions': 'prevision',
    'lit': 'lits', 'lal': 'lits', 'lals': 'lits',
    # Wolof courant
    'deret': 'sang', 'dereet': 'sang', 'jaay': 'donner', 'joxe': 'donner', 'mbir': 'situation',
    'ana': 'ou', 'nata': 'combien', 'ñaata': 'combien', 'naata': 'combien', 'loolu': 'cela',
    'opitaal': 'hopital', 'loppitaan': 'hopital', 'lopitaan': 'hopital', 'oto': 'ambulance',
}

_SUFFIXES = (
    'issements', 'issement', 'ements', 'ement', 'ations', 'ation', 'ateurs', 'ateur', 'atrices', 'atrice',
    'ances', 'ance', 'ences', 'ence', 'ites', 'ite', 'ibles', 'ible', 'ables', 'able', 'iques', 'ique',
    'euses', 'euse', 'eurs', 'eur', 'ives', 'ive', 'ifs', 'if', 'aux', 'ees', 'ee', 'es', 'er', 'ez', 's', 'x', 'e',
)

_WORD = re.compile(r"[a-z0-9]+(?:[+-](?![a-z0-9]))?")
_SPACES = re.compile(r"\s+")


def strip_accents(text):
    return ''.join(c for c in unicodedata.normalize('NFD', text) if unicodedata.category(c) != 'Mn')


def normalize(text):
    """Minuscules, sans accents, apostrophes et signes moins unifiés, espaces réduits."""
    text = strip_accents(str(text or '').lower())
    text = text.replace('’', "'").replace('−', '-').replace('–', '-').replace('—', '-')
    return _SPACES.sub(' ', text).strip()


def stem(word):
    """Racine grossière : assez pour rapprocher « disponibles » et « disponibilité »."""
    for suffix in _SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            return word[: -len(suffix)]
    return word


def words(text):
    """Mots normalisés (alias appliqués), mots vides compris."""
    return [ALIASES.get(w, w) for w in _WORD.findall(normalize(text).replace("'", ' '))]


def tokens(text):
    """Racines des mots porteurs de sens."""
    return [stem(w) for w in words(text) if w not in STOPWORDS and len(w) > 1]
