"""
Activité de démonstration sur 90 jours, datée par rapport à aujourd'hui.

Demandes de sang, réponses et dons, commandes de poches (sang/demo_activity.py)
et réservations de lits (lits/demo_activity.py). Données identiques à chaque
exécution (graine fixe), écrites en masse : ni SMS, ni push, ni temps réel.

Relancer remplace les lignes du peuplement par des lignes aux dates du jour et
conserve celles qu'une vraie personne a créées ou modifiées
(règle de reconnaissance : users/demo_dossiers.py).
"""

from django.db import transaction

from lits.demo_activity import seed_bed_activity
from sang.demo_activity import seed_blood_activity


@transaction.atomic
def seed_activity(log=print):
    seed_blood_activity(log)
    seed_bed_activity(log)
