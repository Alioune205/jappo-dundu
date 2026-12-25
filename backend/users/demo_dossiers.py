"""
Repérage des lignes créées par le peuplement de démonstration.

- Chaque ligne porte un numéro de dossier à la fin de son texte libre
  (« … · dossier JD-017 »).
- Ses dates tombent à la minute pile. Toute écriture faite dans l'application
  laisse des secondes : une ligne qui en porte a été créée ou modifiée par une
  vraie personne, le peuplement ne l'efface ni ne la modifie.
"""

import re

from django.db import models

from security.roles import Role

from .demo import FACILITY_NAMES
from .models import HealthFacility, UserProfile

DOSSIER_REGEX = r' · dossier JD-([0-9]{3})$'


def with_dossier(text, number):
    return f"{text} · dossier JD-{number:03d}"


def dossier_number(text):
    return int(re.search(DOSSIER_REGEX, text).group(1))


def to_minute(moment):
    return moment.replace(second=0, microsecond=0)


def is_untouched(*rows):
    """Vrai si toutes les dates de ces lignes tombent à la minute pile."""
    return all(
        moment is None or moment == to_minute(moment)
        for row in rows
        for moment in (
            getattr(row, field.attname)
            for field in row._meta.concrete_fields
            if isinstance(field, models.DateTimeField)
        )
    )


def bulk_create_dated(model, rows):
    """``bulk_create`` qui garde les dates choisies pour les champs automatiques."""
    automatic = [
        field.attname
        for field in model._meta.concrete_fields
        if getattr(field, 'auto_now', False) or getattr(field, 'auto_now_add', False)
    ]
    dates = [{name: getattr(row, name) for name in automatic} for row in rows]
    model.objects.bulk_create(rows)
    for row, values in zip(rows, dates, strict=True):
        for name, value in values.items():
            setattr(row, name, value)
    model.objects.bulk_update(rows, automatic)


def spread_days(count, first, last):
    """``count`` anciennetés en jours entre ``first`` et ``last``, plus denses près d'aujourd'hui."""
    return [first + (last - first) * (index / max(1, count - 1)) ** 1.3 for index in range(count)]


def pilot_facilities():
    """Établissements du pilote par clé (``FACILITY_NAMES``)."""
    by_name = {facility.name: facility for facility in HealthFacility.objects.filter(region='dakar')}
    return {key: by_name[name] for key, name in FACILITY_NAMES.items()}


def managers_by_facility(role, usernames):
    """Compte de démonstration tenant ``role`` dans chaque établissement."""
    profiles = UserProfile.objects.filter(
        user__username__in=usernames, user__groups__name=Role(role).value, facility__isnull=False
    ).select_related('user')
    return {profile.facility_id: profile.user for profile in profiles}
