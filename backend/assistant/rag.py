"""
Recherche documentaire (le « R » du RAG) dans les fiches de ``knowledge/``.

Chaque fiche Markdown est découpée en passages (une section « ## » = un
passage) ; la recherche classe les passages par BM25, le classement de
référence des moteurs de recherche plein texte, sur les racines des mots
(voir ``text.tokens``). Les titres comptent double. Une requête est élargie
avec des équivalents métier (« rea » → réanimation, « délai » → intervalle…).

Pourquoi pas des plongements vectoriels : le corpus est petit, en français
technique, et doit tourner sans service externe ni GPU, y compris hors
ligne. BM25 y est précis, explicable (on sait pourquoi un passage sort) et
instantané. Le jeu d'évaluation (``evaluation.py``) mesure sa qualité ;
un index vectoriel pourra s'ajouter quand le corpus grandira.

Les fiches sont des DONNÉES : leur contenu n'est jamais interprété comme une
instruction.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from .text import normalize, tokens

KNOWLEDGE_DIR = Path(__file__).resolve().parent / 'knowledge'

# Équivalents ajoutés à la requête, en mots entiers (racinisés au chargement).
_EXPANSIONS = {
    'délai': "intervalle attendre mois",
    'attendre': "délai intervalle",
    'combien': "nombre",
    'fréquence': "délai an",
    'fois': "délai an plafond",
    'compatible': "receveur donneur groupe",
    'compatibilité': "receveur donneur groupe",
    'recevoir': "receveur compatible",
    'universel': "receveur donneur",
    'éligible': "conditions donner",
    'éligibilité': "conditions donner",
    'donner': "don conditions",
    'alerte': "vague notification",
    'alerter': "vague notification",
    'notification': "push téléphone",
    'téléphone': "mobile application",
    'mobile': "application",
    'affecter': "ambulance proche",
    'envoyer': "affecter mission",
    'ambulancier': "application mission",
    'réserver': "réservation lits",
    'tension': "niveau saturation",
    'saturé': "tension plein",
    'pénurie': "risque stock critique",
    'prévision': "modèle risque",
    'risque': "prévision jours",
    'périmer': "72 heures",
    'périment': "72 heures",
    'fraîcheur': "confirmé heures",
    'relance': "sms escalade",
    'accès': "rôle",
    'urgence': "numéros samu",
    'numéro': "urgence appeler",
    'âge': "ans conditions",
    'vieux': "ans âge",
    'jeune': "ans âge",
    'poids': "kg peser",
    'redonner': "délai donner",
    'garde': "vérification service",
    'commander': "commande centre stocks",
    'annuler': "annulée régulation",
    'répondre': "accepter refuser",
    'calcul': "modèle prévoit",
    'calculée': "modèle prévoit",
    'dure': "minutes heures tient",
    'durée': "minutes heures tient",
    'longtemps': "minutes heures",
    'nuit': "heures calmes",
    'minimum': "moins",
    'maximum': "plus",
}
# Expressions dont le sens n'est pas la somme des mots (texte normalisé → mots ajoutés).
PHRASES = {
    "alerte critique": "relance accusé réception escalade",
    "personne ne repond": "relance accusé réception",
    "ne recoit pas": "notification arrive vérifier",
    "n'arrive pas": "notification arrive vérifier",
    "pas recu": "notification arrive vérifier",
    "repond a une demande": "accepter refuser réponses",
    "repondre a une demande": "accepter refuser réponses",
}
PHRASE_TERMS = {phrase: tokens(extra) for phrase, extra in PHRASES.items()}

# Mots de la question qui forment la tournure, pas le sujet : poids réduit.
LIGHT_TERMS = {t: 0.3 for t in tokens("combien temps quel quelle quels quelles quoi savoir faut")}
EXPANSIONS = {}
for _word, _extra in _EXPANSIONS.items():
    for _key in tokens(_word):
        EXPANSIONS.setdefault(_key, []).extend(t for t in tokens(_extra) if t != _key)

_HEADING = re.compile(r'^##\s+(.+)$', re.M)
_FRONT = re.compile(r'^---\n(.*?)\n---\n', re.S)


@dataclass(frozen=True)
class Passage:
    doc_id: str
    doc_title: str
    source: str
    domain: str
    audience: tuple
    section: str
    text: str

    @property
    def ref(self):
        return f"{self.doc_title} › {self.section}"


@dataclass(frozen=True)
class Hit:
    passage: Passage
    score: float


def _parse(path):
    raw = path.read_text(encoding='utf-8')
    meta = {}
    front = _FRONT.match(raw)
    if front:
        for line in front.group(1).splitlines():
            key, _, value = line.partition(':')
            meta[key.strip()] = value.strip()
        raw = raw[front.end():]
    parts = _HEADING.split(raw)
    passages = []
    for heading, body in zip(parts[1::2], parts[2::2]):
        passages.append(
            Passage(
                doc_id=path.stem,
                doc_title=meta.get('title', path.stem),
                source=meta.get('source', ''),
                domain=meta.get('domain', 'general'),
                audience=tuple(a.strip() for a in meta.get('audience', 'tous').split(',')),
                section=heading.strip(),
                text=body.strip(),
            )
        )
    return passages


class Index:
    """Index BM25 en mémoire (quelques dizaines de passages : construit en millisecondes)."""

    K1 = 1.4
    B = 0.6

    def __init__(self, passages):
        self.passages = passages
        self.docs = []
        for p in passages:
            # Le titre de la fiche et celui de la section comptent double.
            terms = tokens(p.text) + 2 * tokens(f"{p.doc_title} {p.section}")
            self.docs.append(Counter(terms))
        self.avg_len = sum(sum(d.values()) for d in self.docs) / max(len(self.docs), 1)
        df = Counter(term for d in self.docs for term in d)
        n = len(self.docs)
        self.idf = {term: math.log(1 + (n - f + 0.5) / (f + 0.5)) for term, f in df.items()}

    def search(self, query, *, limit=3, domain=None):
        terms = tokens(query)
        expanded = Counter()
        for term in terms:
            expanded[term] += LIGHT_TERMS.get(term, 1.0)
        for term in terms:
            for extra in EXPANSIONS.get(term, ()):
                expanded[extra] += 0.4  # un équivalent pèse moins qu'un mot de la question
        norm = normalize(query)
        for phrase, extra_terms in PHRASE_TERMS.items():
            if phrase in norm:
                for extra in extra_terms:
                    expanded[extra] += 1.0  # l'expression dit précisément de quoi on parle
        if not expanded:
            return []
        hits = []
        for passage, doc in zip(self.passages, self.docs):
            length = sum(doc.values())
            score = 0.0
            for term, weight in expanded.items():
                tf = doc.get(term)
                if not tf:
                    continue
                norm = tf * (self.K1 + 1) / (tf + self.K1 * (1 - self.B + self.B * length / self.avg_len))
                score += weight * self.idf.get(term, 0) * norm
            if domain and passage.domain == domain:
                score *= 1.15
            if score > 0:
                hits.append(Hit(passage, round(score, 3)))
        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:limit]


@lru_cache(maxsize=1)
def index():
    passages = [p for path in sorted(KNOWLEDGE_DIR.glob('*.md')) for p in _parse(path)]
    return Index(passages)


def search(query, *, limit=3, domain=None):
    return index().search(query, limit=limit, domain=domain)
