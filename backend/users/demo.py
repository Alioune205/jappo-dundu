"""
Données de démonstration de Jappo Dundu (phase pilote : région de Dakar).

- ``seed_reference_data`` : rôles, établissements, lits, comptes et demandes ;
- ``seed_operational_stock`` : stock réel (globules rouges) de chaque banque
  de sang, aligné sur le dernier relevé de l'historique ML ;
- ``seed_blood_drives`` : collectes passées et à venir publiées par le CNTS.

L'activité des 90 derniers jours (demandes, dons, commandes, réservations de
lits) est dans users/demo_activity.py.

Tout est idempotent. Point d'entrée complet : ``python manage.py setup_demo``
(``python seed_demo_data.py`` ne crée que les données de référence).

Tous les comptes reçoivent le mot de passe public « Password123! », y compris
``admin`` (administrateur général) : jamais en production (voir setup_demo).
"""

from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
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

DEMO_PASSWORD = 'Password123!'

# Établissements du pilote : noms exacts, partagés avec l'historique ML.
FACILITY_NAMES = {
    'principal': "Hôpital Principal de Dakar",
    'cnts': "Centre National de Transfusion Sanguine (CNTS)",
    'fann': "Centre Hospitalier Universitaire de Fann",
    'dalal_jamm': "Hôpital Dalal Jamm",
    'idrissa_pouye': "Hôpital Général Idrissa Pouye",
    'pikine': "Centre Hospitalier National de Pikine",
}

# Hôpitaux dont les deux administrateurs suivent la convention lits.<nom> et
# banque.<nom> : (clé, suffixe de l'identifiant, nom court).
HOSPITAL_ACCOUNTS = (
    ('fann', 'fann', "Fann"),
    ('dalal_jamm', 'dalaljamm', "Dalal Jamm"),
    ('idrissa_pouye', 'idrissapouye', "Idrissa Pouye"),
    ('pikine', 'pikine', "Pikine"),
)

# Comptes affichés en fin d'installation (mot de passe commun : Password123!).
DEMO_ACCOUNTS = (
    ('admin', "Administrateur général (consultation, comptes et établissements)"),
    ('cnts.dakar', "Administrateur du sang du CNTS (stock et prévisions de la région)"),
    ('banque.principal', "Administrateur du sang de l'Hôpital Principal (demandes et commandes)"),
    ('dr.diop', "Administrateur des lits de l'Hôpital Principal"),
    *(
        account
        for _, suffix, label in HOSPITAL_ACCOUNTS
        for account in (
            (f'banque.{suffix}', f"Administrateur du sang ({label})"),
            (f'lits.{suffix}', f"Administrateur des lits ({label})"),
        )
    ),
    ('awa.ndiaye', "Donneuse (application mobile)"),
)

# Demandes ouvertes présentes dès les données de référence.
REFERENCE_REQUESTS = (
    {
        'facility': 'principal',
        'author': 'banque.principal',
        'blood_group': 'O-',
        'units_needed': 4,
        'urgency': BloodRequest.Urgency.CRITICAL,
        'notes': "Choc hémorragique aux urgences vitales",
    },
    {
        'facility': 'fann',
        'author': 'banque.fann',
        'blood_group': 'A+',
        'units_needed': 3,
        'urgency': BloodRequest.Urgency.URGENT,
        'notes': "Intervention chirurgicale programmée",
    },
)


def _hospital_managers(facilities):
    """Un administrateur du sang et un administrateur des lits par hôpital."""
    accounts = []
    for key, suffix, label in HOSPITAL_ACCOUNTS:
        for prefix, role, title in (
            ('banque', Role.BLOOD_MANAGER, "Banque de sang"),
            ('lits', Role.BED_MANAGER, "Lits"),
        ):
            username = f'{prefix}.{suffix}'
            accounts.append({
                'username': username,
                    'role': role,
                'is_superuser': False,
                'is_staff': False,
                'first_name': "Responsable",
                'last_name': f"{title} {label}",
                'email': f"{username}@example.sn",
                'facility': facilities[key],
                'phone': f"+2217700001{len(accounts):02d}",
                'region': "dakar",
            })
    return accounts


def _seed_beds(facilities, bed_configs):
    """Capacités des services ; celles qu'une personne a mises à jour sont conservées."""
    for key, category, total, occupied in bed_configs:
        capacity, created = BedCapacity.objects.get_or_create(
            facility=facilities[key],
            category=category,
            defaults={'total_beds': total, 'occupied_beds': occupied},
        )
        if created or capacity.updated_by_id is not None:
            continue
        capacity.total_beds = total
        capacity.occupied_beds = min(occupied, total - capacity.reserved_beds)
        capacity.expected_discharges = min(capacity.expected_discharges, capacity.occupied_beds)
        capacity.save(update_fields=['total_beds', 'occupied_beds', 'expected_discharges', 'updated_at'])


