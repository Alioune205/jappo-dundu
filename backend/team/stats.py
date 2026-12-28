"""
Chiffres du tableau de bord de l'équipe. Uniquement des totaux : aucun nom,
aucun identifiant de compte. Les comptes de l'équipe (super administrateurs)
ne sont pas comptés, pour ne pas fausser l'usage réel.
"""

from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.db.models import Case, CharField, Count, Exists, F, Max, Min, OuterRef, Q, Sum, Value, When
from django.db.models.functions import ExtractHour, TruncDate, TruncMonth
from django.utils import timezone

from lits.models import BedReservation
from sang.models import BloodRequest, BloodSupplyOrder, Donation, DonorResponse
from security.roles import Role
from users.models import HealthFacility

from .models import UsageHour
from .usage import online_count

User = get_user_model()

PERIODS = {'7': 7, '30': 30, 'all': None}
# Au-delà, une courbe par jour devient illisible : on passe aux mois.
MAX_DAILY_POINTS = 62
MONTHS_SHOWN = 13

DONOR = Role.DONOR.value
OTHER = 'other'
ACCOUNT_KINDS = (DONOR, Role.BLOOD_MANAGER.value, Role.BED_MANAGER.value, Role.HOSPITAL_STAFF.value, Role.ADMIN.value, OTHER)
# Même priorité que security.roles.ROLE_PRIORITY : un membre du personnel qui donne son sang reste du personnel.
_GROUPS = (Role.HOSPITAL_STAFF, Role.BLOOD_MANAGER, Role.BED_MANAGER, Role.DONOR)


def _kind(user_ref='pk', staff='is_staff'):
    """Rôle principal d'un compte, calculé par la base."""
    def in_group(role):
        return Exists(User.groups.through.objects.filter(user_id=OuterRef(user_ref), group__name=role.value))

    return Case(
        When(**{staff: True}, then=Value(Role.ADMIN.value)),
        *(When(in_group(role), then=Value(role.value)) for role in _GROUPS),
        default=Value(OTHER),
        output_field=CharField(),
    )


def _start_of(day):
    return timezone.make_aware(datetime.combine(day, time.min))


def _as_date(value):
    return timezone.localtime(value).date() if isinstance(value, datetime) else value


def _next_month(day):
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def _calendar(first, last):
    """Jours de ``first`` à ``last``, ou mois si la période est longue."""
    if (last - first).days < MAX_DAILY_POINTS:
        return 'day', [first + timedelta(days=n) for n in range((last - first).days + 1)]
    months, month = [], first.replace(day=1)
    while month <= last:
        months.append(month)
        month = _next_month(month)
    return 'month', months


def _series(unit, dates, **columns):
    return {'unit': unit, 'points': [{'date': d.isoformat(), **{k: v.get(d, 0) for k, v in columns.items()}} for d in dates]}


def _per(unit, queryset, field, value, *, is_date=False):
    """{jour ou mois: valeur} ; les heures sont lues dans le fuseau de Dakar."""
    if unit == 'month':
        bucket = TruncMonth(field)
    else:
        bucket = F(field) if is_date else TruncDate(field)
    rows = queryset.order_by().values(bucket=bucket).annotate(value=value)
    return {_as_date(row['bucket']): row['value'] for row in rows}


def _usage(since):
    usage = UsageHour.objects.filter(user__is_superuser=False)
    if since:
        usage = usage.filter(hour__gte=_start_of(since))
    return usage.annotate(kind=_kind('user_id', 'user__is_staff'))


def _hours(usage):
    hours = [{'hour': h, 'donors': 0, 'staff': 0} for h in range(24)]
    for row in usage.annotate(h=ExtractHour('hour')).values('h', 'kind').annotate(value=Sum('sessions')).order_by():
        hours[row['h']]['donors' if row['kind'] == DONOR else 'staff'] += row['value']
    return hours


def _users(since, today):
    accounts = User.objects.filter(is_superuser=False).annotate(kind=_kind())
    total = accounts.count()
    first = accounts.aggregate(first=Min('date_joined'))['first']
    unit, dates = _calendar(since or (_as_date(first) if first else today), today)
    columns = {}
    for name, group in (('donors', accounts.filter(kind=DONOR)), ('staff', accounts.exclude(kind=DONOR))):
        created = _per(unit, group, 'date_joined', Count('pk'))
        running = sum(count for day, count in created.items() if day < dates[0])
        columns[name] = {}
        for day in dates:
            running += created.get(day, 0)
            columns[name][day] = running
    new = accounts.filter(date_joined__gte=_start_of(since)).count() if since else None
    return {'total': total, 'new': new, 'series': _series(unit, dates, **columns)}


