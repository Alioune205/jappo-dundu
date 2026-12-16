"""
Peuple la base avec un réseau de démonstration crédible pour la région de Dakar.

    python manage.py seed_national            # complète la base (sans doublon)
    python manage.py seed_national --reset    # régénère les données d'activité

Contenu (toutes les valeurs sont FICTIVES, seuls les noms d'établissements et
les villes sont réels) :

- les comptes de démonstration de ``seed_demo_data.py`` (mot de passe commun
  « Password123! ») ;
- les principaux hôpitaux des cinq départements de la région de Dakar
  (Dakar, Pikine, Guédiawaye, Rufisque, Keur Massar), le CNTS et deux banques
  de sang hospitalières, quatre services d'ambulances (périmètre de la
  plateforme : région de Dakar uniquement) ;
- les lits par service, avec des tensions réalistes et des chiffres plus ou
  moins frais ;
- une flotte de 20 ambulances, chacune avec son ambulancier (compte mobile),
  pour que toute mission affectée depuis le web arrive sur un téléphone ;
- 160 donneurs (répartition des groupes proche de celle observée au Sénégal),
  leur historique de dons conforme aux règles du CNTS ;
- les stocks de poches, des demandes de sang ouvertes et passées, l'historique
  de 30 jours de missions SAMU, des collectes à venir.

Les données d'activité (dons, demandes, missions, collectes) sont rattachées
au compte technique ``demo.donnees`` : ``--reset`` les supprime et les recrée
sans toucher aux saisies réelles. Les dates sont relatives au jour de
l'exécution : la démonstration reste « vivante ».

Refusé hors développement (DEBUG=False), sauf ``--allow-production``.
"""

import random
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from ambulances.models import Ambulance, Mission
from lits.models import BedCapacity
from sang.eligibility import DONATION_INTERVAL_DAYS, MAX_DONATIONS_PER_YEAR
from sang.models import BloodDrive, BloodRequest, BloodStock, Donation, Donor
from security.roles import Role
from users.models import HealthFacility, UserProfile
from users.services import set_role

User = get_user_model()
FT = HealthFacility.FacilityType
CAT = BedCapacity.Category

PASSWORD = 'Password123!'
SEED_USERNAME = 'demo.donnees'
DONOR_PREFIX = 'donneur.'

# (clé, nom, type, région, ville, adresse, latitude, longitude)
FACILITIES = [
    # Hôpitaux (complètent les établissements de seed_demo_data.py)
    ('hogip', "Hôpital Général Idrissa Pouye", FT.HOSPITAL, 'dakar', "Dakar", "Grand Yoff", 14.7400, -17.4520),
    ('albert_royer', "Hôpital d'Enfants Albert Royer", FT.HOSPITAL, 'dakar', "Dakar", "Fann", 14.6905, -17.4660),
    ('abass_ndao', "Hôpital Abass Ndao", FT.HOSPITAL, 'dakar', "Dakar", "Gueule Tapée", 14.6870, -17.4480),
    ('hmo', "Hôpital Militaire de Ouakam", FT.HOSPITAL, 'dakar', "Dakar", "Ouakam", 14.7220, -17.4900),
    ('nabil_choucair', "Centre Hospitalier Nabil Choucair", FT.HOSPITAL, 'dakar', "Dakar", "Patte d'Oie", 14.7460, -17.4400),
    ('senghor', "Hôpital Philippe Maguilen Senghor", FT.HOSPITAL, 'dakar', "Dakar", "Yoff", 14.7560, -17.4710),
    ('roi_baudouin', "Hôpital Roi Baudouin", FT.HOSPITAL, 'dakar', "Guédiawaye", "Guédiawaye", 14.7720, -17.3950),
    ('pikine', "Centre Hospitalier National de Pikine", FT.HOSPITAL, 'dakar', "Pikine", "Thiaroye", 14.7530, -17.3960),
    ('keur_massar', "Centre de santé de Keur Massar", FT.HOSPITAL, 'dakar', "Keur Massar", "Keur Massar", 14.7830, -17.3110),
    # Banques de sang hospitalières (en plus du CNTS)
    ('bs_hogip', "Banque de sang de l'Hôpital Général Idrissa Pouye", FT.BLOOD_BANK, 'dakar', "Dakar", "Grand Yoff", 14.7405, -17.4515),
    ('bs_pikine', "Banque de sang du Centre Hospitalier National de Pikine", FT.BLOOD_BANK, 'dakar', "Pikine", "Thiaroye", 14.7535, -17.3955),
    # Services d'ambulances (en plus du SAMU National)
    ('amb_pikine', "Service d'ambulances de Pikine-Guédiawaye", FT.AMBULANCE_SERVICE, 'dakar', "Pikine", "Pikine", 14.7550, -17.3900),
    ('amb_rufisque', "Service d'ambulances de Rufisque", FT.AMBULANCE_SERVICE, 'dakar', "Rufisque", "Rufisque", 14.7170, -17.2700),
]

