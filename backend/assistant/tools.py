"""
Outils de données de l'assistant : lectures seules, agrégées, dans le
périmètre de l'utilisateur.

Règles (dossier technique de l'assistant, v1.1, § 9) :
- chaque outil réutilise les filtres de droits de l'API (``scope_to_facility``,
  ``stock_scope``, visibilité des missions…) : l'assistant ne voit jamais plus
  que le tableau de bord ;
- aucun nom de patient, de donneur ni de téléphone n'en sort : des comptages et
  des données d'établissements ;
- tous les calculs (totaux, taux, médianes) sont faits ici, jamais par un
  modèle de langage ;
- chaque résultat porte sa source et la date de ses données.
"""

from dataclasses import dataclass, field
from datetime import timedelta
from statistics import median

from django.utils import timezone

from ambulances.models import Ambulance, Mission
from ambulances.views import MissionViewSet, service_of
from lits.models import BedCapacity, freshness_of
from lits.services import TENSION_LEVELS, tension_of
from ml.constants import REGION_LABELS
from ml.models import PredictionResult
from ml.views import stock_scope
from sang.models import BloodRequest, BloodStock, Donor
from security.roles import DOMAIN_ROLES, Domain, Role, manages, user_has_role
from users.models import CAPABILITY_LABELS, HealthFacility
from users.permissions import in_scope, is_admin, regional_scope, scope_to_facility, user_facility

MAX_ROWS = 8
STOCK_STALE_HOURS = 24
GROUP_ORDER = ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')


@dataclass
class Access:
    """Ce que l'utilisateur peut consulter, et à quelle échelle."""

    user: object
    beds: bool
    blood: bool
    fleet: bool
    admin: bool
    scope_label: str = "national"

    @classmethod
    def of(cls, user):
        admin = is_admin(user)
        beds = user_has_role(user, *DOMAIN_ROLES[Domain.BEDS], Role.AMBULANCE_MANAGER, Role.AMBULANCE_DRIVER)
        own = user_facility(user)
        label = "national" if admin else (own.name if own else "votre compte")
        return cls(user, beds, manages(user, Domain.BLOOD), manages(user, Domain.AMBULANCES), admin, label)

    def allows(self, domain):
        return {'beds': self.beds, 'blood': self.blood, 'fleet': self.fleet}.get(domain, True)


@dataclass
class ToolResult:
    tool: str
    label: str
    updated_at: object = None
    facts: dict = field(default_factory=dict)
    rows: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)
    empty: bool = False
    scope: str = ''


def _blood_scope_label(access):
    if access.admin:
        return "national"
    own = user_facility(access.user)
    if own is None:
        return "votre compte"
    region = regional_scope(access.user, Domain.BLOOD, own)
    return f"région {REGION_LABELS.get(region, region)}" if region else own.name


# ------------------------------------------------------------------- lits


def beds(access, *, region=None, facility=None, category=None):
    queryset = BedCapacity.objects.filter(facility__is_active=True).select_related('facility')
    if region:
        queryset = queryset.filter(facility__region=region)
    if facility:
        queryset = queryset.filter(facility=facility)
    if category:
        queryset = queryset.filter(category=category)
    capacities = list(queryset)
    result = ToolResult('beds', "Lits · capacités déclarées", scope=_where(region, facility))
    if not capacities:
        result.empty = True
        return result

    total = sum(c.total_beds for c in capacities)
    available = sum(c.available_beds for c in capacities)
    occupied = sum(c.occupied_beds for c in capacities)
    stale = [c for c in capacities if freshness_of(c.confirmed_at) == 'stale']
    by_facility = {}
    for capacity in capacities:
        by_facility.setdefault(capacity.facility, []).append(capacity)
    facilities = []
    for fac, rows in by_facility.items():
        level = tension_of(rows)['level']
        f_total = sum(r.total_beds for r in rows)
        f_free = sum(r.available_beds for r in rows)
        facilities.append({
            'facility': fac.name,
            'region': fac.get_region_display(),
            'available': f_free,
            'total': f_total,
            'rate': round((f_total - f_free) / f_total, 3) if f_total else 0,
            'tension': level,
        })
    facilities.sort(key=lambda r: (-r['tension'], -r['rate']))
    services = sorted(
        (
            {
                'facility': c.facility.name,
                'service': c.get_category_display(),
                'available': c.available_beds,
                'total': c.total_beds,
                'rate': round((c.total_beds - c.available_beds) / c.total_beds, 3) if c.total_beds else 0,
                'vital': c.category in BedCapacity.CRITICAL_CATEGORIES,
                'stale': freshness_of(c.confirmed_at) == 'stale',
            }
            for c in capacities
        ),
        key=lambda r: (-r['rate'], r['available']),
    )
    full_vital = [s for s in services if s['vital'] and s['available'] == 0]
    result.facts = {
        'total': total,
        'available': available,
        'occupied': occupied,
        'rate': round((total - available) / total, 3) if total else 0,
        'facilities': len(by_facility),
        'saturated_facilities': sum(1 for f in facilities if f['tension'] >= 4),
        'strained_facilities': sum(1 for f in facilities if f['tension'] >= 3),
        'full_vital_services': len(full_vital),
        'stale_services': len(stale),
    }
    result.rows = facilities[:MAX_ROWS]
    result.extra = {'services': services[:MAX_ROWS], 'full_vital': full_vital[:MAX_ROWS]}
    # Dernière confirmation reçue ; les services périmés sont comptés à part (stale_services).
    result.updated_at = max(c.confirmed_at for c in capacities)
    return result


