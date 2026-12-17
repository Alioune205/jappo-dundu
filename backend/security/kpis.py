"""
Indicateurs de pilotage du réseau, avec leurs objectifs.

Chaque indicateur porte sa valeur, son objectif et son état (``ok``,
``warning``, ``critical``, ou ``no_data``) : le tableau de bord et le rapport
hebdomadaire disent d'un coup d'œil ce qui va et ce qui ne va pas. Les
objectifs sont réglables (``KPI_TARGETS``) et à valider avec le ministère.
"""

from datetime import timedelta

from django.conf import settings
from django.utils import timezone

# Indicateurs du périmètre actuel : le sang et les lits. Les délais
# d'intervention des ambulances reviendront avec le module de coordination
# des ambulances, prévu en perspective.
DEFAULT_TARGETS = {
    # (objectif, seuil d'alerte, sens) : 'max' = plus petit est mieux.
    'blood_fulfilled_rate': (0.9, 0.7, 'min'),
    'bed_freshness_rate': (0.9, 0.7, 'min'),
    'escalated_alerts': (0, 3, 'max'),
}

LABELS = {
    'blood_fulfilled_rate': "Demandes de sang satisfaites",
    'bed_freshness_rate': "Services de lits à jour",
    'escalated_alerts': "Alertes critiques relancées par SMS",
}

UNITS = {
    'blood_fulfilled_rate': '%',
    'bed_freshness_rate': '%',
    'escalated_alerts': '',
}


def _status(key, value):
    if value is None:
        return 'no_data'
    target, alert, direction = getattr(settings, 'KPI_TARGETS', {}).get(key, DEFAULT_TARGETS[key])
    if direction == 'max':
        return 'ok' if value <= target else 'warning' if value <= alert else 'critical'
    return 'ok' if value >= target else 'warning' if value >= alert else 'critical'


def network_kpis(*, days=7, region=None, now=None):
    """Indicateurs sur les ``days`` derniers jours (``region`` : une région seulement)."""
    from lits.models import BedCapacity, BedReservation, freshness_of
    from realtime.models import CriticalAlert
    from sang.models import BloodRequest

    now = now or timezone.now()
    since = now - timedelta(days=days)

    reservations = BedReservation.objects.filter(created_at__gte=since)
    requests = BloodRequest.objects.filter(created_at__gte=since, status__in=['fulfilled', 'cancelled'])
    capacities = BedCapacity.objects.filter(facility__is_active=True)
    alerts = CriticalAlert.objects.filter(created_at__gte=since)
    if region:
        reservations = reservations.filter(capacity__facility__region=region)
        requests = requests.filter(facility__region=region)
        capacities = capacities.filter(facility__region=region)
        alerts = alerts.filter(region=region)

    closed = requests.count()
    fulfilled = requests.filter(status='fulfilled').count()
    services = list(capacities.values_list('confirmed_at', flat=True))

    values = {
        'blood_fulfilled_rate': round(fulfilled / closed, 3) if closed else None,
        'bed_freshness_rate': round(sum(freshness_of(c, now) == 'fresh' for c in services) / len(services), 3)
        if services
        else None,
        'escalated_alerts': alerts.filter(escalation_level__gt=0).count(),
    }
    targets = getattr(settings, 'KPI_TARGETS', {})
    return {
        'days': days,
        'region': region,
        'generated_at': now,
        'volumes': {
            'blood_requests_closed': closed,
            'blood_units_collected': sum(requests.values_list('units_collected', flat=True)),
            'bed_reservations': reservations.count(),
            'bed_reservations_fulfilled': reservations.filter(status='fulfilled').count(),
        },
        'indicators': [
            {
                'key': key,
                'label': LABELS[key],
                'value': value,
                'unit': UNITS[key],
                'target': targets.get(key, DEFAULT_TARGETS[key])[0],
                'status': _status(key, value),
            }
            for key, value in values.items()
        ],
    }
