"""
Script d'initialisation des données de démonstration pour Jappo Dundu.
Crée les rôles, les établissements de santé au Sénégal, les lits, les
demandes de sang et les comptes d'accès avec différents rôles (sang et lits ;
le module Ambulances est une perspective du projet).

Périmètre de la phase pilote : région de Dakar, avec 5 hôpitaux et le CNTS.
L'application reste nationale : l'extension à d'autres régions se
fait en ajoutant des établissements, sans modifier le code.

Tous les comptes reçoivent le mot de passe public « Password123! » (réinitialisé
à chaque exécution) et ``admin`` est superutilisateur : le script refuse donc de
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

from datetime import date, timedelta
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction
from django.utils import timezone

from lits.models import BedCapacity
from sang.models import BloodRequest, Donor
from security.roles import GROUP_ROLES, Role
from users.models import HealthFacility, UserProfile
from users.services import set_role

User = get_user_model()

@transaction.atomic
def seed():
    print("1. Configuration des groupes de rôles...")
    for role in GROUP_ROLES:
        Group.objects.get_or_create(name=role.value)

    print("2. Création des structures sanitaires de référence...")
    facilities = {
        'principal': HealthFacility.objects.update_or_create(
            name="Hôpital Principal de Dakar",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "1 Avenue Nelson Mandela, Dakar Plateau",
                'phone_number': "+221338395050",
                'latitude': 14.6644,
                'longitude': -17.4336,
                'is_active': True,
            }
        )[0],
        'cnts': HealthFacility.objects.update_or_create(
            name="Centre National de Transfusion Sanguine (CNTS)",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.BLOOD_BANK,
                'city': "Dakar",
                'address': "Avenue Cheikh Anta Diop, Fann",
                'phone_number': "+221338234417",
                'latitude': 14.6853,
                'longitude': -17.4589,
                'is_active': True,
            }
        )[0],
        'fann': HealthFacility.objects.update_or_create(
            name="Centre Hospitalier Universitaire de Fann",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "Avenue Cheikh Anta Diop, Fann",
                'phone_number': "+221338691818",
                'latitude': 14.6917,
                'longitude': -17.4694,
                'is_active': True,
            }
        )[0],
        'dalal_jamm': HealthFacility.objects.update_or_create(
            name="Hôpital Dalal Jamm",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Guédiawaye",
                'address': "Golf Sud, Guédiawaye",
                'phone_number': "+221338792020",
                'latitude': 14.7812,
                'longitude': -17.4201,
                'is_active': True,
            }
        )[0],
        'idrissa_pouye': HealthFacility.objects.update_or_create(
            name="Hôpital Général Idrissa Pouye",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "530, Rue 134, Grand Yoff, Dakar",
                'phone_number': "+221338694050",
                'latitude': 14.7365,
                'longitude': -17.4580,
                'is_active': True,
            }
        )[0],
        'pikine': HealthFacility.objects.update_or_create(
            name="Centre Hospitalier National de Pikine",
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Pikine",
                'address': "Ex-camp militaire de Thiaroye, Pikine",
                'phone_number': "+221338342566",
                'latitude': 14.7530,
                'longitude': -17.3940,
                'is_active': True,
            }
        )[0],
    }

    print("3. Configuration des capacités en lits d'hospitalisation...")
    bed_configs = [
        (facilities['principal'], BedCapacity.Category.EMERGENCY, 35, 29),
        (facilities['principal'], BedCapacity.Category.INTENSIVE_CARE, 20, 18),
        (facilities['principal'], BedCapacity.Category.SURGERY, 50, 42),
        (facilities['principal'], BedCapacity.Category.INTERNAL_MEDICINE, 80, 68),
        (facilities['principal'], BedCapacity.Category.MATERNITY, 30, 22),
        (facilities['principal'], BedCapacity.Category.PEDIATRICS, 25, 19),
        (facilities['fann'], BedCapacity.Category.EMERGENCY, 30, 26),
        (facilities['fann'], BedCapacity.Category.INTENSIVE_CARE, 16, 15),
        (facilities['fann'], BedCapacity.Category.INTERNAL_MEDICINE, 70, 58),
        (facilities['dalal_jamm'], BedCapacity.Category.EMERGENCY, 25, 17),
        (facilities['dalal_jamm'], BedCapacity.Category.INTENSIVE_CARE, 12, 8),
        (facilities['idrissa_pouye'], BedCapacity.Category.EMERGENCY, 24, 19),
        (facilities['idrissa_pouye'], BedCapacity.Category.SURGERY, 30, 23),
        (facilities['pikine'], BedCapacity.Category.EMERGENCY, 20, 15),
        (facilities['pikine'], BedCapacity.Category.MATERNITY, 24, 17),
    ]
    for fac, cat, tot, occ in bed_configs:
        BedCapacity.objects.update_or_create(
            facility=fac,
            category=cat,
            defaults={'total_beds': tot, 'occupied_beds': occ}
        )

    print("4. Création des comptes utilisateurs de démonstration...")
    users_data = [
        {
            'username': 'admin',
            'password': 'Password123!',
            'role': Role.ADMIN,
            'is_superuser': True,
            'is_staff': True,
            'first_name': "Super",
            'last_name': "Administrateur",
            'email': "admin@jappodundu.sn",
            'facility': None,
            'phone': "+221770000001",
            'region': "dakar",
        },
        {
            'username': 'dr.diop',
            'password': 'Password123!',
            'role': Role.BED_MANAGER,
            'is_superuser': False,
            'is_staff': False,
            'first_name': "Dr. Cheikh",
            'last_name': "Diop",
            'email': "dr.diop@hopital-principal.sn",
            'facility': facilities['principal'],
            'phone': "+221771112233",
            'region': "dakar",
        },
        {
            'username': 'cnts.dakar',
            'password': 'Password123!',
            'role': Role.BLOOD_MANAGER,
            'is_superuser': False,
            'is_staff': False,
            'first_name': "Responsable",
            'last_name': "CNTS",
            'email': "contact@cnts.sn",
            'facility': facilities['cnts'],
            'phone': "+221773334455",
            'region': "dakar",
        },
        {
            'username': 'awa.ndiaye',
            'password': 'Password123!',
            'role': Role.DONOR,
            'is_superuser': False,
            'is_staff': False,
            'first_name': "Awa",
            'last_name': "Ndiaye",
            'email': "awa.ndiaye@example.sn",
            'facility': None,
            'phone': "+221778889900",
            'region': "dakar",
            'blood_group': "O+",
            'date_of_birth': date(1998, 5, 14),
            'sex': 'F',
        },
    ]

    for udata in users_data:
        username = udata['username']
        user, created = User.objects.get_or_create(
            username=username,
            defaults={
                'email': udata['email'],
                'first_name': udata['first_name'],
                'last_name': udata['last_name'],
                'is_staff': udata['is_staff'],
                'is_superuser': udata['is_superuser'],
            }
        )
        user.set_password(udata['password'])
        user.is_staff = udata['is_staff']
        user.is_superuser = udata['is_superuser']
        user.save()

        # Profil utilisateur
        UserProfile.objects.update_or_create(
            user=user,
            defaults={
                'phone_number': udata['phone'],
                'region': udata['region'],
                'facility': udata['facility'],
            }
        )

        set_role(user, udata['role'])

        # Profil donneur si rôle DONOR
        if udata['role'] == Role.DONOR:
            Donor.objects.update_or_create(
                user=user,
                defaults={
                    'blood_group': udata['blood_group'],
                    'date_of_birth': udata['date_of_birth'],
                    'sex': udata['sex'],
                    'weight_kg': 62,
                    'latitude': 14.6720,
                    'longitude': -17.4410,
                    'is_available': True,
                    'last_donation_date': date.today() - timedelta(days=120),
                }
            )

    print("5. Création de demandes de sang urgentes de test...")
    BloodRequest.objects.get_or_create(
        facility=facilities['principal'],
        blood_group='O-',
        status=BloodRequest.Status.OPEN,
        defaults={
            'units_needed': 4,
            'urgency': BloodRequest.Urgency.CRITICAL,
            'notes': "Choc hémorragique aux urgences vitales",
            'created_by': User.objects.get(username='dr.diop'),
        }
    )
    BloodRequest.objects.get_or_create(
        facility=facilities['fann'],
        blood_group='A+',
        status=BloodRequest.Status.OPEN,
        defaults={
            'units_needed': 3,
            'urgency': BloodRequest.Urgency.URGENT,
            'notes': "Intervention chirurgicale programmée",
            'created_by': User.objects.get(username='admin'),
        }
    )

    print("\nInitialisation terminée avec succès !")

if __name__ == '__main__':
    from django.conf import settings

    if not settings.DEBUG and '--allow-production' not in sys.argv[1:]:
        sys.exit(
            "Refusé : DEBUG=False. Ce script crée un superutilisateur « admin » au mot de passe "
            "public et réinitialise les mots de passe des comptes de démonstration.\n"
            "Instance de démonstration uniquement : relancez avec --allow-production."
        )
    seed()
