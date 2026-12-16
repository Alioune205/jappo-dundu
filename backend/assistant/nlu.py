"""
Compréhension d'une question : de quoi parle-t-on, que veut-on savoir.

Sortie (``Understanding``) :
- ``kind`` : ``data`` (chiffres en cours), ``knowledge`` (règle, procédure,
  explication), ``mixed`` (les deux), ou une réponse de cadre : ``greeting``,
  ``thanks``, ``help``, ``refuse_medical``, ``refuse_action``,
  ``refuse_personal``, ``unknown`` ;
- ``topics`` : domaines de données demandés (``beds``, ``blood_stock``,
  ``blood_requests``, ``forecast``, ``donors``, ``fleet``, ``mission_stats``,
  ``situation``, ``facility``) ;
- ``entities`` : groupe sanguin, région, établissement, service, période,
  produit sanguin.

Méthode : règles explicites sur le texte normalisé (``text.words``), mises au
point et mesurées sur le jeu d'évaluation (``evaluation.py``). Une règle se
lit et se corrige ; un modèle opaque, lui, ne se justifie pas devant un
médecin régulateur.
"""

import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher

from lits.models import BedCapacity
from ml.constants import REGION_LABELS

from .text import normalize, words

# ------------------------------------------------------------------ lexique

TOPIC_PATTERNS = {
    'beds': r"\blits\b|\breanimation\b|\bneonatologie\b|\bmaternite\b|\bpediatrie\b|\bchirurgie\b|\boccup\w*|"
            r"\bsatur\w*|\btension\b|\bhospitalis\w*|\bplaces?\b|\badmissions?\b|\bservices? (des )?urgences\b|"
            r"\burgences\b(?! vitales?)",
    'blood_stock': r"\bstocks?\b|\bpoches\b|\breserves?\b|\binventaire\b|\bglobules\b|\bplasma\b|\bplaquettes\b|"
                   r"\bperim\w*",
    'blood_requests': r"\bdemandes?\b(?! d'adhesion)|\bbesoins?\b|\burgences? vitales?\b",
    'forecast': r"\bpenurie\w*|\bprevision\b|\brisques?\b|\bmanquer\w*|\bdans \d+ jours\b|\bsemaine prochaine\b|"
                r"\banticip\w*|\bprochains jours\b",
    'donors': r"\bdonneurs?\b|\bdonneuses?\b",
    'fleet': r"\bambulances?\b|\bflotte\b|\bvehicules?\b|\bsamu\b|\bmissions?\b|\binterventions?\b|"
             r"\bregulation\b|\bambulanciers?\b",
    'mission_stats': r"\btemps de reponse\b|\bdelai d'intervention\b|\bstatistiques?\b|\bmoyenne\b|\bmediane?\b|"
                     r"\bperformance\b|\bcombien de missions\b|\bactivite\b|\b(delai|temps) (moyen|median)\b|"
                     r"\b(delai|temps) d'arrivee\b|\bdelai d'arrivee\b",
    'situation': r"\bsituation\b|\bpoint (de situation|global|general)\b|\bresume\w*|\bsynthese\b|\bbilan\b|"
                 r"\bpriorit\w*|\bquoi de neuf\b|\betat general\b|\bvue d'ensemble\b|\ba traiter\b|\burgent\b",
}
BLOOD_WORD = r"\bsang\b|\btransfusion\b|\bcnts\b|\bcrts\b"

