"""
Activité de démonstration du module Sang (voir users/demo_activity.py) :
demandes de sang, réponses et dons, commandes de poches sur 90 jours.

- Donneurs : comptes ``donneur.demo.NNN`` seulement, compatibles, à portée et
  éligibles le jour du don (règles de ``eligibility`` et ``compatibility``).
- Une demande satisfaite est couverte par des dons, puis par une commande reçue.
- Le stock n'est pas modifié : le dernier relevé tient déjà compte des
  livraisons passées.

Écritures en masse, sans passer par ``sang.services`` : ni alerte, ni SMS.
"""

import random
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone

from geo.distance import haversine_m
from lits.models import BedCapacity
from security.roles import Role
from users.demo import DEMO_ACCOUNTS, REFERENCE_REQUESTS
from users.demo_dossiers import (
    DOSSIER_REGEX,
    bulk_create_dated,
    dossier_number,
    is_untouched,
    managers_by_facility,
    pilot_facilities,
    spread_days,
    to_minute,
    with_dossier,
)

from . import gamification
from .compatibility import compatible_donor_groups
from .eligibility import ineligibility_reasons
from .management.commands.seed_donors import BLOOD_GROUP_WEIGHTS, USERNAME_PREFIX
from .models import BloodRequest, BloodStock, BloodSupplyOrder, Component, Donation, Donor, DonorBadge, DonorResponse
from .services import facility_point

User = get_user_model()

Category = BedCapacity.Category
OrderStatus = BloodSupplyOrder.Status
RequestStatus = BloodRequest.Status
ResponseStatus = DonorResponse.Status
Urgency = BloodRequest.Urgency

SEED = 2026
FIRST_ORDER_DOSSIER = 101
HISTORY_DAYS = (3, 89)
CANCELLED_COUNT = 5
CANCELLED_MIN_DAYS = 8

# Demandes clôturées par établissement (52).
CLOSED_REQUESTS = {'principal': 13, 'fann': 11, 'dalal_jamm': 9, 'idrissa_pouye': 9, 'pikine': 7, 'cnts': 3}

# (établissement, urgence, ouverte il y a N heures, poches, dons reçus, donneurs engagés)
OPEN_REQUESTS = (
    ('dalal_jamm', Urgency.CRITICAL, 1, 4, 0, 2),
    ('idrissa_pouye', Urgency.URGENT, 3, 3, 1, 1),
    ('pikine', Urgency.URGENT, 5, 2, 0, 1),
    ('fann', Urgency.NORMAL, 9, 2, 0, 0),
    ('principal', Urgency.NORMAL, 20, 3, 1, 1),
    ('cnts', Urgency.NORMAL, 26, 6, 2, 2),
)
REFERENCE_REQUEST_AGES = {'principal': timedelta(minutes=35), 'fann': timedelta(hours=4)}

URGENCY_WEIGHTS = {Urgency.CRITICAL: 25, Urgency.URGENT: 45, Urgency.NORMAL: 30}
UNITS = {Urgency.CRITICAL: (3, 6), Urgency.URGENT: (2, 4), Urgency.NORMAL: (1, 3)}
DEADLINE_HOURS = {Urgency.CRITICAL: 6, Urgency.URGENT: 24, Urgency.NORMAL: 72}
CLOSING_HOURS = {Urgency.CRITICAL: (2, 6), Urgency.URGENT: (6, 22), Urgency.NORMAL: (18, 44)}
OPENING_HOURS = {Urgency.CRITICAL: (0, 23), Urgency.URGENT: (7, 20), Urgency.NORMAL: (8, 17)}
ALERT_WAVES = {Urgency.CRITICAL: 3, Urgency.URGENT: 2, Urgency.NORMAL: 1}

DONATIONS_PER_REQUEST = {0: 4, 1: 4, 2: 2}
OTHER_RESPONSES = {0: 4, 1: 4, 2: 2}
OTHER_RESPONSE_STATUSES = {ResponseStatus.DECLINED: 7, ResponseStatus.CANCELLED: 2, ResponseStatus.NO_SHOW: 1}