def _where(region, facility):
    if facility:
        return facility.name
    if region:
        return f"région {REGION_LABELS.get(region, region)}"
    return "national"


# ------------------------------------------------------------------- sang


def blood_stock(access, *, group=None, region=None, facility=None, component='red_cells'):
    queryset = scope_to_facility(BloodStock.objects.select_related('facility'), access.user, Domain.BLOOD)
    queryset = queryset.filter(component=component)
    if region:
        queryset = queryset.filter(facility__region=region)
    if facility:
        queryset = queryset.filter(facility=facility)
    lines = list(queryset)
    result = ToolResult('blood_stock', "Sang · stocks des centres", scope=_where(region, facility) if (region or facility) else _blood_scope_label(access))
    if group:
        lines_group = [line for line in lines if line.blood_group == group]
    else:
        lines_group = lines
    if not lines_group:
        result.empty = True
        return result
    per_group = {}
    for line in lines:
        per_group[line.blood_group] = per_group.get(line.blood_group, 0) + line.units_available
    stale_cut = timezone.now() - timedelta(hours=STOCK_STALE_HOURS)
    per_facility = {}
    for line in lines_group:
        row = per_facility.setdefault(line.facility.name, {'facility': line.facility.name, 'units': 0, 'stale': False})
        row['units'] += line.units_available
        row['stale'] = row['stale'] or line.updated_at < stale_cut
    ruptures = sorted({(line.facility.name, line.blood_group) for line in lines_group if line.units_available == 0})
    result.facts = {
        'units': sum(line.units_available for line in lines_group),
        'expiring': sum(line.units_expiring_soon for line in lines_group),
        'ruptures': len(ruptures),
        'centers': len(per_facility),
        'stale_centers': sum(1 for r in per_facility.values() if r['stale']),
    }
    result.rows = [{'group': g, 'units': per_group.get(g, 0)} for g in GROUP_ORDER if not group or g == group]
    result.extra = {
        'ruptures': [{'facility': f, 'group': g} for f, g in ruptures][:MAX_ROWS],
        'facilities': sorted(per_facility.values(), key=lambda r: r['units'])[:MAX_ROWS],
        'group': group,
    }
    result.updated_at = min(line.updated_at for line in lines_group)
    return result


def blood_requests(access, *, group=None, region=None, facility=None):
    queryset = scope_to_facility(
        BloodRequest.objects.select_related('facility').filter(status=BloodRequest.Status.OPEN),
        access.user,
        Domain.BLOOD,
    )
    if group:
        queryset = queryset.filter(blood_group=group)
    if region:
        queryset = queryset.filter(facility__region=region)
    if facility:
        queryset = queryset.filter(facility=facility)
    requests = list(queryset.order_by('created_at'))
    result = ToolResult('blood_requests', "Sang · demandes ouvertes", scope=_where(region, facility) if (region or facility) else _blood_scope_label(access))
    result.updated_at = timezone.now()  # lecture directe de la base : à l'instant
    order = {'critical': 0, 'urgent': 1, 'normal': 2}
    requests.sort(key=lambda r: (order.get(r.urgency, 3), r.created_at))
    result.facts = {
        'open': len(requests),
        'critical': sum(1 for r in requests if r.urgency == 'critical'),
        'urgent': sum(1 for r in requests if r.urgency == 'urgent'),
        'units_missing': sum(r.units_remaining for r in requests),
    }
    now = timezone.now()
    result.rows = [
        {
            'group': r.blood_group,
            'facility': r.facility.name,
            'units': r.units_remaining,
            'urgency': r.urgency,
            'urgency_label': {'critical': "Vitale", 'urgent': "Urgente", 'normal': "Normale"}.get(r.urgency, r.urgency),
            'age_hours': round((now - r.created_at).total_seconds() / 3600, 1),
        }
        for r in requests[:MAX_ROWS]
    ]
    result.empty = not requests
    return result