# Établissements créés par seed_demo_data.py (nom exact).
DEMO_FACILITIES = {
    'principal': "Hôpital Principal de Dakar",
    'cnts': "Centre National de Transfusion Sanguine (CNTS)",
    'fann': "Centre Hospitalier Universitaire de Fann",
    'samu': "SAMU National 15",
    'dalal_jamm': "Hôpital Dalal Jamm",
    'rufisque': "Hôpital Youssou Mbargane Diop",
}

# Lits par établissement : (service, installés, taux d'occupation visé).
BEDS = {
    'hogip': [(CAT.EMERGENCY, 30, 0.93), (CAT.INTENSIVE_CARE, 14, 1.0), (CAT.SURGERY, 45, 0.80), (CAT.INTERNAL_MEDICINE, 60, 0.85)],
    'albert_royer': [(CAT.PEDIATRICS, 70, 0.90), (CAT.NEONATOLOGY, 24, 0.96), (CAT.EMERGENCY, 18, 0.78)],
    'abass_ndao': [(CAT.EMERGENCY, 20, 0.70), (CAT.INTERNAL_MEDICINE, 55, 0.76), (CAT.MATERNITY, 25, 0.68)],
    'hmo': [(CAT.EMERGENCY, 18, 0.72), (CAT.INTENSIVE_CARE, 8, 0.88), (CAT.SURGERY, 30, 0.67)],
    'nabil_choucair': [(CAT.EMERGENCY, 12, 0.83), (CAT.MATERNITY, 30, 0.93), (CAT.PEDIATRICS, 16, 0.75)],
    'senghor': [(CAT.EMERGENCY, 16, 0.69), (CAT.INTERNAL_MEDICINE, 30, 0.70), (CAT.MATERNITY, 20, 0.75)],
    'roi_baudouin': [(CAT.EMERGENCY, 16, 0.88), (CAT.MATERNITY, 30, 0.83), (CAT.PEDIATRICS, 20, 0.70)],
    'pikine': [(CAT.EMERGENCY, 22, 0.95), (CAT.SURGERY, 30, 0.73), (CAT.INTERNAL_MEDICINE, 40, 0.80), (CAT.MATERNITY, 28, 0.86)],
    'keur_massar': [(CAT.EMERGENCY, 10, 0.90), (CAT.MATERNITY, 18, 0.89)],
    'rufisque': [(CAT.SURGERY, 30, 0.73), (CAT.MATERNITY, 26, 0.85), (CAT.PEDIATRICS, 20, 0.70)],
}

# Flotte : (immatriculation, service, médicalisée ?). Les 5 véhicules de
# seed_demo_data.py sont repris pour leur donner un ambulancier.
FLEET = [
    ('DK-8492-AA', 'principal', True), ('DK-5120-BB', 'samu', True), ('DK-9901-DD', 'dalal_jamm', False),
    ('DK-2214-EE', 'samu', True), ('DK-7730-FF', 'samu', False), ('DK-4410-GG', 'samu', False),
    ('DK-6652-HH', 'samu', True), ('DK-2104-AB', 'rufisque', False),
    ('DK-3381-AC', 'amb_pikine', True), ('DK-5520-AD', 'amb_pikine', False), ('DK-1180-AE', 'amb_pikine', False),
    ('DK-2245-AF', 'amb_pikine', True), ('DK-3301-AG', 'amb_rufisque', True), ('DK-4402-AH', 'amb_rufisque', False),
    ('DK-5510-AJ', 'amb_rufisque', False), ('DK-6620-AK', 'hogip', False), ('DK-7740-AL', 'pikine', False),
    ('DK-8850-AM', 'roi_baudouin', False), ('DK-9960-AN', 'hmo', True), ('DK-1070-AP', 'keur_massar', False),
]
# Véhicule de l'ambulancier de démonstration « samu.driver » (application mobile).
DEMO_DRIVER_PLATE = 'DK-3341-CC'

