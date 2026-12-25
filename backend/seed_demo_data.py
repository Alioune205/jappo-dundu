"""
Script d'initialisation des données de démonstration pour Jappo Dundu.
Crée les rôles, les établissements de santé au Sénégal, les lits, les
demandes de sang et les comptes d'accès avec différents rôles (sang et lits ;
le module Ambulances est une perspective du projet).

Périmètre de la phase pilote : région de Dakar, avec 5 hôpitaux et le CNTS.
L'application reste nationale : l'extension à d'autres régions se
fait en ajoutant des établissements, sans modifier le code.

Le contenu vit dans users/demo.py ; ``python manage.py setup_demo`` installe
la démonstration complète (donneurs, historique et modèle ML, stock réel,
activité, collectes) et appelle ce même code.

Tous les comptes reçoivent le mot de passe public « Password123! » (réinitialisé
à chaque exécution), administrateur général compris : le script refuse donc de
tourner hors développement (DEBUG=False), sauf instance de démonstration
assumée :  python seed_demo_data.py --allow-production
"""
import os
import sys
import django

# Configuration de Django
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from users.demo import seed_reference_data


def seed():
    """Données de référence seulement (rôles, établissements, lits, comptes, demandes).

    Démonstration complète (donneurs, historique et modèle ML, stock réel,
    collectes) : python manage.py setup_demo
    """
    seed_reference_data()
    print("\nInitialisation terminée avec succès !")
    print("Démonstration complète (donneurs, prévisions, stock, collectes) : python manage.py setup_demo")


if __name__ == '__main__':
    from django.conf import settings

    if not settings.DEBUG and '--allow-production' not in sys.argv[1:]:
        sys.exit(
            "Refusé : DEBUG=False. Ce script crée l'administrateur général « admin » au mot de passe "
            "public et réinitialise les mots de passe des comptes de démonstration.\n"
            "Instance de démonstration uniquement : relancez avec --allow-production."
        )
    seed()