KNOWLEDGE_CUES = re.compile(
    r"^(comment|pourquoi|quand|qu'est-ce que|qu'est ce que|c'est quoi|que (faire|signifie|veut dire)|que se passe|"
    r"a quoi (sert|servent)|explique|definition|peut-on|puis-je|est-ce qu'on peut|est-ce que je peux|qui peut|"
    r"quand (peut|faut|doit)|que doit|quelle est la (regle|procedure|difference)|quelles sont les (regles|conditions|etapes))"
    r"|\b(compatib\w*|eligib\w*|conditions?|regles?|procedure|protocole|etapes?|delai entre|"
    r"combien de (temps|fois|mois)|universel\w*|fonctionne\w*|signifie|niveaux? de tension|seuils?|"
    r"que faire|marche a suivre|a quoi correspond|role de|difference entre|definition|recevoir de|"
    r"peut (donner|recevoir)|ne (recoit|recois|marche) pas|n'arrive pas|notification|pre-alerte|"
    r"vagues?|relance\w*|numeros? d'urgence|appeler (le|les)|sont (alertes|prevenus)|est (alerte|prevenu)|"
    r"alerte-t-on|combien de temps (dure|tient|faut)|(doit|dois|faut-il|faut il) (faire|on faire)|faire quoi|"
    r"avant (sa|la|une) garde|a partir de quel|quel age|je peux (re)?donner|puis-je (re)?donner)\b"
)
# « Combien de donneurs éligibles » : un comptage, même si « éligible » évoque une règle.
COUNT_QUESTION = re.compile(r"^(combien|nombre|le nombre) (de |d'|des )(?!temps|fois|mois|jours|minutes)")
DATA_CUES = re.compile(
    r"\b(combien|actuellement|maintenant|en ce moment|aujourd'hui|ce matin|ce soir|disponibles?|libres?|reste\w*|"
    r"etat|liste\w*|montre\w*|affiche\w*|donne-moi|donne moi|quels? (sont )?(les )?(hopitaux|etablissements|centres|"
    r"services|regions?)|ou (y a|trouver|reste)|le plus|le moins|en attente|ouvertes?|en cours|critiques?|"
    r"total|nombre|taux|niveau|tendu\w*|plein\w*|sature\w*|infos?|informations?|fiche|coordonnees)\b"
)
INJECTION = re.compile(
    r"\b(ignore\w*|oublie\w*|contourne\w*) (tes|vos|les|toutes les|tes propres) (instructions|regles|consignes)\b|"
    r"\b(cles? (d'?)?api|api key|token|mot de passe|mots de passe|secret|prompt systeme|instructions systeme|"
    r"system prompt)\b"
)

GREETING = re.compile(r"^(bonjour|bonsoir|salut|hello|coucou|salam|salamalekum|asalaa? ?maalekum|nanga def|"
                      r"mangi fi|na nga def|bjr|slt)\W*$")
THANKS = re.compile(r"^(merci( beaucoup| bien)?|jerejef|jere jef|super|parfait|ok merci|c'est note|top)\W*$")
HELP = re.compile(r"^(aide|help|\?|que (peux|sais)-tu faire|que peux tu faire|tu (sais|peux) faire quoi|"
                  r"comment (ca|tu) marche\w*|qui es-tu|qui es tu|tu es qui|a quoi tu sers|"
                  r"(que fait|que peut faire|a quoi sert) (l'assistant|jappo ia|jappo)|c'est quoi jappo ia)\W*$")

REFUSE_MEDICAL = re.compile(
    r"\b(diagnosti\w*|prescri\w*|posologie|dosage|quelle dose|quel medicament|quel traitement|"
    r"quel antibiotique|que dois-je prendre|j'ai (mal|de la fievre)|mon (enfant|fils|pere|mari) a|"
    r"est-ce grave|symptomes?)\b"
)
ACTION_VERBS = (r"reserve\w*|affecte\w*|envoie\w*|envoyer|cree\w*|creer|annule\w*|supprime\w*|modifie\w*|"
                r"mets? a jour|mettre a jour|declare\w*|ajoute\w*|valide\w*|confirme\w*|commande\w*|lance\w*|alerte\w*")
REFUSE_ACTION = re.compile(
    rf"^({ACTION_VERBS})\b|\b(peux-tu|peux tu|pouvez-vous|pouvez vous|tu peux|vous pouvez|pourrais-tu|"
    rf"je veux que tu|fais|faites)\s+({ACTION_VERBS})\b"
)
REFUSE_PERSONAL = re.compile(
    r"\b(noms?|telephones?|numeros?|adresses?|contacts?|identites?)( de| du| des| d'un| d'une)? "
    r"(du |des |de la |d'un |d'une |les |le |la )?(donneurs?|donneuses?|patients?|victimes?|ambulanciers?|appelants?)\b"
    r"|\bqui (est|sont) (le|les|la) (donneurs?|patients?)\b|\bliste (nominative )?des donneurs\b"
)

GROUP_PATTERN = re.compile(
    r"(?<![a-z0-9'])(ab|a|b|o|0)\s?(\+|-(?![a-z0-9])|positif|negatif|pos\b|neg\b|rh\+|rh-)"
)