# Répartition approximative des groupes au Sénégal (O+ majoritaire, Rh- rare).
GROUP_WEIGHTS = [('O+', 47), ('A+', 23), ('B+', 20), ('AB+', 4), ('O-', 3), ('A-', 1.5), ('B-', 1), ('AB-', 0.5)]

FIRST_NAMES = {
    'M': ["Mamadou", "Moussa", "Ibrahima", "Cheikh", "Abdoulaye", "Ousmane", "Modou", "Aliou", "Pape", "Serigne",
          "Babacar", "Lamine", "Malick", "Omar", "Saliou", "Amadou", "Assane", "Boubacar", "Ismaïla", "Youssou"],
    'F': ["Fatou", "Aminata", "Awa", "Mariama", "Khady", "Aïssatou", "Ndeye", "Coumba", "Rokhaya", "Sokhna",
          "Astou", "Bineta", "Dieynaba", "Maïmouna", "Adja", "Seynabou", "Yacine", "Ramatoulaye", "Penda", "Oumou"],
}
LAST_NAMES = ["Diop", "Ndiaye", "Fall", "Sow", "Ba", "Diallo", "Faye", "Gueye", "Sarr", "Mbaye", "Cissé", "Seck",
              "Thiam", "Kane", "Sy", "Niang", "Diouf", "Camara", "Touré", "Ndour", "Badji", "Sané", "Diatta", "Mané"]

# Lieux d'intervention dans la région de Dakar (quartiers et axes connus).
PLACES = [
    "Rond-point de la Patte d'Oie", "Marché Sandaga", "Corniche Ouest, Fann", "Avenue Bourguiba",
    "Parcelles Assainies, unité 15", "Liberté 6", "Médina, rue 11", "Ouakam, cité Avion",
    "Keur Massar, marché", "Rufisque, route nationale 1", "Autoroute à péage, sortie Pikine", "Yoff Tonghor",
    "Guédiawaye, Golf Sud", "Thiaroye-sur-Mer", "Mbao, route de Rufisque", "Bargny, centre",
    "Grand Yoff, marché", "Pikine, marché Zinc",
]
INCIDENTS = [
    ('critical', "Accident de la circulation, plusieurs blessés"), ('critical', "Douleur thoracique, suspicion d'infarctus"),
    ('critical', "Détresse respiratoire"), ('critical', "Hémorragie après accouchement"), ('critical', "Traumatisme crânien"),
    ('urgent', "Accouchement en cours"), ('urgent', "Crise convulsive"), ('urgent', "Chute de grande hauteur"),
    ('urgent', "Malaise avec perte de connaissance"), ('urgent', "Brûlures étendues"), ('urgent', "Crise d'asthme sévère"),
    ('normal', "Malaise, personne consciente"), ('normal', "Fracture de jambe"), ('normal', "Fièvre élevée chez un enfant"),
    ('normal', "Plaie profonde à la main"),
]