# Motif et service qui le prend en charge : un hôpital sans maternité n'a pas de césarienne.
REASONS = {
    Urgency.CRITICAL: (
        (Category.MATERNITY, "Hémorragie de la délivrance"),
        (Category.MATERNITY, "Rupture de grossesse extra-utérine"),
        (Category.EMERGENCY, "Polytraumatisé de la route, choc hémorragique"),
        (Category.EMERGENCY, "Hémorragie digestive haute"),
        (Category.PEDIATRICS, "Paludisme grave de l'enfant, anémie profonde"),
        (Category.INTENSIVE_CARE, "Choc hémorragique en réanimation"),
    ),
    Urgency.URGENT: (
        (Category.MATERNITY, "Césarienne avec anémie sévère"),
        (Category.SURGERY, "Fracture du fémur, passage au bloc"),
        (Category.INTERNAL_MEDICINE, "Drépanocytose, crise avec anémie aiguë"),
        (Category.INTERNAL_MEDICINE, "Anémie sévère chez un patient dialysé"),
        (Category.PEDIATRICS, "Drépanocytose de l'enfant, anémie aiguë"),
        (Category.EMERGENCY, "Plaie abdominale, bloc en urgence"),
    ),
    Urgency.NORMAL: (
        (Category.SURGERY, "Prothèse de hanche programmée"),
        (Category.SURGERY, "Chirurgie digestive programmée"),
        (Category.INTERNAL_MEDICINE, "Chimiothérapie, anémie à corriger"),
        (Category.INTERNAL_MEDICINE, "Échange transfusionnel programmé"),
        (Category.EMERGENCY, "Réserve des urgences à compléter"),
    ),
}
CNTS_REASON = "Réserve régionale à reconstituer"

# Réapprovisionnements hors demande :
# (demandeur, groupe, poches, urgence, statut, envoyée il y a N heures, durée du circuit en heures, réponse)
RESTOCKING_ORDERS = (
    ('fann', 'O+', 8, Urgency.URGENT, OrderStatus.REQUESTED, 1, 4, ""),
    ('pikine', 'A+', 5, Urgency.NORMAL, OrderStatus.REQUESTED, 4, 8, ""),
    ('idrissa_pouye', 'B+', 4, Urgency.URGENT, OrderStatus.ACCEPTED, 3, 6, "Préparation en cours"),
    ('dalal_jamm', 'O+', 6, Urgency.URGENT, OrderStatus.DISPATCHED, 2.5, 3.2, "Véhicule du CNTS en route"),
    ('principal', 'B+', 5, Urgency.NORMAL, OrderStatus.DISPATCHED, 5, 6.5, "Navette de l'après-midi"),
    ('dalal_jamm', 'O-', 4, Urgency.URGENT, OrderStatus.REFUSED, 96, 6, "Réserve O- au seuil de sécurité"),
    ('fann', 'A+', 4, Urgency.NORMAL, OrderStatus.CANCELLED, 288, 6, ""),
    ('principal', 'O+', 10, Urgency.NORMAL, OrderStatus.DELIVERED, 146, 7, "Livré par la navette du CNTS"),
    ('fann', 'O+', 12, Urgency.NORMAL, OrderStatus.DELIVERED, 266, 6, "Livré par la navette du CNTS"),
    ('dalal_jamm', 'O+', 8, Urgency.URGENT, OrderStatus.DELIVERED, 410, 4, "Livré par la navette du CNTS"),
    ('idrissa_pouye', 'A+', 6, Urgency.NORMAL, OrderStatus.DELIVERED, 580, 6, "Livré par la navette du CNTS"),
    ('pikine', 'O+', 10, Urgency.NORMAL, OrderStatus.DELIVERED, 795, 7, "Livré par la navette du CNTS"),
)
RESTOCKING_NOTE = "Réapprovisionnement du dépôt"
# Étapes franchies par une commande : acceptation, expédition, réception.
ORDER_STAGES = ('accepted_at', 'dispatched_at', 'delivered_at')
STAGES_REACHED = {OrderStatus.ACCEPTED: 1, OrderStatus.DISPATCHED: 2, OrderStatus.DELIVERED: 3}

