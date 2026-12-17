"""
Mémoire de l'assistant du donneur : lire, ajouter et effacer des souvenirs.

L'IA propose (« a_retenir ») ce qu'il faut garder d'une réponse ; ce module
filtre et range :

- une phrase courte (MAX_NOTE_CHARS), sans doublon, MAX_NOTES au plus (les
  plus anciennes partent d'abord) ;
- rien qui parle de santé (HEALTH) : même si l'IA se trompe, une maladie, un
  médicament ou une grossesse ne sont jamais gardés ;
- rien si le donneur a coupé la mémoire.

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

import re
import uuid

from django.utils import timezone

from .models import DonorMemory
from .voice import normalize

MAX_NOTES = 10
MAX_NOTE_CHARS = 120

# Mots (sans accents, en minuscules) qui font écarter un souvenir : français et wolof.
HEALTH = re.compile(
    r'\b(malad|medic|traitement|enceinte|grossesse|allait|vih|sida|hepatit|diabet|tension|hypertens|anemi|'
    r'palu|fievre|operation|opere|chirurg|tatou|piercing|regles|infect|cancer|asthme|epilep|cardiaq|coeur|'
    r'sante|douleur|vaccin|feebar|garab|wopp)'
)


def memory_of(user):
    """Mémoire du donneur (non enregistrée tant qu'elle est vide et active)."""
    return DonorMemory.objects.filter(user=user).first() or DonorMemory(user=user)


def remembered(user):
    """Textes retenus, à joindre à la question ; rien si la mémoire est coupée."""
    memory = memory_of(user)
    return [note['texte'] for note in memory.notes] if memory.enabled else []


def acceptable(text):
    """Phrase gardable : texte court, sans santé."""
    return isinstance(text, str) and 3 <= len(text.strip()) <= MAX_NOTE_CHARS and not HEALTH.search(normalize(text))


def remember(user, candidates):
    """Ajoute les souvenirs proposés par l'IA ; retourne ceux qui ont été gardés."""
    memory = memory_of(user)
    if not memory.enabled:
        return []
    known = {normalize(note['texte']) for note in memory.notes}
    kept = []
    for text in candidates if isinstance(candidates, list) else []:
        if not acceptable(text) or normalize(text) in known:
            continue
        text = text.strip()
        known.add(normalize(text))
        memory.notes.append({'id': uuid.uuid4().hex[:8], 'texte': text, 'date': timezone.localdate().isoformat()})
        kept.append(text)
    if kept:
        memory.notes = memory.notes[-MAX_NOTES:]
        memory.save()
    return kept


def forget(user, note_id=None):
    """Efface un souvenir (``note_id``), ou tous. Retourne False si ``note_id`` est inconnu."""
    memory = memory_of(user)
    if note_id is None:
        memory.notes = []
    else:
        notes = [note for note in memory.notes if note['id'] != note_id]
        if len(notes) == len(memory.notes):
            return False
        memory.notes = notes
    if memory.pk is not None or memory.notes:
        memory.save()
    return True


def set_enabled(user, enabled):
    """Active ou coupe la mémoire ; la couper efface tout ce qui était retenu."""
    memory = memory_of(user)
    memory.enabled = enabled
    if not enabled:
        memory.notes = []
    memory.save()
    return memory
