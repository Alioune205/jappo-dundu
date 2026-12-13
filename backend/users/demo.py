"""
Données de démonstration de Jappo Dundu (phase pilote : région de Dakar).

- ``seed_reference_data`` : rôles, établissements, lits, comptes et demandes ;
- ``seed_operational_stock`` : stock réel (globules rouges) de chaque banque
  de sang, aligné sur le dernier relevé de l'historique ML ;
- ``seed_blood_drives`` : collectes à venir publiées par le CNTS.

Tout est idempotent. Point d'entrée complet : ``python manage.py setup_demo``
(``python seed_demo_data.py`` ne crée que les données de référence).

Tous les comptes reçoivent le mot de passe public « Password123! » et
``admin`` est superutilisateur : jamais en production (voir setup_demo).
"""

from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from lits.models import BedCapacity
from sang.models import BloodDrive, BloodRequest, Donor
from security.roles import GROUP_ROLES, Role
from users.models import HealthFacility, UserProfile
from users.services import set_role

User = get_user_model()

# Comptes affichés en fin d'installation (mot de passe commun : Password123!).
DEMO_ACCOUNTS = (
    ('admin', "Administrateur général (supervision nationale, lecture seule)"),
    ('cnts.dakar', "Administrateur du sang du CNTS (stock et prévisions de la région)"),
    ('banque.principal', "Administrateur du sang de l'Hôpital Principal (demandes et commandes)"),
    ('dr.diop', "Administrateur des lits de l'Hôpital Principal"),
    ('awa.ndiaye', "Donneuse (application mobile)"),
)


@transaction.atomic
def seed_reference_data(log=print):
    """Rôles, établissements du pilote de Dakar, lits, comptes et demandes (idempotent)."""
    log("1. Configuration des groupes de rôles...")
    for role in GROUP_ROLES:
        Group.objects.get_or_create(name=role.value)

    log("2. Création des structures sanitaires de référence...")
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

    log("3. Configuration des capacités en lits d'hospitalisation...")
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

    log("4. Création des comptes utilisateurs de démonstration...")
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
            # Banque de sang d'un hôpital : commande des poches au CNTS (circuit
            # complet de la démonstration : demande, commande, expédition, réception).
            'username': 'banque.principal',
            'password': 'Password123!',
            'role': Role.BLOOD_MANAGER,
            'is_superuser': False,
            'is_staff': False,
            'first_name': "Responsable",
            'last_name': "Banque de sang",
            'email': "banque.sang@hopital-principal.sn",
            'facility': facilities['principal'],
            'phone': "+221775556677",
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

    log("5. Création de demandes de sang urgentes de test...")
    BloodRequest.objects.get_or_create(
        facility=facilities['principal'],
        blood_group='O-',
        status=BloodRequest.Status.OPEN,
        defaults={
            'units_needed': 4,
            'urgency': BloodRequest.Urgency.CRITICAL,
            'notes': "Choc hémorragique aux urgences vitales",
            'created_by': User.objects.get(username='banque.principal'),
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

    log("   Données de référence prêtes.")
    return facilities


@transaction.atomic
def seed_operational_stock(log=print):
    """Stock réel de globules rouges de chaque banque de sang du pilote.

    Valeur de départ : le dernier relevé de l'historique ML du même
    établissement (même nom). Tableaux de bord, page Banque de sang et
    commandes partent ainsi des mêmes chiffres ; chaque mouvement de stock
    met ensuite l'historique à jour (ml/services/inventory.py).
    """
    from ml.models import BloodStockRecord
    from sang.stocks import STOCK_FACILITY_TYPES, set_stock

    since = timezone.localdate() - timedelta(days=30)
    lines = 0
    for facility in HealthFacility.objects.filter(is_active=True, facility_type__in=STOCK_FACILITY_TYPES):
        records = BloodStockRecord.objects.filter(center_name=facility.name, date__gte=since)
        latest = records.aggregate(day=Max('date'))['day']
        if latest is None:
            continue
        for record in records.filter(date=latest):
            set_stock(
                facility,
                blood_group=record.blood_group,
                component='red_cells',
                units_available=record.units_available,
                # Quelques poches proches de la péremption : à écouler en priorité.
                units_expiring_soon=record.units_available // 12,
            )
            lines += 1
    log(f"   {lines} ligne(s) de stock réel alignée(s) sur l'historique.")
    return lines


DRIVES = (
    # (titre, lieu, latitude, longitude, dans N jours, heure de début, durée en heures, objectif)
    ("Journée du don de sang à l'UCAD", "Université Cheikh Anta Diop, campus social", 14.6918, -17.4630, 3, 9, 7, 150),
    ("Collecte mobile de la Place de l'Obélisque", "Place de la Nation (Obélisque), Dakar", 14.6795, -17.4501, 7, 8, 6, 80),
    ("Collecte au Grand Théâtre", "Grand Théâtre national, corniche Ouest", 14.6873, -17.4608, 12, 10, 6, 60),
)


@transaction.atomic
def seed_blood_drives(log=print):
    """Collectes à venir publiées par le CNTS (dates recalées à chaque exécution)."""
    cnts = HealthFacility.objects.filter(facility_type=HealthFacility.FacilityType.BLOOD_BANK, region='dakar').first()
    if cnts is None:
        log("   Aucun centre de transfusion : collectes ignorées.")
        return 0
    organizer = User.objects.filter(username='cnts.dakar').first()
    today = timezone.localtime()
    for title, location, latitude, longitude, in_days, hour, duration, target in DRIVES:
        starts_at = (today + timedelta(days=in_days)).replace(hour=hour, minute=0, second=0, microsecond=0)
        BloodDrive.objects.update_or_create(
            organizer=cnts,
            title=title,
            defaults={
                'location': location,
                'city': "Dakar",
                'region': cnts.region,
                'latitude': latitude,
                'longitude': longitude,
                'starts_at': starts_at,
                'ends_at': starts_at + timedelta(hours=duration),
                'target_units': target,
                'created_by': organizer,
            },
        )
    log(f"   {len(DRIVES)} collecte(s) à venir.")
    return len(DRIVES)