# Les donneurs de démonstration sont inscrits avant le début de l'historique.
REGISTERED_BEFORE_DAYS = (100, 460)


def seed_blood_activity(log=print):
    now = to_minute(timezone.now())
    kept, former_donors = _clear_previous()
    _refresh_reference_requests(now)
    _backdate_donors(now)

    plan = BloodActivity(now, kept)
    plan.build()
    plan.save()
    _refresh_badges(former_donors | {donation.donor_id for donation in plan.donations})

    opened = sum(request.is_open for request in plan.requests)
    log(f"   {len(plan.requests)} demande(s) de sang, dont {opened} ouverte(s) ({len(kept)} conservée(s)).")
    log(f"   {len(plan.responses)} réponse(s), {len(plan.donations)} don(s), {len(plan.orders)} commande(s).")


# =============================================================
# PASSAGE PRÉCÉDENT
# =============================================================


def _clear_previous():
    """Retire l'activité du peuplement ; retourne (dossiers repris par une personne, donneurs concernés)."""
    kept, requests, orders = set(), [], []
    previous = BloodRequest.objects.filter(notes__regex=DOSSIER_REGEX)
    for request in previous.prefetch_related('responses', 'donations', 'supply_orders'):
        linked = (*request.responses.all(), *request.donations.all(), *request.supply_orders.all())
        if is_untouched(request, *linked):
            requests.append(request.pk)
        else:
            kept.add(dossier_number(request.notes))
    for order in BloodSupplyOrder.objects.filter(note__regex=DOSSIER_REGEX, blood_request=None):
        if is_untouched(order):
            orders.append(order.pk)
        else:
            kept.add(dossier_number(order.note))

    former_donors = _remove_donations(requests)
    BloodSupplyOrder.objects.filter(blood_request__in=requests).delete()
    BloodSupplyOrder.objects.filter(pk__in=orders).delete()
    BloodRequest.objects.filter(pk__in=requests).delete()
    return kept, former_donors


def _remove_donations(request_ids):
    """Supprime les dons de ces demandes et rétablit la date du dernier don des donneurs."""
    donations = Donation.objects.filter(blood_request__in=request_ids)
    removed = dict(donations.order_by('donated_on').values_list('donor_id', 'donated_on'))
    donations.delete()
    donors = list(Donor.objects.filter(pk__in=removed).prefetch_related('donations'))
    for donor in donors:
        if donor.last_donation_date == removed[donor.pk]:
            donor.last_donation_date = max((d.donated_on for d in donor.donations.all()), default=None)
    Donor.objects.bulk_update(donors, ['last_donation_date'])
    return set(removed)


def _refresh_reference_requests(now):
    """Demandes de référence : auteur de l'hôpital, et date du jour si personne n'y a répondu."""
    facilities = pilot_facilities()
    for spec in REFERENCE_REQUESTS:
        requests = BloodRequest.objects.filter(
            facility=facilities[spec['facility']], notes=spec['notes'], status=RequestStatus.OPEN
        )
        requests.update(created_by=User.objects.filter(username=spec['author']).first())
        created_at = now - REFERENCE_REQUEST_AGES[spec['facility']]
        requests.filter(units_collected=0, alert_wave=0, responses=None, supply_orders=None).update(
            created_at=created_at, updated_at=created_at
        )


def _backdate_donors(now):
    first, last = REGISTERED_BEFORE_DAYS
    donors = list(
        Donor.objects.filter(
            user__username__startswith=USERNAME_PREFIX, created_at__gt=now - timedelta(days=HISTORY_DAYS[1] + 1)
        ).select_related('user')
    )
    for donor in donors:
        donor.created_at = now - timedelta(days=first + donor.pk * 37 % (last - first))
        donor.user.date_joined = donor.created_at
    Donor.objects.bulk_update(donors, ['created_at'])
    User.objects.bulk_update([donor.user for donor in donors], ['date_joined'])


def _refresh_badges(donor_ids):
    """Badges recalculés d'après les dons présents."""
    DonorBadge.objects.filter(donor__in=donor_ids).delete()
    for donor in Donor.objects.filter(pk__in=donor_ids).order_by('pk'):
        gamification.evaluate_and_award_badges(donor)