def forecast(access, *, group=None, region=None, days=7):
    today = timezone.localdate()
    queryset = PredictionResult.objects.filter(
        stock_scope(access.user), prediction_date__gt=today, prediction_date__lte=today + timedelta(days=days)
    )
    if group:
        queryset = queryset.filter(blood_group=group)
    if region:
        queryset = queryset.filter(region=region)
    predictions = list(queryset.values('region', 'blood_group', 'center_name', 'risk_level', 'prediction_date', 'created_at'))
    result = ToolResult('forecast', f"Prévisions · pénuries à {days} jours", scope=_where(region, None) if region else _blood_scope_label(access))
    if not predictions:
        result.empty = True
        return result
    critical = {}
    warning = set()
    for p in predictions:
        key = (p['region'], p['blood_group'])
        if p['risk_level'] == 'CRITICAL':
            first = critical.get(key)
            critical[key] = min(first, p['prediction_date']) if first else p['prediction_date']
        elif p['risk_level'] == 'WARNING':
            warning.add(key)
    rows = sorted(
        ({'region': REGION_LABELS.get(r, r), 'group': g, 'first_day': d.isoformat(), 'in_days': (d - today).days}
         for (r, g), d in critical.items()),
        key=lambda row: (row['in_days'], row['region']),
    )
    result.facts = {
        'critical_pairs': len(critical),
        'warning_pairs': len(warning - set(critical)),
        'regions_critical': len({r for r, _ in critical}),
        'horizon_days': days,
    }
    result.rows = rows[:MAX_ROWS]
    result.updated_at = max(p['created_at'] for p in predictions)
    return result


def donors(access, *, group=None, region=None):
    """Donneurs éligibles aujourd'hui (comptages seulement, aucun nom)."""
    queryset = Donor.objects.eligible()
    if not access.admin:
        own = user_facility(access.user)
        if own is None:
            return ToolResult('donors', "Sang · donneurs éligibles", empty=True)
        region = region or own.region
    if region:
        queryset = queryset.filter(user__profile__region=region)
    counts = {}
    for blood_group in queryset.values_list('blood_group', flat=True):
        counts[blood_group] = counts.get(blood_group, 0) + 1
    result = ToolResult('donors', "Sang · donneurs éligibles", updated_at=timezone.now(), scope=_where(region, None))
    total = sum(counts.values())
    result.facts = {'eligible': counts.get(group, 0) if group else total}
    result.rows = [{'group': g, 'eligible': counts.get(g, 0)} for g in GROUP_ORDER if not group or g == group]
    result.extra = {'group': group}
    result.empty = total == 0
    return result


# -------------------------------------------------------------- ambulances


def fleet(access, *, region=None):
    vehicles = Ambulance.objects.select_related('facility')
    service = service_of(access.user)
    if service is not None:
        vehicles = vehicles.filter(facility=service)
    if region:
        vehicles = vehicles.filter(facility__region=region)
    vehicles = list(vehicles)
    missions = Mission.objects.filter(MissionViewSet._visible_missions(access.user)).exclude(
        status__in=Mission.FINAL_STATUSES
    )
    if region:
        missions = missions.filter(region=region)
    missions = list(missions.select_related('ambulance').order_by('created_at'))
    now = timezone.now()
    pending = [m for m in missions if m.status == Mission.Status.PENDING]
    result = ToolResult(
        'fleet', "SAMU · flotte et missions en cours", updated_at=now,
        scope=_where(region, None) if region else (service.name if service else "national"),
    )
    by_status = {s: sum(1 for v in vehicles if v.status == s) for s in Ambulance.Status.values}
    result.facts = {
        'vehicles': len(vehicles),
        'available': by_status.get('available', 0),
        'on_mission': by_status.get('on_mission', 0),
        'out_of_service': by_status.get('out_of_service', 0),
        'active_missions': len(missions),
        'pending': len(pending),
        'oldest_pending_minutes': round((now - pending[0].created_at).total_seconds() / 60) if pending else 0,
        'uncrewed_available': sum(1 for v in vehicles if v.status == 'available' and v.driver_id is None),
    }
    status_label = dict(Mission.Status.choices)
    result.rows = [
        {
            'mission': m.pk,
            'priority': m.priority,
            'description': m.description,
            'region': m.get_region_display(),
            'status': status_label.get(m.status, m.status),
            'vehicle': m.ambulance.plate_number if m.ambulance else None,
            'minutes': round((now - m.created_at).total_seconds() / 60),
        }
        for m in missions[:MAX_ROWS]
    ]
    per_region = {}
    for v in vehicles:
        row = per_region.setdefault(v.facility.get_region_display(), {'region': v.facility.get_region_display(), 'available': 0, 'total': 0})
        row['total'] += 1
        row['available'] += v.status == 'available'
    result.extra = {'regions': sorted(per_region.values(), key=lambda r: (r['available'], r['region']))}
    result.empty = not vehicles and not missions
    return result


