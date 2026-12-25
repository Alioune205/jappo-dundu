"""
Activité de démonstration du module Lits : réservations des 90 derniers jours
et chiffres des services confirmés récemment (voir users/demo_activity.py).

Écritures en masse, sans passer par ``lits.services`` : aucune diffusion
temps réel. Les services mis à jour par une personne gardent leurs chiffres.
"""

import random
from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone

from security.roles import Role
from users.demo import DEMO_ACCOUNTS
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

from .models import BedCapacity, BedReservation

Category = BedCapacity.Category
Status = BedReservation.Status

SEED = 2027
FIRST_DOSSIER = 201
HISTORY_DAYS = (1.5, 88)
PAST_STATUSES = [Status.FULFILLED] * 24 + [Status.EXPIRED] * 6 + [Status.CANCELLED] * 6
HOLD_MINUTES = (45, 60, 90, 120)
CONFIRMED_MINUTES_AGO = (4, 170)
DISCHARGE_SHARE = 0.1
MIN_FREE_BEDS = 2

# (établissement, service, réservé il y a N minutes, durée de blocage en minutes)
ACTIVE_RESERVATIONS = (
    ('principal', Category.EMERGENCY, 12, 180),
    ('fann', Category.INTERNAL_MEDICINE, 25, 240),
    ('dalal_jamm', Category.MATERNITY, 38, 210),
    ('idrissa_pouye', Category.SURGERY, 50, 240),
)

ORIGINS = ("Centre de santé Gaspard Kamara", "Centre de santé de Rufisque", "Centre de santé Nabil Choucair", "SAMU")
REASONS = {
    Category.EMERGENCY: ("accident de la route", "douleur thoracique", "détresse respiratoire"),
    Category.INTENSIVE_CARE: ("surveillance après réanimation", "choc septique", "paludisme grave"),
    Category.SURGERY: ("appendicite à opérer", "fracture du fémur", "occlusion intestinale"),
    Category.INTERNAL_MEDICINE: ("anémie sévère", "décompensation diabétique", "pneumonie"),
    Category.MATERNITY: ("grossesse à risque", "prééclampsie", "travail prolongé"),
    Category.PEDIATRICS: ("bronchiolite", "déshydratation aiguë", "crise drépanocytaire"),
}
CANCEL_REASONS = (
    "Transfert annulé par le service d'origine",
    "Patient orienté vers un autre hôpital",
    "Patient pris en charge sur place",
)


def seed_bed_activity(log=print):
    now = to_minute(timezone.now())
    rng = random.Random(SEED)
    kept = _clear_previous()
    _sync_reserved_beds()
    _confirm_capacities(rng, now)

    managers = managers_by_facility(Role.BED_MANAGER, [username for username, _ in DEMO_ACCOUNTS])
    rows = [*_past_reservations(rng, now, managers), *_active_reservations(rng, now, managers)]
    rows = [row for row in rows if dossier_number(row.reference) not in kept]
    bulk_create_dated(BedReservation, rows)
    _sync_reserved_beds()

    active = sum(row.is_active for row in rows)
    log(f"   {len(rows)} réservation(s) de lits, dont {active} en cours ({len(kept)} conservée(s)).")


def _clear_previous():
    """Retire les réservations du peuplement ; retourne les dossiers repris par une personne."""
    kept, removable = set(), []
    for reservation in BedReservation.objects.filter(reference__regex=DOSSIER_REGEX):
        # Échéance passée : clôture automatique, pas une action du personnel.
        expired_alone = reservation.status == Status.EXPIRED and reservation.closed_by_id is None
        if expired_alone or is_untouched(reservation):
            removable.append(reservation.pk)
        else:
            kept.add(dossier_number(reservation.reference))
    BedReservation.objects.filter(pk__in=removable).delete()
    return kept


def _sync_reserved_beds():
    capacities = list(
        BedCapacity.objects.annotate(active=Count('reservations', filter=Q(reservations__status=Status.ACTIVE)))
    )
    for capacity in capacities:
        capacity.reserved_beds = capacity.active
    BedCapacity.objects.bulk_update(capacities, ['reserved_beds'])


def _confirm_capacities(rng, now):
    """Chiffres confirmés il y a quelques minutes à quelques heures."""
    capacities = list(BedCapacity.objects.filter(facility__in=pilot_facilities().values()).order_by('pk'))
    for capacity in capacities:
        confirmed_at = now - timedelta(minutes=rng.randint(*CONFIRMED_MINUTES_AGO))
        if capacity.updated_by_id is None:
            capacity.confirmed_at = confirmed_at
            capacity.expected_discharges = round(capacity.occupied_beds * DISCHARGE_SHARE)
        else:
            capacity.confirmed_at = max(capacity.confirmed_at, confirmed_at)
    BedCapacity.objects.bulk_update(capacities, ['confirmed_at', 'expected_discharges'])


def _reservation(rng, capacity, number, created_at, hold_minutes, managers):
    text = f"{rng.choice(ORIGINS)}, {rng.choice(REASONS[capacity.category])}"
    return BedReservation(
        capacity=capacity,
        reference=with_dossier(text, number),
        created_at=created_at,
        expires_at=created_at + timedelta(minutes=hold_minutes),
        created_by=managers.get(capacity.facility_id),
    )


def _past_reservations(rng, now, managers):
    capacities = list(
        BedCapacity.objects.filter(facility__in=pilot_facilities().values(), category__in=REASONS).order_by('pk')
    )
    statuses = rng.sample(PAST_STATUSES, len(PAST_STATUSES))
    ages = spread_days(len(statuses), *HISTORY_DAYS)
    rows = []
    for number, (status, age) in enumerate(zip(statuses, ages, strict=True), start=FIRST_DOSSIER):
        hold = rng.choice(HOLD_MINUTES)
        created_at = to_minute(now - timedelta(days=age))
        row = _reservation(rng, rng.choice(capacities), number, created_at, hold, managers)
        row.status = status
        if status == Status.EXPIRED:
            row.closed_at = row.expires_at
            row.closing_reason = "Délai de réservation écoulé"
        else:
            row.closed_at = created_at + timedelta(minutes=rng.randint(10, hold - 5))
            row.closed_by = row.created_by
            row.closing_reason = "Patient admis" if status == Status.FULFILLED else rng.choice(CANCEL_REASONS)
        rows.append(row)
    return rows


def _active_reservations(rng, now, managers):
    facilities = pilot_facilities()
    rows = []
    first = FIRST_DOSSIER + len(PAST_STATUSES)
    for number, (key, category, minutes_ago, hold) in enumerate(ACTIVE_RESERVATIONS, start=first):
        capacity = BedCapacity.objects.filter(facility=facilities[key], category=category).first()
        if capacity is None or capacity.available_beds < MIN_FREE_BEDS:
            continue
        created_at = now - timedelta(minutes=minutes_ago)
        rows.append(_reservation(rng, capacity, number, created_at, hold, managers))
    return rows
