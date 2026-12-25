"""
Salutations et politesses adressées à Jappo IA (site).

« Salam aleykoum » appelle un salut, pas un point de situation : la réponse est
immédiate, sans modèle de langage ni chiffres. Dès que la phrase contient autre
chose (« Bonjour, combien de lits libres ? »), c'est une question ordinaire.

``without_repeats`` nettoie aussi une question dictée : hésitations et phrases
répétées par la transcription.
"""

import re
import unicodedata

# (genre, langue de la réponse, tournures) sur un texte sans accents ni ponctuation.
PHRASES = (
    ('salut', 'wo', r'(?:as+)?a?sala+m\w*(?: m?a*l[aeiy]+k\w*)?|(?:wa )?m?a*l[aeiy]+k(?:u|ou|oo)m(?: sala+m)?'),
    ('forme', 'wo', r'(?:na|naka) ?nga def|naka mu|naka (?:suba|ngoon|guddi) si|yaa? ngi (?:ci|si) jamm|jamm nga am'),
    ('forme', 'fr', r'(?:comment )?ca va(?: bien)?|comment (?:allez vous|vas tu|tu vas|vous allez)|(?:tu vas|vous allez) bien'),
    ('salut', 'fr', r'bonjour|bonsoir|salut|coucou|hello|bjr|bsr'),
    ('merci', 'wo', r'jere ?jef(?: waay)?|jaa ?jef|jerejef(?: lool)?'),
    ('merci', 'fr', r'merci(?: beaucoup| bien)?'),
    ('depart', 'wo', r'ba beneen(?: yoon)?|ba (?:ci|si) kanam|ba suba|mangi dem'),
    ('depart', 'fr', r'au revoir|a bientot|a plus(?: tard)?|bonne (?:journee|soiree|nuit)'),
)
PATTERNS = [(kind, language, re.compile(rf'\b(?:{pattern})\b')) for kind, language, pattern in PHRASES]
# Mots qui accompagnent un salut sans en changer le sens.
FILLERS = re.compile(r'\b(?:euh|heu|hum|ah|oh|jappo|ia|cher|chere|monsieur|madame|docteur|waay|et|ak)\b')

REPLIES = {
    ('salut', 'wo'): ('Maalekum salaam ! Lan nga bëgg xam ?', 'Wa aleykoum salam ! Que voulez-vous savoir ?'),
    ('forme', 'wo'): ('Maa ngi fi rekk, jërëjëf. Lan nga bëgg xam ?', 'Je vais bien, merci. Que voulez-vous savoir ?'),
    ('merci', 'wo'): ('Ñoo ko bokk.', 'Avec plaisir.'),
    ('depart', 'wo'): ('Ba beneen yoon. Jàmm ak jàmm.', 'À la prochaine. Prenez soin de vous.'),
    ('salut', 'fr'): ('Bonjour. En quoi puis-je vous aider ?', ''),
    ('forme', 'fr'): ('Très bien, merci. En quoi puis-je vous aider ?', ''),
    ('merci', 'fr'): ('Avec plaisir.', ''),
    ('depart', 'fr'): ('Au revoir, et bon courage.', ''),
}


def plain(text):
    """Texte en minuscules, sans accents ni ponctuation."""
    text = ''.join(c for c in unicodedata.normalize('NFD', text.lower()) if not unicodedata.combining(c))
    return ' '.join(re.sub(r'[^\w]+', ' ', text).split())


def courtesy(question):
    """{langue, reponse, francais} si la phrase n'est qu'une politesse, sinon None."""
    rest = plain(question)
    found = set()
    for kind, language, pattern in PATTERNS:
        rest, count = pattern.subn(' ', rest)
        if count:
            found.add((kind, language))
    if not found or FILLERS.sub(' ', rest).strip():
        return None
    # « Salam, nanga def ? » : on répond à la seconde partie ; le wolof l'emporte sur le français.
    kind = next(k for k in ('forme', 'salut', 'merci', 'depart') if any(k == f for f, _ in found))
    language = 'wo' if any(spoken == 'wo' for _, spoken in found) else 'fr'
    answer, french = REPLIES[kind, language]
    return {'langue': language, 'reponse': answer, 'francais': french, 'affichage': None, 'suggestions': []}


def without_repeats(transcript):
    """Question dictée, sans « euh » ni phrase dite deux fois de suite."""
    text = re.sub(r'(?i)\b(?:euh+|heu+|hum+)\b[\s,.…]*', '', transcript).strip()
    kept = []
    for part in re.findall(r'[^.,!?;…]+[.,!?;…]*', text):
        if kept and plain(part) == plain(kept[-1]):
            # La répétition finit la phrase : on garde sa ponctuation.
            kept[-1] = part
        elif plain(part):
            kept.append(part)
    text = ''.join(kept).strip()
    return text[:1].upper() + text[1:]