def _activity(since):
    """Actions métier : (nom, domaine, queryset, champ de date)."""
    sources = (
        ('responses', 'blood', DonorResponse.objects.all(), 'created_at'),
        ('requests', 'blood', BloodRequest.objects.all(), 'created_at'),
        ('orders', 'blood', BloodSupplyOrder.objects.all(), 'created_at'),
        # Date du don lui-même, pas de sa saisie.
        ('donations', 'blood', Donation.objects.all(), 'donated_on'),
        ('reservations', 'beds', BedReservation.objects.all(), 'created_at'),
    )
    for name, domain, queryset, field in sources:
        if since:
            queryset = queryset.filter(**{f'{field}__gte': since if field == 'donated_on' else _start_of(since)})
        yield name, domain, queryset, field


def _actions(since, today):
    if since:
        unit, dates = _calendar(since, today)
    else:
        first = today.replace(day=1)
        for _ in range(MONTHS_SHOWN - 1):
            first = (first - timedelta(days=1)).replace(day=1)
        unit, dates = 'month', _calendar(first, today)[1]
    counts, columns = {}, {'blood': defaultdict(int), 'beds': defaultdict(int)}
    for name, domain, queryset, field in _activity(since):
        counts[name] = queryset.count()
        for day, value in _per(unit, queryset, field, Count('pk'), is_date=field == 'donated_on').items():
            columns[domain][day] += value
    return counts, {'total': sum(counts.values()), 'series': _series(unit, dates, **columns)}


def _facilities(usage):
    where = 'user__profile__facility'
    sessions = dict(usage.order_by().values_list(where).annotate(n=Sum('sessions')))
    last = dict(_usage(None).order_by().values_list(where).annotate(at=Max('hour')))
    return [
        {
            'id': facility.pk,
            'name': facility.name,
            'latitude': facility.latitude,
            'longitude': facility.longitude,
            'sessions': sessions.get(facility.pk, 0),
            'last_seen': _as_date(last[facility.pk]).isoformat() if facility.pk in last else None,
        }
        for facility in HealthFacility.objects.filter(is_active=True).only('name', 'latitude', 'longitude')
    ]


def _accounts(usage):
    totals = dict(
        User.objects.filter(is_superuser=False).annotate(kind=_kind()).values_list('kind').annotate(n=Count('pk')).order_by()
    )
    active = dict(usage.values_list('kind').annotate(n=Count('user', distinct=True)).order_by())
    return [{'role': kind, 'total': totals[kind], 'active': active.get(kind, 0)} for kind in ACCOUNT_KINDS if totals.get(kind)]


def dashboard(period):
    """Tout le tableau de bord pour une période de ``PERIODS``."""
    today: date = timezone.localdate()
    days = PERIODS[period]
    since = today - timedelta(days=days - 1) if days else None

    usage = _usage(since)
    first = UsageHour.objects.filter(user__is_superuser=False).aggregate(first=Min('hour'))['first']
    measured_since = _as_date(first) if first else today
    unit, dates = _calendar(max(since or measured_since, measured_since), today)
    donors, staff = usage.filter(kind=DONOR), usage.exclude(kind=DONOR)
    people, visits = Count('user', distinct=True), Sum('sessions')

    users = _users(since, today)
    counts, actions = _actions(since, today)
    requests = BloodRequest.objects.filter(created_at__gte=_start_of(since)) if since else BloodRequest.objects.all()
    status = BloodRequest.Status
    return {
        'period': period,
        'generated_at': timezone.now(),
        'measured_since': measured_since,
        'online': online_count(),
        'hours': _hours(usage),
        'users': users,
        'active': {
            'total': usage.aggregate(n=people)['n'],
            'series': _series(unit, dates, donors=_per(unit, donors, 'hour', people), staff=_per(unit, staff, 'hour', people)),
        },
        'sessions': {
            'total': usage.aggregate(n=visits)['n'] or 0,
            'series': _series(unit, dates, donors=_per(unit, donors, 'hour', visits), staff=_per(unit, staff, 'hour', visits)),
        },
        'actions': actions,
        'activity': {**counts, 'signups': users['total'] if users['new'] is None else users['new']},
        'requests': requests.aggregate(
            fulfilled=Count('pk', filter=Q(status=status.FULFILLED)),
            open=Count('pk', filter=Q(status=status.OPEN)),
            cancelled=Count('pk', filter=Q(status=status.CANCELLED)),
        ),
        'facilities': _facilities(usage),
        'accounts': _accounts(usage),
    }