# =============================================================
# NOUVELLE ACTIVITÉ
# =============================================================


def _draw(rng, weights):
    return rng.choices(list(weights), weights=list(weights.values()))[0]


class DonorPool:
    """Donneurs de démonstration, avec leurs dons tenus à jour pendant la construction."""

    def __init__(self):
        self.donors = list(
            Donor.objects.filter(user__username__startswith=USERNAME_PREFIX)
            .select_related('user')
            .prefetch_related('donations')
            .order_by('user__username')
        )
        self.dates = {donor.pk: [d.donated_on for d in donor.donations.all()] for donor in self.donors}
        self.engaged = set(
            DonorResponse.objects.filter(
                status=ResponseStatus.ACCEPTED, blood_request__status=RequestStatus.OPEN
            ).values_list('donor_id', flat=True)
        )
        self.updated = []

    def pick(self, rng, request, moment, excluded):
        """Donneur éligible ce jour-là, du groupe du receveur de préférence (None si aucun)."""
        day = timezone.localdate(moment)
        for group in compatible_donor_groups(request.blood_group):
            candidates = [
                donor
                for donor in self.donors
                if donor.blood_group == group
                and donor.pk not in excluded
                and donor.pk not in self.engaged
                and self._in_range(donor, request)
                and not ineligibility_reasons(donor, day, self.dates[donor.pk])
            ]
            if candidates:
                return rng.choice(candidates)
        return None

    @staticmethod
    def _in_range(donor, request):
        distance = haversine_m(facility_point(request.facility), donor.latitude, donor.longitude)
        return distance <= request.search_radius_km * 1000

    def record(self, donor, day):
        self.dates[donor.pk].append(day)
        donor.last_donation_date = day
        self.updated.append(donor)