@transaction.atomic
def seed_reference_data(log=print):
    """Rôles, établissements du pilote de Dakar, lits, comptes et demandes (idempotent)."""
    log("1. Configuration des groupes de rôles...")
    for role in GROUP_ROLES:
        Group.objects.get_or_create(name=role.value)

    log("2. Création des structures sanitaires de référence...")
    facilities = {
        'principal': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['principal'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "1 Avenue Nelson Mandela, Dakar Plateau",
                'phone_number': "+221338395050",
                'latitude': 14.66128,
                'longitude': -17.43479,
                'is_active': True,
            }
        )[0],
        'cnts': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['cnts'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.BLOOD_BANK,
                'city': "Dakar",
                'address': "Avenue Cheikh Anta Diop, Fann",
                'phone_number': "+221338234417",
                'latitude': 14.69571,
                'longitude': -17.46572,
                'is_active': True,
            }
        )[0],
        'fann': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['fann'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "Avenue Cheikh Anta Diop, Fann",
                'phone_number': "+221338691818",
                'latitude': 14.6932,
                'longitude': -17.46662,
                'is_active': True,
            }
        )[0],
        'dalal_jamm': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['dalal_jamm'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Guédiawaye",
                'address': "Golf Sud, Guédiawaye",
                'phone_number': "+221338792020",
                'latitude': 14.77287,
                'longitude': -17.40979,
                'is_active': True,
            }
        )[0],
        'idrissa_pouye': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['idrissa_pouye'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Dakar",
                'address': "530, Rue 134, Grand Yoff, Dakar",
                'phone_number': "+221338694050",
                'latitude': 14.73182,
                'longitude': -17.44484,
                'is_active': True,
            }
        )[0],
        'pikine': HealthFacility.objects.update_or_create(
            name=FACILITY_NAMES['pikine'],
            region="dakar",
            defaults={
                'facility_type': HealthFacility.FacilityType.HOSPITAL,
                'city': "Pikine",
                'address': "Ex-camp militaire de Thiaroye, Pikine",
                'phone_number': "+221338342566",
                'latitude': 14.75415,
                'longitude': -17.37546,
                'is_active': True,
            }
        )[0],
    }

    log("3. Configuration des capacités en lits d'hospitalisation...")
    _seed_beds(facilities, (
        ('principal', BedCapacity.Category.EMERGENCY, 35, 29),
        ('principal', BedCapacity.Category.INTENSIVE_CARE, 20, 18),
        ('principal', BedCapacity.Category.SURGERY, 50, 42),
        ('principal', BedCapacity.Category.INTERNAL_MEDICINE, 80, 68),
        ('principal', BedCapacity.Category.MATERNITY, 30, 22),
        ('principal', BedCapacity.Category.PEDIATRICS, 25, 19),
        ('fann', BedCapacity.Category.EMERGENCY, 30, 26),
        ('fann', BedCapacity.Category.INTENSIVE_CARE, 16, 15),
        ('fann', BedCapacity.Category.INTERNAL_MEDICINE, 70, 58),
        ('fann', BedCapacity.Category.SURGERY, 40, 33),
        ('dalal_jamm', BedCapacity.Category.EMERGENCY, 25, 17),
        ('dalal_jamm', BedCapacity.Category.INTENSIVE_CARE, 12, 8),
        ('dalal_jamm', BedCapacity.Category.SURGERY, 32, 24),
        ('dalal_jamm', BedCapacity.Category.INTERNAL_MEDICINE, 40, 31),
        ('dalal_jamm', BedCapacity.Category.MATERNITY, 36, 28),
        ('dalal_jamm', BedCapacity.Category.PEDIATRICS, 30, 21),
        ('idrissa_pouye', BedCapacity.Category.EMERGENCY, 24, 19),
        ('idrissa_pouye', BedCapacity.Category.SURGERY, 30, 23),
        ('idrissa_pouye', BedCapacity.Category.INTENSIVE_CARE, 10, 8),
        ('idrissa_pouye', BedCapacity.Category.INTERNAL_MEDICINE, 36, 28),
        ('idrissa_pouye', BedCapacity.Category.MATERNITY, 28, 20),
        ('pikine', BedCapacity.Category.EMERGENCY, 20, 15),
        ('pikine', BedCapacity.Category.MATERNITY, 24, 17),
        ('pikine', BedCapacity.Category.INTENSIVE_CARE, 8, 6),
        ('pikine', BedCapacity.Category.SURGERY, 28, 21),
        ('pikine', BedCapacity.Category.INTERNAL_MEDICINE, 40, 30),
        ('pikine', BedCapacity.Category.PEDIATRICS, 26, 18),
    ))

    log("4. Création des comptes utilisateurs de démonstration...")
    users_data = [
        {
            'username': 'admin',
            'role': Role.ADMIN,
            'is_superuser': False,
            'is_staff': True,
            'first_name': "Administrateur",
            'last_name': "général",
            'email': "admin@jappodundu.sn",
            'facility': None,
            'phone': "+221770000001",
            'region': "dakar",
        },
        {
            'username': 'dr.diop',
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
        *_hospital_managers(facilities),
    ]

    password_hash = make_password(DEMO_PASSWORD)  # un seul hachage : création rapide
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
        user.password = password_hash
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
            Donor.objects.get_or_create(
                user=user,
                defaults={
                    'blood_group': udata['blood_group'],
                    'date_of_birth': udata['date_of_birth'],
                    'sex': udata['sex'],
                    'weight_kg': 62,
                    'latitude': 14.6720,
                    'longitude': -17.4410,
                    'is_available': True,
                    'last_donation_date': timezone.localdate() - timedelta(days=120),
                }
            )

    log("5. Création de demandes de sang urgentes de test...")
    for spec in REFERENCE_REQUESTS:
        BloodRequest.objects.get_or_create(
            facility=facilities[spec['facility']],
            blood_group=spec['blood_group'],
            status=BloodRequest.Status.OPEN,
            notes=spec['notes'],
            defaults={
                'units_needed': spec['units_needed'],
                'urgency': spec['urgency'],
                'created_by': User.objects.get(username=spec['author']),
            },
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
    # (titre, lieu, ville, latitude, longitude, dans N jours, heure de début, durée en heures, objectif)
    ("Collecte à l'Hôtel de ville de Rufisque", "Hôtel de ville, Rufisque", "Rufisque", 14.7158, -17.2733, -79, 9, 6, 70),
    ("Collecte au stade Amadou Barry", "Stade Amadou Barry, Guédiawaye", "Guédiawaye", 14.7760, -17.3990, -58, 9, 7, 90),
    ("Collecte à la gare des Baux Maraîchers", "Gare routière des Baux Maraîchers, Pikine", "Pikine", 14.7480, -17.4030, -40, 8, 7, 100),
    ("Collecte au Monument de la Renaissance", "Monument de la Renaissance africaine, Ouakam", "Dakar", 14.7222, -17.4949, -23, 9, 6, 80),
    ("Collecte au stade Léopold Sédar Senghor", "Stade Léopold Sédar Senghor, Dakar", "Dakar", 14.7467, -17.4517, -9, 8, 8, 120),
    ("Journée du don de sang à l'UCAD", "Université Cheikh Anta Diop, campus social", "Dakar", 14.6918, -17.4630, 3, 9, 7, 150),
    ("Collecte mobile de la Place de l'Obélisque", "Place de la Nation (Obélisque), Dakar", "Dakar", 14.6795, -17.4501, 7, 8, 6, 80),
    ("Collecte au Grand Théâtre", "Grand Théâtre national, corniche Ouest", "Dakar", 14.6873, -17.4608, 12, 10, 6, 60),
)


@transaction.atomic
def seed_blood_drives(log=print):
    """Collectes du CNTS, passées et à venir (dates recalées à chaque exécution)."""
    cnts = HealthFacility.objects.filter(facility_type=HealthFacility.FacilityType.BLOOD_BANK, region='dakar').first()
    if cnts is None:
        log("   Aucun centre de transfusion : collectes ignorées.")
        return 0
    organizer = User.objects.filter(username='cnts.dakar').first()
    today = timezone.localtime()
    for title, location, city, latitude, longitude, in_days, hour, duration, target in DRIVES:
        starts_at = (today + timedelta(days=in_days)).replace(hour=hour, minute=0, second=0, microsecond=0)
        BloodDrive.objects.update_or_create(
            organizer=cnts,
            title=title,
            defaults={
                'location': location,
                'city': city,
                'region': cnts.region,
                'latitude': latitude,
                'longitude': longitude,
                'starts_at': starts_at,
                'ends_at': starts_at + timedelta(hours=duration),
                'target_units': target,
                'created_by': organizer,
            },
        )
    upcoming = sum(in_days > 0 for *_, in_days, _hour, _duration, _target in DRIVES)
    log(f"   {upcoming} collecte(s) à venir, {len(DRIVES) - upcoming} passée(s).")
    return len(DRIVES)