class Command(BaseCommand):
    help = "Peuple la base avec un réseau de démonstration pour la région de Dakar (données fictives)."

    def add_arguments(self, parser):
        parser.add_argument('--reset', action='store_true', help="Supprime et recrée les données d'activité.")
        parser.add_argument('--allow-production', action='store_true', help="Autorise l'exécution avec DEBUG=False.")
        parser.add_argument('--seed', type=int, default=2026, help="Graine aléatoire (résultat reproductible).")

    def handle(self, *args, reset, allow_production, seed, **options):
        if not settings.DEBUG and not allow_production:
            raise CommandError(
                "Refusé : DEBUG=False. Cette commande crée des comptes au mot de passe public. "
                "Instance de démonstration uniquement : relancez avec --allow-production."
            )
        self.rng = random.Random(seed)
        self.now = timezone.now()
        self.today = timezone.localdate()
        self.password_hash = make_password(PASSWORD)

        import seed_demo_data  # comptes et établissements de base (racine du backend)

        seed_demo_data.seed()
        with transaction.atomic():
            self.fac = self._facilities()
            self._beds()
            self.seed_user = self._seed_user()
            self.drivers = self._fleet()
            self._staff()
            self._stocks()
            if reset:
                self._reset()
            if Mission.objects.filter(created_by=self.seed_user).exists():
                self.stdout.write("Activité déjà générée (relancer avec --reset pour la régénérer).")
            else:
                donors = self._donors()
                self._donations(donors)
                self._blood_requests()
                self._missions()
                self._drives()
        self._summary()

    # ----------------------------------------------------------------- outils

    def _user(self, username, first, last, role, *, facility=None, region='', phone=None):
        user, _ = User.objects.get_or_create(username=username, defaults={'first_name': first, 'last_name': last})
        user.first_name, user.last_name, user.password, user.is_active = first, last, self.password_hash, True
        user.email = f"{username}@demo.jappodundu.sn"
        user.save()
        UserProfile.objects.update_or_create(
            user=user, defaults={'facility': facility, 'region': region, 'phone_number': phone}
        )
        set_role(user, role)
        return user

    def _jitter(self, lat, lon, km):
        # 1° de latitude ≈ 111 km ; suffisant pour disperser autour d'une ville.
        return (
            round(lat + self.rng.uniform(-km, km) / 111, 5),
            round(lon + self.rng.uniform(-km, km) / 111, 5),
        )

    def _ago(self, **delta):
        return self.now - timedelta(**delta)

    # ------------------------------------------------------- données de base

    def _facilities(self):
        fac = {key: HealthFacility.objects.get(name=name) for key, name in DEMO_FACILITIES.items()}
        for index, (key, name, ftype, region, city, address, lat, lon) in enumerate(FACILITIES):
            fac[key], _ = HealthFacility.objects.update_or_create(
                name=name,
                region=region,
                defaults={
                    'facility_type': ftype,
                    'city': city,
                    'address': address,
                    'latitude': lat,
                    'longitude': lon,
                    'phone_number': f"+22133{9000000 + index:07d}",
                    'is_active': True,
                },
            )
        self.stdout.write(f"Établissements : {HealthFacility.objects.count()}")
        return fac

    def _beds(self):
        for key, services in BEDS.items():
            for category, total, rate in services:
                occupied = min(total, round(total * rate))
                capacity, _ = BedCapacity.objects.update_or_create(
                    facility=self.fac[key],
                    category=category,
                    defaults={
                        'total_beds': total,
                        'occupied_beds': occupied,
                        'expected_discharges': min(occupied, self.rng.randint(0, 3)),
                    },
                )
                # Fraîcheur variée : la plupart confirmés dans la journée, quelques-uns périmés.
                hours = self.rng.choice([0.3, 0.5, 1, 2, 3, 5, 8, 30])
                BedCapacity.objects.filter(pk=capacity.pk).update(confirmed_at=self._ago(hours=hours))
        # Services de seed_demo_data.py : confirmés dans la journée (sinon tous « périmés » en démonstration).
        for capacity in BedCapacity.objects.filter(confirmed_at__lt=self._ago(days=2)):
            BedCapacity.objects.filter(pk=capacity.pk).update(confirmed_at=self._ago(hours=self.rng.uniform(0.2, 6)))

    def _seed_user(self):
        user, _ = User.objects.get_or_create(
            username=SEED_USERNAME,
            defaults={'first_name': "Données", 'last_name': "de démonstration", 'is_active': False},
        )
        user.set_unusable_password()
        user.is_active = False
        user.save()
        return user

    def _fleet(self):
        """Chaque véhicule a son ambulancier : la mission affectée arrive sur un téléphone."""
        drivers = {}
        for index, (plate, base, medicalized) in enumerate(FLEET):
            facility = self.fac[base]
            sex = 'M' if index % 5 else 'F'
            first = FIRST_NAMES[sex][index % len(FIRST_NAMES[sex])]
            last = LAST_NAMES[(index * 7) % len(LAST_NAMES)]
            driver = self._user(
                f"ambulancier.{plate.lower()}", first, last, Role.AMBULANCE_DRIVER,
                facility=facility, region=facility.region, phone=f"+22176{1000000 + index:07d}",
            )
            lat, lon = self._jitter(float(facility.latitude), float(facility.longitude), 3)
            Ambulance.objects.filter(driver=driver).exclude(plate_number=plate).update(driver=None)
            ambulance, _ = Ambulance.objects.update_or_create(
                plate_number=plate,
                defaults={
                    'facility': facility,
                    'ambulance_type': (
                        Ambulance.AmbulanceType.MEDICALIZED if medicalized else Ambulance.AmbulanceType.BASIC
                    ),
                    'driver': driver,
                    'latitude': lat,
                    'longitude': lon,
                    'location_updated_at': self._ago(minutes=self.rng.randint(1, 20)),
                },
            )
            drivers[plate] = ambulance
        self.stdout.write(f"Ambulances : {Ambulance.objects.count()} (toutes avec un ambulancier)")
        return drivers

    def _staff(self):
        """Responsables de service : lits, sang et régulation dans plusieurs établissements de Dakar."""
        staff = [
            ('lits.pikine', "Mame Diarra", "Sarr", Role.BED_MANAGER, 'pikine'),
            ('lits.rufisque', "Ousmane", "Kane", Role.BED_MANAGER, 'rufisque'),
            ('lits.guediawaye', "Ndeye Fatou", "Ndour", Role.BED_MANAGER, 'roi_baudouin'),
            ('sang.pikine', "Aliou", "Diouf", Role.BLOOD_MANAGER, 'bs_pikine'),
            ('sang.grand-yoff', "Khady", "Sow", Role.BLOOD_MANAGER, 'bs_hogip'),
            ('regulation.pikine', "Dr. Pape", "Gueye", Role.AMBULANCE_MANAGER, 'amb_pikine'),
            ('regulation.rufisque', "Dr. Sokhna", "Thiam", Role.AMBULANCE_MANAGER, 'amb_rufisque'),
        ]
        for index, (username, first, last, role, key) in enumerate(staff):
            facility = self.fac[key]
            self._user(username, first, last, role, facility=facility, region=facility.region,
                       phone=f"+22170{1000000 + index:07d}")

    def _stocks(self):
        """Poches par centre : volumes proportionnels aux groupes, quelques ruptures."""
        banks = {'cnts': 1.0, 'bs_hogip': 0.3, 'bs_pikine': 0.25}
        shortages = {('cnts', 'O-'): 5, ('bs_pikine', 'B-'): 0, ('bs_pikine', 'O+'): 9,
                     ('bs_hogip', 'O-'): 0, ('bs_hogip', 'AB-'): 0}
        components = {'red_cells': 1.0, 'plasma': 0.45, 'platelets': 0.12}
        for key, scale in banks.items():
            facility = self.fac[key]
            for component, factor in components.items():
                if component != 'red_cells' and key != 'cnts':
                    continue
                for group, weight in GROUP_WEIGHTS:
                    units = shortages.get((key, group)) if component == 'red_cells' else None
                    if units is None:
                        units = max(1, round(weight * 6 * scale * factor * self.rng.uniform(0.75, 1.25)))
                    stock, _ = BloodStock.objects.update_or_create(
                        facility=facility, blood_group=group, component=component,
                        defaults={'units_available': units, 'units_expiring_soon': min(units, self.rng.randint(0, 3))},
                    )
                    # La banque de Pikine n'a pas mis à jour depuis 3 jours.
                    age = timedelta(days=3) if key == 'bs_pikine' else timedelta(hours=self.rng.uniform(0.5, 9))
                    BloodStock.objects.filter(pk=stock.pk).update(updated_at=self.now - age)

    # ------------------------------------------------------ données d'activité

    def _reset(self):
        Mission.objects.filter(created_by=self.seed_user).delete()
        Donation.objects.filter(recorded_by=self.seed_user).delete()
        BloodRequest.objects.filter(created_by=self.seed_user).delete()
        BloodDrive.objects.filter(created_by=self.seed_user).delete()
        donors = User.objects.filter(username__startswith=DONOR_PREFIX)
        Donation.objects.filter(donor__user__in=donors).delete()
        Donor.objects.filter(user__in=donors).delete()
        donors.delete()
        # Véhicules libérés : les missions en cours générées viennent d'être supprimées.
        Ambulance.objects.filter(plate_number__in=[p for p, _, _ in FLEET] + [DEMO_DRIVER_PLATE]).update(
            status=Ambulance.Status.AVAILABLE
        )
        self.stdout.write("Données d'activité précédentes supprimées.")

    def _donors(self):
        regions = [  # (région, centre de rattachement, nombre de donneurs)
            ('dakar', 'cnts', 90), ('dakar', 'bs_hogip', 40), ('dakar', 'bs_pikine', 30),
        ]
        groups, weights = zip(*GROUP_WEIGHTS)
        donors = []
        number = 0
        for region, bank_key, count in regions:
            bank = self.fac[bank_key]
            for _ in range(count):
                number += 1
                sex = self.rng.choice('MF')
                first = self.rng.choice(FIRST_NAMES[sex])
                last = self.rng.choice(LAST_NAMES)
                user = self._user(
                    f"{DONOR_PREFIX}{number:04d}", first, last, Role.DONOR,
                    region=region, phone=f"+22177{5000000 + number:07d}",
                )
                lat, lon = self._jitter(float(bank.latitude), float(bank.longitude), 6)
                donor = Donor.objects.create(
                    user=user,
                    blood_group=self.rng.choices(groups, weights)[0],
                    sex=sex,
                    date_of_birth=date(self.rng.randint(1968, 2006), self.rng.randint(1, 12), self.rng.randint(1, 28)),
                    weight_kg=self.rng.randint(52, 95),
                    latitude=lat,
                    longitude=lon,
                    location_updated_at=self._ago(hours=self.rng.randint(1, 96)),
                    is_available=self.rng.random() > 0.12,
                )
                donors.append((donor, bank))
        self.stdout.write(f"Donneurs : {len(donors)}")
        return donors

    def _donations(self, donors):
        """Historique conforme au CNTS : délai entre deux dons et plafond annuel respectés."""
        created = 0
        for donor, bank in donors:
            if self.rng.random() < 0.18:
                continue  # nouveau donneur, jamais donné
            interval = DONATION_INTERVAL_DAYS[donor.sex]
            cap = MAX_DONATIONS_PER_YEAR[donor.sex]
            day = self.today - timedelta(days=self.rng.randint(5, 200))
            dates = []
            for _ in range(self.rng.randint(1, 6)):
                if day < self.today - timedelta(days=720):
                    break
                within_year = [d for d in dates if (dates[0] - d).days < 365] if dates else []
                if len(within_year) >= cap:
                    break
                dates.append(day)
                day -= timedelta(days=interval + self.rng.randint(5, 120))
            for day in dates:
                Donation.objects.create(donor=donor, facility=bank, donated_on=day, recorded_by=self.seed_user)
                created += 1
            Donor.objects.filter(pk=donor.pk).update(last_donation_date=max(dates))
        self.stdout.write(f"Dons enregistrés : {created}")

    def _blood_requests(self):
        open_requests = [  # (établissement, groupe, poches, urgence, collectées, note, heures)
            ('principal', 'O-', 4, 'critical', 1, "Choc hémorragique aux urgences", 2),
            ('roi_baudouin', 'O+', 6, 'critical', 2, "Accident sur l'autoroute à péage", 1),
            ('keur_massar', 'B+', 3, 'urgent', 0, "Hémorragie de la délivrance", 5),
            ('albert_royer', 'A+', 2, 'urgent', 1, "Drépanocytose, crise aiguë", 9),
            ('hogip', 'AB+', 2, 'normal', 0, "Chirurgie programmée", 20),
            ('hmo', 'O+', 4, 'urgent', 1, "Polytraumatisé", 4),
            ('rufisque', 'A-', 2, 'critical', 0, "Anémie sévère, patient Rh négatif", 3),
            ('nabil_choucair', 'B+', 3, 'normal', 0, "Réserve pour césarienne", 30),
            ('pikine', 'O+', 3, 'urgent', 2, "Hémorragie digestive", 7),
            ('senghor', 'A+', 2, 'normal', 0, "Anémie chronique", 26),
        ]
        for key, group, units, urgency, collected, note, hours in open_requests:
            request = BloodRequest.objects.create(
                facility=self.fac[key], blood_group=group, units_needed=units, units_collected=collected,
                urgency=urgency, status=BloodRequest.Status.OPEN, notes=note, created_by=self.seed_user,
            )
            BloodRequest.objects.filter(pk=request.pk).update(created_at=self._ago(hours=hours))
        # 60 demandes clôturées sur 60 jours (historique des tableaux de bord).
        groups, weights = zip(*GROUP_WEIGHTS)
        hospitals = [k for k, *_ in FACILITIES if k in BEDS] + ['principal', 'fann', 'dalal_jamm', 'rufisque']
        for _ in range(60):
            units = self.rng.randint(1, 6)
            status = BloodRequest.Status.FULFILLED if self.rng.random() < 0.85 else BloodRequest.Status.CANCELLED
            created = self._ago(days=self.rng.uniform(1, 60))
            request = BloodRequest.objects.create(
                facility=self.fac[self.rng.choice(hospitals)], blood_group=self.rng.choices(groups, weights)[0],
                units_needed=units, units_collected=units if status == BloodRequest.Status.FULFILLED else 0,
                urgency=self.rng.choice(['critical', 'urgent', 'urgent', 'normal']), status=status,
                created_by=self.seed_user,
            )
            BloodRequest.objects.filter(pk=request.pk).update(
                created_at=created, closed_at=created + timedelta(hours=self.rng.uniform(2, 30))
            )
        self.stdout.write(f"Demandes de sang : {len(open_requests)} ouvertes, 60 clôturées")

    def _missions(self):
        """30 jours d'activité SAMU, puis trois missions en cours (une en attente)."""
        ambulances = list(self.drivers.values())
        hospitals = [self.fac[key] for key in BEDS] + [self.fac[key] for key in ('principal', 'fann', 'dalal_jamm')]
        total = 0
        for _ in range(180):
            region = 'dakar'
            ambulance = self.rng.choice(ambulances)
            priority, description = self.rng.choice(INCIDENTS)
            created = self._ago(days=self.rng.uniform(0.2, 30))
            assigned = created + timedelta(minutes=self.rng.uniform(1, 6))
            on_site = assigned + timedelta(minutes=self.rng.uniform(6, 28))
            cancelled = self.rng.random() < 0.08
            lat, lon = self._jitter(float(ambulance.latitude), float(ambulance.longitude), 5)
            mission = Mission.objects.create(
                priority=priority, description=description, region=region,
                pickup_address=self.rng.choice(PLACES),
                pickup_latitude=lat, pickup_longitude=lon,
                caller_phone=f"+22178{self.rng.randint(1000000, 9999999)}",
                ambulance=ambulance, destination=self.rng.choice(hospitals),
                status=Mission.Status.CANCELLED if cancelled else Mission.Status.COMPLETED,
                destination_status=Mission.DestinationStatus.ACCEPTED,
                created_by=self.seed_user,
            )
            stamps = {'created_at': created, 'assigned_at': assigned}
            if cancelled:
                stamps.update(cancelled_at=assigned + timedelta(minutes=self.rng.uniform(2, 15)),
                              cancellation_reason="Patient pris en charge par un proche")
            else:
                transporting = on_site + timedelta(minutes=self.rng.uniform(8, 20))
                stamps.update(on_site_at=on_site, transporting_at=transporting,
                              completed_at=transporting + timedelta(minutes=self.rng.uniform(10, 45)))
            Mission.objects.filter(pk=mission.pk).update(**stamps)
            total += 1

        # En cours : une en attente (Sandaga), une en route (Pikine), une en transport (Rufisque).
        Mission.objects.filter(pk=Mission.objects.create(
            priority='critical', description="Malaise grave sur la voie publique", region='dakar',
            pickup_address="Marché Sandaga", pickup_latitude=14.6720, pickup_longitude=-17.4380,
            caller_phone="+221781234567", created_by=self.seed_user,
        ).pk).update(created_at=self._ago(minutes=3))
        live = [
            ('DK-3381-AC', 'urgent', "Accouchement en cours", "Pikine, marché Zinc", Mission.Status.ASSIGNED, 'pikine'),
            ('DK-3301-AG', 'critical', "Accident de la circulation, plusieurs blessés", "Rufisque, route nationale 1",
             Mission.Status.TRANSPORTING, 'rufisque'),
        ]
        for plate, priority, description, place, status, dest in live:
            ambulance = self.drivers[plate]
            lat, lon = self._jitter(float(ambulance.latitude), float(ambulance.longitude), 4)
            mission = Mission.objects.create(
                priority=priority, description=description, region=ambulance.facility.region,
                pickup_address=place, pickup_latitude=lat, pickup_longitude=lon,
                caller_phone=f"+22178{self.rng.randint(1000000, 9999999)}", ambulance=ambulance,
                destination=self.fac[dest], status=status, created_by=self.seed_user,
                destination_status=Mission.DestinationStatus.ACCEPTED,
            )
            stamps = {'created_at': self._ago(minutes=25), 'assigned_at': self._ago(minutes=22)}
            if status == Mission.Status.TRANSPORTING:
                stamps.update(on_site_at=self._ago(minutes=12), transporting_at=self._ago(minutes=4))
            Mission.objects.filter(pk=mission.pk).update(**stamps)
            Ambulance.objects.filter(pk=ambulance.pk).update(status=Ambulance.Status.ON_MISSION)
        self.stdout.write(f"Missions : {total} sur 30 jours, 3 en cours")

    def _drives(self):
        drives = [
            ('cnts', "Collecte à l'Université Cheikh Anta Diop", "Campus de l'UCAD", "Dakar", 'dakar', 14.6930, -17.4620, 2, 80),
            ('cnts', "Journée du don au Grand Théâtre", "Grand Théâtre national", "Dakar", 'dakar', 14.6770, -17.4520, 6, 120),
            ('bs_pikine', "Collecte du marché Zinc", "Marché Zinc", "Pikine", 'dakar', 14.7540, -17.3930, 4, 50),
            ('bs_hogip', "Collecte de Grand Yoff", "Place du marché de Grand Yoff", "Dakar", 'dakar', 14.7380, -17.4500, 9, 60),
            ('cnts', "Collecte de Rufisque", "Place de la mairie", "Rufisque", 'dakar', 14.7150, -17.2720, 12, 40),
            ('bs_pikine', "Collecte de Guédiawaye", "Stade Amadou Barry", "Guédiawaye", 'dakar', 14.7700, -17.4000, 16, 40),
        ]
        for key, title, location, city, region, lat, lon, in_days, target in drives:
            start = (self.now + timedelta(days=in_days)).replace(hour=9, minute=0, second=0, microsecond=0)
            BloodDrive.objects.create(
                organizer=self.fac[key], title=title, location=location, city=city, region=region,
                latitude=lat, longitude=lon, starts_at=start, ends_at=start + timedelta(hours=8),
                target_units=target, created_by=self.seed_user,
            )
        self.stdout.write(f"Collectes à venir : {len(drives)}")

    def _summary(self):
        self.stdout.write(self.style.SUCCESS(
            "Réseau de démonstration prêt. Comptes : mot de passe « Password123! » "
            "(admin, dr.diop, cnts.dakar, samu.regulation, samu.driver, awa.ndiaye, "
            "lits.pikine, sang.pikine, regulation.pikine, ambulancier.<immatriculation>, donneur.0001…)."
        ))