class BloodActivity:
    """Construit l'activité en mémoire, de la plus ancienne à la plus récente, puis l'enregistre."""

    def __init__(self, now, kept):
        self.now = now
        self.kept = kept
        self.rng = random.Random(SEED)
        self.donor_rng = random.Random(SEED)
        self.facilities = pilot_facilities()
        self.managers = managers_by_facility(Role.BLOOD_MANAGER, [username for username, _ in DEMO_ACCOUNTS])
        self.services = {
            facility.pk: set(facility.bed_capacities.values_list('category', flat=True))
            for facility in self.facilities.values()
        }
        self.pool = DonorPool()
        self.requests, self.responses, self.donations, self.orders = [], [], [], []

    def build(self):
        history = self._closed_schedule()
        for number, (key, age, status) in enumerate(history, start=1):
            if number not in self.kept:
                self._add_closed_request(number, key, age, status)
        for number, spec in enumerate(OPEN_REQUESTS, start=len(history) + 1):
            if number not in self.kept:
                self._add_open_request(number, *spec)
        for number, spec in enumerate(RESTOCKING_ORDERS, start=FIRST_ORDER_DOSSIER):
            if number not in self.kept:
                self._add_restocking_order(number, *spec)

    def save(self):
        for model, rows in (
            (BloodRequest, self.requests),
            (DonorResponse, self.responses),
            (Donation, self.donations),
            (BloodSupplyOrder, self.orders),
        ):
            bulk_create_dated(model, rows)
        Donor.objects.bulk_update(self.pool.updated, ['last_donation_date'])

    # --- Demandes --------------------------------------------------------

    def _closed_schedule(self):
        """(établissement, ancienneté en jours, statut), de la plus ancienne à la plus récente."""
        keys = [key for key, count in CLOSED_REQUESTS.items() for _ in range(count)]
        self.rng.shuffle(keys)
        ages = spread_days(len(keys), *HISTORY_DAYS)[::-1]
        older = [index for index, age in enumerate(ages) if age >= CANCELLED_MIN_DAYS and keys[index] != 'cnts']
        cancelled = set(self.rng.sample(older, CANCELLED_COUNT))
        return [
            (key, age, RequestStatus.CANCELLED if index in cancelled else RequestStatus.FULFILLED)
            for index, (key, age) in enumerate(zip(keys, ages, strict=True))
        ]

    def _start_dossier(self, number):
        # Tirages propres à chaque dossier : ils ne dépendent ni du jour, ni des dossiers conservés.
        self.rng = random.Random(f'{SEED}-{number}')

    def _new_request(self, number, key, urgency, created_at, units):
        facility = self.facilities[key]
        request = BloodRequest(
            facility=facility,
            blood_group=_draw(self.rng, BLOOD_GROUP_WEIGHTS),
            units_needed=units,
            urgency=urgency,
            notes=with_dossier(self._reason(facility, urgency), number),
            needed_by=created_at + timedelta(hours=DEADLINE_HOURS[urgency]),
            created_by=self.managers.get(facility.pk),
            created_at=created_at,
            updated_at=created_at,
            alert_wave=ALERT_WAVES[urgency],
            last_alert_at=created_at,
        )
        self.requests.append(request)
        return request

    def _reason(self, facility, urgency):
        services = self.services[facility.pk]
        reasons = [text for category, text in REASONS[urgency] if category in services]
        return self.rng.choice(reasons) if reasons else CNTS_REASON

    def _opening_time(self, age, urgency):
        moment = timezone.localtime(self.now - timedelta(days=round(age)))
        return moment.replace(hour=self.rng.randint(*OPENING_HOURS[urgency]), minute=self.rng.randrange(60))

    def _add_closed_request(self, number, key, age, status):
        self._start_dossier(number)
        # Le CNTS reconstitue sa réserve : jamais une urgence vitale.
        urgency = Urgency.NORMAL if key == 'cnts' else _draw(self.rng, URGENCY_WEIGHTS)
        created_at = self._opening_time(age, urgency)
        request = self._new_request(number, key, urgency, created_at, self.rng.randint(*UNITS[urgency]))
        request.status = status
        request.closed_at = to_minute(created_at + timedelta(hours=self.rng.uniform(*CLOSING_HOURS[urgency])))
        request.updated_at = request.closed_at
        if status == RequestStatus.FULFILLED:
            self._cover(request, number, key)
        self._add_other_responses(request)

    def _cover(self, request, number, key):
        """Dons d'abord, puis une commande de poches pour le reste."""
        wanted = request.units_needed if key == 'cnts' else _draw(self.rng, DONATIONS_PER_REQUEST)
        wanted = min(wanted, request.units_needed)
        received = sum(
            self._add_donation(request, self._moment(request, 0.5 + 0.5 * rank / wanted))
            for rank in range(1, wanted + 1)
        )
        missing = request.units_needed - received
        if missing:
            self._add_order(
                request.facility,
                units=missing,
                blood_group=request.blood_group,
                urgency=request.urgency,
                status=OrderStatus.DELIVERED,
                created_at=self._moment(request, 0.1),
                arrival=self._moment(request, 0.45 if received else 1),
                note=with_dossier("Pour une demande de sang", number),
                answer="Livré par la navette du CNTS",
                request=request,
            )
        request.units_collected = request.units_needed

    def _add_open_request(self, number, key, urgency, hours_ago, units, donated, engaged):
        self._start_dossier(number)
        created_at = self.now - timedelta(hours=hours_ago)
        request = self._new_request(number, key, urgency, created_at, units)
        # Vagues épuisées : la tâche planifiée n'envoie aucun SMS pour cette demande.
        request.alert_wave = getattr(settings, 'BLOOD_ALERT_MAX_WAVES', 5)
        for rank in range(1, donated + 1):
            request.units_collected += self._add_donation(request, self._moment(request, 0.8 * rank / donated))
        for rank in range(engaged):
            self._add_engagement(request, on_the_way=rank == 0)

    def _moment(self, request, share):
        """Instant situé à cette part de la durée de la demande (jusqu'à maintenant si elle est ouverte)."""
        end = request.closed_at or self.now
        return to_minute(request.created_at + (end - request.created_at) * share)

    # --- Donneurs --------------------------------------------------------

    def _respond(self, request, status, moment):
        """Réponse d'un donneur qui pouvait donner ce jour-là (None si aucun n'est disponible)."""
        answered = {response.donor_id for response in self.responses if response.blood_request is request}
        donor = self.pool.pick(self.donor_rng, request, moment, answered)
        if donor is None:
            return None
        answered_at = self._moment(request, 0.1)
        response = DonorResponse(
            blood_request=request, donor=donor, status=status, created_at=answered_at, updated_at=moment
        )
        self.responses.append(response)
        return response

    def _add_donation(self, request, moment):
        """Enregistre un don ; retourne le nombre de poches obtenues (0 ou 1)."""
        response = self._respond(request, ResponseStatus.DONATED, moment)
        if response is None:
            return 0
        response.arrived_at = max(response.created_at, moment - timedelta(minutes=30))
        day = timezone.localdate(moment)
        self.donations.append(
            Donation(
                donor=response.donor,
                facility=request.facility,
                donated_on=day,
                blood_request=request,
                response=response,
                recorded_by=self.managers.get(request.facility.pk),
                created_at=moment,
            )
        )
        self.pool.record(response.donor, day)
        return 1

    def _add_engagement(self, request, *, on_the_way):
        response = self._respond(request, ResponseStatus.ACCEPTED, self._moment(request, 0.1))
        if response is None:
            return
        self.pool.engaged.add(response.donor_id)
        if on_the_way:
            response.on_the_way_at = response.updated_at = self.now - timedelta(minutes=10)
            response.eta_at = self.now + timedelta(minutes=25)

    def _add_other_responses(self, request):
        for _ in range(_draw(self.rng, OTHER_RESPONSES)):
            status = _draw(self.rng, OTHER_RESPONSE_STATUSES)
            self._respond(request, status, self._moment(request, 0.1 if status == ResponseStatus.DECLINED else 0.6))

    # --- Commandes de poches ---------------------------------------------

    def _supplier_of(self, requester):
        cnts = self.facilities['cnts']
        return self.facilities['principal'] if requester == cnts else cnts

    def _add_order(
        self, requester, *, units, blood_group, urgency, status, created_at, arrival, note, answer='', request=None
    ):
        order = BloodSupplyOrder(
            requester=requester,
            supplier=self._supplier_of(requester),
            blood_request=request,
            blood_group=blood_group,
            component=Component.RED_CELLS,
            units=units,
            urgency=urgency,
            status=status,
            note=note,
            answer_note=answer,
            created_by=self.managers.get(requester.pk),
            created_at=created_at,
            updated_at=created_at,
        )
        steps = [to_minute(created_at + (arrival - created_at) * share / 3) for share in (1, 2, 3)]
        reached = STAGES_REACHED.get(status, 0)
        for stage, moment in zip(ORDER_STAGES[:reached], steps, strict=False):
            setattr(order, stage, moment)
            order.updated_at = moment
        if status in (OrderStatus.REFUSED, OrderStatus.CANCELLED):
            order.closed_at = order.updated_at = steps[0]
        elif status == OrderStatus.DELIVERED:
            order.closed_at = order.delivered_at
        self.orders.append(order)

    def _add_restocking_order(self, number, key, blood_group, units, urgency, status, hours_ago, circuit_hours, answer):
        requester = self.facilities[key]
        if status in (OrderStatus.REQUESTED, OrderStatus.ACCEPTED):
            units = self._units_in_stock(self._supplier_of(requester), blood_group, units)
        created_at = to_minute(self.now - timedelta(hours=hours_ago))
        self._add_order(
            requester,
            units=units,
            blood_group=blood_group,
            urgency=urgency,
            status=status,
            created_at=created_at,
            arrival=created_at + timedelta(hours=circuit_hours),
            note=with_dossier(RESTOCKING_NOTE, number),
            answer=answer,
        )

    @staticmethod
    def _units_in_stock(supplier, blood_group, wanted):
        """Une commande en attente reste expédiable : pas plus de poches que le stock du fournisseur."""
        available = (
            BloodStock.objects.filter(facility=supplier, blood_group=blood_group, component=Component.RED_CELLS)
            .values_list('units_available', flat=True)
            .first()
        )
        return min(wanted, available) if available else wanted