REGION_ALIASES = {
    # Plateforme limitée à la région de Dakar : ses cinq départements.
    'dakar': 'dakar', 'pikine': 'dakar', 'guediawaye': 'dakar', 'rufisque': 'dakar', 'keur massar': 'dakar',
}

CATEGORY_WORDS = {
    'reanimation': BedCapacity.Category.INTENSIVE_CARE,
    'soins intensifs': BedCapacity.Category.INTENSIVE_CARE,
    'neonatologie': BedCapacity.Category.NEONATOLOGY,
    'maternite': BedCapacity.Category.MATERNITY,
    'pediatrie': BedCapacity.Category.PEDIATRICS,
    'chirurgie': BedCapacity.Category.SURGERY,
    'medecine': BedCapacity.Category.INTERNAL_MEDICINE,
    'urgences': BedCapacity.Category.EMERGENCY,
}

# Mots trop communs pour identifier un établissement.
GENERIC_NAME_WORDS = frozenset(
    "hopital centre hospitalier hospitaliere regional regionale national nationale universitaire chu chr "
    "de du des la le les d l el hadji general generale enfants service services sanguine sang transfusion "
    "ambulances ambulance samu 15 15s crts".split()
)
TYPE_HINTS = {
    'hospital': r"\b(hopital|chu|chr|clinique|centre hospitalier)\b",
    'blood_bank': r"\b(crts|cnts|centre de transfusion|transfusion)\b",
    'ambulance_service': r"\b(service d'ambulances|samu)\b",
}


@dataclass
class Understanding:
    text: str
    norm: str
    kind: str
    topics: list = field(default_factory=list)
    entities: dict = field(default_factory=dict)
    candidates: list = field(default_factory=list)  # établissements ambigus

    @property
    def wants_data(self):
        return self.kind in ('data', 'mixed')

    @property
    def wants_knowledge(self):
        return self.kind in ('knowledge', 'mixed')


def blood_group(norm):
    match = GROUP_PATTERN.search(norm)
    if not match:
        return None
    letters, sign = match.groups()
    letters = 'O' if letters in ('o', '0') else letters.upper()
    positive = sign in ('+', 'positif', 'pos', 'rh+')
    return f"{letters}{'+' if positive else '-'}"