def mission_stats(access, *, region=None, days=30):
    since = timezone.now() - timedelta(days=days)
    missions = Mission.objects.filter(MissionViewSet._visible_missions(access.user), created_at__gte=since)
    if region:
        missions = missions.filter(region=region)
    rows = list(missions.values('status', 'priority', 'created_at', 'on_site_at', 'region'))
    result = ToolResult('mission_stats', f"SAMU · missions des {days} derniers jours", updated_at=timezone.now(),
                        scope=_where(region, None) if region else "votre périmètre" if not access.admin else "national")
    if not rows:
        result.empty = True
        return result
    delays = [(r['on_site_at'] - r['created_at']).total_seconds() / 60 for r in rows if r['on_site_at']]
    critical_delays = [
        (r['on_site_at'] - r['created_at']).total_seconds() / 60 for r in rows if r['on_site_at'] and r['priority'] == 'critical'
    ]
    result.facts = {
        'days': days,
        'missions': len(rows),
        'completed': sum(1 for r in rows if r['status'] == 'completed'),
        'cancelled': sum(1 for r in rows if r['status'] == 'cancelled'),
        'critical': sum(1 for r in rows if r['priority'] == 'critical'),
        'median_response': round(median(delays)) if delays else 0,
        'median_response_critical': round(median(critical_delays)) if critical_delays else 0,
    }
    per_region = {}
    for r in rows:
        per_region.setdefault(r['region'], []).append(r)
    result.rows = sorted(
        (
            {
                'region': REGION_LABELS.get(region_code, region_code),
                'missions': len(items),
                'median_response': round(median(d)) if (d := [(i['on_site_at'] - i['created_at']).total_seconds() / 60 for i in items if i['on_site_at']]) else None,
            }
            for region_code, items in per_region.items()
        ),
        key=lambda row: -row['missions'],
    )[:MAX_ROWS]
    return result


# ---------------------------------------------------------- établissements


def facility_info(access, *, facility):
    result = ToolResult('facility', "Établissements · annuaire", updated_at=facility.updated_at, scope=facility.name)
    result.facts = {}
    result.extra = {
        'name': facility.name,
        'type': facility.get_facility_type_display(),
        'city': facility.city,
        'region': facility.get_region_display(),
        'phone': facility.on_call_phone or facility.phone_number or '',
        'capabilities': [CAPABILITY_LABELS.get(c, c) for c in (facility.capabilities or [])],
    }
    if access.beds:
        capacities = list(facility.bed_capacities.all())
        if capacities:
            level = tension_of(capacities)['level']
            result.facts.update(
                total=sum(c.total_beds for c in capacities),
                available=sum(c.available_beds for c in capacities),
                tension=level,
            )
            result.extra['tension_label'] = TENSION_LEVELS[level][0]
            result.rows = [
                {'service': c.get_category_display(), 'available': c.available_beds, 'total': c.total_beds,
                 'stale': freshness_of(c.confirmed_at) == 'stale'}
                for c in capacities
            ]
            result.updated_at = min(c.confirmed_at for c in capacities)
    if access.blood and in_scope(access.user, Domain.BLOOD, facility):
        units = sum(facility.blood_stocks.filter(component='red_cells').values_list('units_available', flat=True))
        if units:
            result.facts['blood_units'] = units
    if access.fleet:
        service = service_of(access.user)
        if service is None or service.pk == facility.pk:
            vehicles = facility.ambulances.all()
            if vehicles.exists():
                result.facts['vehicles'] = vehicles.count()
                result.facts['vehicles_available'] = vehicles.filter(status='available').count()
    return result


def resolve_facilities():
    """Établissements actifs (pour la reconnaissance des noms dans les questions)."""
    return list(HealthFacility.objects.filter(is_active=True).only('id', 'name', 'city', 'region', 'facility_type'))


__all__ = [
    'Access', 'ToolResult', 'beds', 'blood_stock', 'blood_requests', 'forecast', 'donors', 'fleet',
    'mission_stats', 'facility_info', 'resolve_facilities',
]
