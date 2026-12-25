"""
Lecture des prévisions pour les écrans : une réserve = un groupe dans une banque.

Une prévision par jour et par réserve, c'est plusieurs centaines de lignes : on ne les
compte ni ne les affiche telles quelles. Chaque réserve prend le niveau de son plus
mauvais jour sur l'horizon, avec la date à laquelle il est atteint.

Auteur : El Hadji Massogui Diop
"""

from collections import Counter
from datetime import timedelta

from django.db.models import Max
from django.utils import timezone

from ml.constants import BLOOD_GROUP_CODES
from ml.models import BloodStockRecord, PredictionResult

from . import risk

HORIZON_DAYS = 7
_SEVERITY = {risk.CRITICAL: 0, risk.WARNING: 1, risk.NORMAL: 2}


def _upcoming(scope, today):
    return PredictionResult.objects.filter(
        scope, prediction_date__gt=today, prediction_date__lte=today + timedelta(days=HORIZON_DAYS)
    )


def count_reserves(scope, today=None):
    """Nombre de réserves par région et par niveau : ``{région: Counter({niveau: n})}``."""
    today = today or timezone.localdate()
    worst = {}
    rows = _upcoming(scope, today).values_list('region', 'center_name', 'blood_group', 'risk_level').distinct()
    for region, center, group, level in rows:
        key = (region, center, group)
        if key not in worst or _SEVERITY[level] < _SEVERITY[worst[key]]:
            worst[key] = level
    counts = {}
    for (region, _, _), level in worst.items():
        counts.setdefault(region, Counter())[level] += 1
    return counts


def _reserve(group, days):
    """Résumé d'une réserve à partir de ses prévisions quotidiennes, triées par date."""
    level = min((day['risk_level'] for day in days), key=_SEVERITY.__getitem__)
    lowest = min((day['days_of_supply'] for day in days if day['days_of_supply'] is not None), default=None)
    return {
        'blood_group': group,
        'risk_level': level,
        # Premier jour où le niveau est atteint ; sans objet pour une réserve stable.
        'risk_date': None if level == risk.NORMAL else next(d['prediction_date'] for d in days if d['risk_level'] == level),
        'lowest_days_of_supply': lowest,
        'units_to_order': max(day['units_to_order'] for day in days),
        'days': [
            {
                'date': day['prediction_date'],
                'units': day['predicted_units'],
                'days_of_supply': day['days_of_supply'],
                'risk_level': day['risk_level'],
            }
            for day in days
        ],
    }


def forecast_outlook(scope, today=None):
    """Prévisions des ``HORIZON_DAYS`` prochains jours, par banque puis par groupe sanguin."""
    today = today or timezone.localdate()
    predictions = _upcoming(scope, today)
    series = {}
    for row in predictions.order_by('prediction_date').values(
        'center_name', 'blood_group', 'prediction_date', 'predicted_units', 'days_of_supply', 'units_to_order', 'risk_level'
    ):
        series.setdefault(row['center_name'], {}).setdefault(row['blood_group'], []).append(row)

    critical_days, warning_days = risk.thresholds()
    return {
        'updated_at': predictions.aggregate(last=Max('created_at'))['last'],
        'horizon_days': HORIZON_DAYS,
        'critical_days': critical_days,
        'warning_days': warning_days,
        # Historique simulé : l'écran le dit, les chiffres ne valent pas pour le terrain.
        'simulated': BloodStockRecord.objects.filter(scope, source=BloodStockRecord.Source.SYNTHETIC).exists(),
        'banks': [
            {
                'name': name,
                'reserves': [_reserve(group, groups[group]) for group in BLOOD_GROUP_CODES if group in groups],
            }
            for name, groups in sorted(series.items())
        ],
    }