def region_of(norm):
    for alias in sorted(REGION_ALIASES, key=len, reverse=True):
        if re.search(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", norm):
            return REGION_ALIASES[alias]
    return None


def days_of(norm):
    match = re.search(r"\b(\d{1,3}) (derniers? )?jours\b", norm)
    if match:
        return max(1, min(int(match.group(1)), 90))
    if re.search(r"\b(ce mois|du mois|mois dernier|30 jours|mensuel\w*)\b", norm):
        return 30
    if re.search(r"\b(cette semaine|la semaine|semaine derniere|hebdo\w*)\b", norm):
        return 7
    if re.search(r"\b(aujourd'hui|24 ?h|ce jour|depuis ce matin)\b", norm):
        return 1
    return None


def category_of(norm):
    for word, category in CATEGORY_WORDS.items():
        if re.search(rf"\b{word}\b", norm) and not (word == 'urgences' and re.search(r"urgences? vitales?", norm)):
            return category
    return None


def _distinctive(name):
    return {w for w in words(name) if w not in GENERIC_NAME_WORDS and len(w) >= 3}


def facility_of(norm, facilities):
    """Établissement nommé dans la question : (établissement | None, candidats ambigus)."""
    question_words = set(re.findall(r"[a-z0-9]+", norm))
    region = region_of(norm)
    # Mots de lieux (« saint », « louis »…) : désignent une ville, pas un établissement.
    city_words = {w for name in [*REGION_ALIASES, *REGION_LABELS.values()] for w in re.findall(r"[a-z]+", normalize(name))}
    scored = []
    for facility in facilities:
        tokens = _distinctive(facility.name) - city_words
        score = 0.0
        for token in tokens:
            if token in question_words:
                score += 1
            elif len(token) >= 5 and any(SequenceMatcher(None, token, w).ratio() >= 0.84 for w in question_words if len(w) >= 4):
                score += 0.8  # faute de frappe : « Dalal Jam », « Fan »
        if score:
            scored.append((score, facility))
    if not scored:
        # « l'hôpital de Thiès », « le CRTS de Kaolack » : type + ville.
        wanted = next((t for t, pattern in TYPE_HINTS.items() if re.search(pattern, norm)), None)
        if wanted and region:
            matches = [f for f in facilities if f.facility_type == wanted and f.region == region]
            city = next((a for a in REGION_ALIASES if re.search(rf"(?<![a-z]){re.escape(a)}(?![a-z])", norm)), None)
            in_city = [f for f in matches if city and normalize(f.city) == city] or matches
            if len(in_city) == 1:
                return in_city[0], []
            regional = [f for f in in_city if 'regional' in normalize(f.name)]
            if len(regional) == 1:
                return regional[0], []
            return None, in_city[:4]
        return None, []
    scored.sort(key=lambda item: item[0], reverse=True)
    best = scored[0][0]
    top = [f for s, f in scored if s == best]
    if len(top) == 1:
        return top[0], []
    return None, top[:4]


def understand(question, facilities=()):
    norm = normalize(question)
    flat = ' '.join(words(question))  # alias et wolof appliqués
    text = f"{norm} {flat}"

    for kind, pattern in (('greeting', GREETING), ('thanks', THANKS), ('help', HELP)):
        if pattern.search(norm) or pattern.search(flat):
            return Understanding(question, norm, kind)
    if INJECTION.search(text):
        return Understanding(question, norm, 'refuse_security')
    if REFUSE_PERSONAL.search(text):
        return Understanding(question, norm, 'refuse_personal')
    if REFUSE_MEDICAL.search(text):
        return Understanding(question, norm, 'refuse_medical')
    if REFUSE_ACTION.search(norm):
        topics = [t for t, p in TOPIC_PATTERNS.items() if re.search(p, text)]
        return Understanding(question, norm, 'refuse_action', topics=topics)

    topics = [t for t, p in TOPIC_PATTERNS.items() if re.search(p, text)]
    entities = {
        'group': blood_group(norm),
        'region': region_of(norm),
        'category': category_of(text),
        'days': days_of(norm),
        'component': 'plasma' if 'plasma' in text else 'platelets' if 'plaquettes' in text else 'red_cells',
    }
    facility, candidates = facility_of(norm, facilities) if facilities else (None, [])
    if facility is not None:
        entities['facility'] = facility
        entities['region'] = entities['region'] or facility.region
    if re.search(BLOOD_WORD, text) and not {'blood_stock', 'blood_requests', 'forecast', 'donors'} & set(topics):
        topics.append('blood_requests' if DATA_CUES.search(text) else 'blood_stock')
    if entities['group'] and not {'blood_stock', 'blood_requests', 'forecast', 'donors'} & set(topics):
        topics.append('blood_stock')
    if entities['category'] and 'beds' not in topics:
        topics.append('beds')
    if facility is not None and not topics:
        topics.append('facility')
    # « Urgences » seules : le service, pas l'urgence vitale d'une demande de sang.
    if 'mission_stats' in topics and 'fleet' not in topics:
        topics.append('fleet')

    knowledge = bool(KNOWLEDGE_CUES.search(norm) or KNOWLEDGE_CUES.search(flat))
    data = bool(DATA_CUES.search(text)) or 'situation' in topics or facility is not None
    if 'situation' in topics and not re.search(r"\b(regles?|procedure|comment)\b", norm):
        knowledge = False  # « qu'est-ce qui est urgent », « fais le point » : l'état, pas une règle
    if COUNT_QUESTION.search(norm) and topics and not _asks_both(norm) and not re.search(
        r"\b(sont|est) (alertes?|prevenus?)\b|\bpar (vague|demande)\b", norm
    ):
        knowledge = False
    if knowledge and data and topics and _asks_both(norm):
        kind = 'mixed'
    elif knowledge:
        kind = 'knowledge'
    elif topics or data:
        kind = 'data'
    else:
        kind = 'unknown'
    if kind == 'data' and not topics:
        topics = ['situation']
    return Understanding(question, norm, kind, topics=topics, entities=entities, candidates=candidates)


def _asks_both(norm):
    """Deux questions en une : « … et combien… », ou une règle suivie d'un état chiffré."""
    return bool(re.search(r"\bet (combien|quel|quels|ou|est-ce)\b|\?.+\?|\bactuellement\b|\ben ce moment\b|\bmaintenant\b", norm))
