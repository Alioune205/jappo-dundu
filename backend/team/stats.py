"""
Chiffres du tableau de bord de l'équipe. Uniquement des totaux : aucun nom,
aucun identifiant de compte. Les comptes de l'équipe (super administrateurs)
ne sont pas comptés, pour ne pas fausser l'usage réel.

Chaque mesure vient avec la période d'avant, mais seulement si celle-ci a été
mesurée en entier : sinon ``change`` et ``previous`` valent ``None``.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from functools import reduce
from operator import or_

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


def _per(unit, queryset, field, value, *, is_date=False):
    """{jour ou mois: valeur} ; les heures sont lues dans le fuseau de Dakar."""
    if unit == 'month':
        bucket = TruncMonth(field)
    else:
        bucket = F(field) if is_date else TruncDate(field)
    rows = queryset.order_by().values(bucket=bucket).annotate(value=value)
    return {_as_date(row['bucket']): row['value'] for row in rows}


@dataclass(frozen=True)
class Span:
    """Période demandée, précédée d'une période de même longueur (sauf « all »)."""

    today: date
    days: int | None

    @property
    def since(self):
        return self.today - timedelta(days=self.days - 1) if self.days else None

    @property
    def before(self):
        return self.since - timedelta(days=self.days) if self.days else None

    def metric(self, unit, dates, values, *, parts=None, total=None, old_total=None, comparable=True):
        """
        Une mesure et sa courbe. ``values`` : {jour ou mois: valeur}, période d'avant comprise.
        Sans ``total``, les totaux sont la somme des valeurs.
        """
        comparable = comparable and self.days is not None
        if total is None:
            total = sum(n for day, n in values.items() if not self.since or day >= self.since)
            if comparable:
                old_total = sum(n for day, n in values.items() if self.before <= day < self.since)
        return {
            'total': total,
            'change': total - old_total if comparable else None,
            'unit': unit,
            'points': [
                {'date': day.isoformat(), 'value': values.get(day, 0), **({'parts': [part.get(day, 0) for part in parts]} if parts else {})}
                for day in dates
            ],
            'previous': [values.get(day - timedelta(days=self.days), 0) for day in dates] if comparable else None,
        }


def _usage(since=None, facility=None):
    usage = UsageHour.objects.filter(user__is_superuser=False)
    if since:
        usage = usage.filter(hour__gte=_start_of(since))
    if facility:
        usage = usage.filter(user__profile__facility=facility)
    return usage.annotate(kind=_kind('user_id', 'user__is_staff'))


def _accounts(facility=None):
    accounts = User.objects.filter(is_superuser=False)
    if facility:
        accounts = accounts.filter(profile__facility=facility)
    return accounts.annotate(kind=_kind())


def _hours(usage):
    hours = [{'hour': h, 'value': 0, 'parts': [0, 0]} for h in range(24)]
    for row in usage.annotate(h=ExtractHour('hour')).values('h', 'kind').annotate(value=Sum('sessions')).order_by():
        hours[row['h']]['value'] += row['value']
        hours[row['h']]['parts'][0 if row['kind'] == DONOR else 1] += row['value']
    return hours


def _use(span, facility):
    """Comptes actifs et sessions, mesurés depuis la première heure enregistrée."""
    first = UsageHour.objects.filter(user__is_superuser=False).aggregate(first=Min('hour'))['first']
    measured_since = _as_date(first) if first else span.today
    # Le premier jour a pu être mesuré en partie : il ne sert pas de comparaison.
    comparable = span.before is not None and span.before > measured_since
    unit, dates = _calendar(max(span.since or measured_since, measured_since), span.today)
    usage = _usage(span.before if comparable else span.since, facility)
    people = Count('user', distinct=True)

    def curve(value, **totals):
        parts = [_per(unit, group, 'hour', value) for group in (usage.filter(kind=DONOR), usage.exclude(kind=DONOR))]
        # Un compte est donneur ou personnel, jamais les deux : la somme ne compte personne deux fois.
        return span.metric(unit, dates, Counter(parts[0]) + Counter(parts[1]), parts=parts, comparable=comparable, **totals)

    old = usage.filter(hour__lt=_start_of(span.since)).aggregate(n=people)['n'] if comparable else None
    return {
        'active': curve(people, total=_usage(span.since, facility).aggregate(n=people)['n'], old_total=old),
        'sessions': curve(Sum('sessions')),
    }


def _users(span, accounts):
    """Nombre de comptes, cumulé jour après jour."""
    total = accounts.count()
    first = accounts.aggregate(first=Min('date_joined'))['first']
    unit, dates = _calendar(span.since or (_as_date(first) if first else span.today), span.today)
    shown = [day - timedelta(days=span.days) for day in dates] + dates if span.days else dates
    parts = []
    for group in (accounts.filter(kind=DONOR), accounts.exclude(kind=DONOR)):
        created = _per(unit, group, 'date_joined', Count('pk'))
        running = sum(count for day, count in created.items() if day < shown[0])
        part = {}
        for day in shown:
            running += created.get(day, 0)
            part[day] = running
        parts.append(part)
    new = accounts.filter(date_joined__gte=_start_of(span.since)).count() if span.since else 0
    return span.metric(unit, dates, Counter(parts[0]) + Counter(parts[1]), parts=parts, total=total, old_total=total - new)


def _activity(span, facility, accounts):
    """Une mesure par action métier, plus leur total ; les inscriptions n'y comptent pas."""
    sources = (
        # (nom, groupe : 0 sang, 1 lits, actions, champ de date, établissements concernés)
        ('responses', 0, DonorResponse, 'created_at', ('blood_request__facility',)),
        ('requests', 0, BloodRequest, 'created_at', ('facility',)),
        ('orders', 0, BloodSupplyOrder, 'created_at', ('requester', 'supplier')),
        # Date du don lui-même, pas de sa saisie.
        ('donations', 0, Donation, 'donated_on', ('facility',)),
        ('reservations', 1, BedReservation, 'created_at', ('capacity__facility',)),
    )
    if span.since:
        unit, dates = _calendar(span.since, span.today)
    else:
        first = span.today.replace(day=1)
        for _ in range(MONTHS_SHOWN - 1):
            first = (first - timedelta(days=1)).replace(day=1)
        unit, dates = 'month', _calendar(first, span.today)[1]

    def counts(queryset, field):
        is_date = field == 'donated_on'
        if span.before:
            queryset = queryset.filter(**{f'{field}__gte': span.before if is_date else _start_of(span.before)})
        return _per(unit, queryset, field, Count('pk'), is_date=is_date)

    metrics, parts = {}, [Counter(), Counter()]
    for name, group, model, field, places in sources:
        queryset = model.objects.all()
        if facility:
            queryset = queryset.filter(reduce(or_, (Q(**{place: facility}) for place in places)))
        values = counts(queryset, field)
        metrics[name] = span.metric(unit, dates, values)
        parts[group].update(values)
    metrics['signups'] = span.metric(unit, dates, counts(accounts, 'date_joined'))
    return metrics, span.metric(unit, dates, parts[0] + parts[1], parts=parts)


def _requests(span, facility):
    """Bilan de la période, et toutes les demandes encore ouvertes, quelle que soit leur date."""
    requests = BloodRequest.objects.filter(facility=facility) if facility else BloodRequest.objects.all()
    status = BloodRequest.Status
    recent = requests.filter(created_at__gte=_start_of(span.since)) if span.since else requests
    return {
        'requests': recent.aggregate(
            fulfilled=Count('pk', filter=Q(status=status.FULFILLED)),
            open=Count('pk', filter=Q(status=status.OPEN)),
            cancelled=Count('pk', filter=Q(status=status.CANCELLED)),
        ),
        'open_requests': [
            {
                'id': request.pk,
                'facility': request.facility_id,
                'facility_name': request.facility.name,
                'blood_group': request.blood_group,
                'urgency': request.urgency,
                'since': _as_date(request.created_at).isoformat(),
                'needed': request.units_needed,
                'collected': request.units_collected,
            }
            for request in requests.filter(status=status.OPEN).select_related('facility').order_by('created_at')
        ],
    }


def _facilities(span):
    where = 'user__profile__facility'
    sessions = dict(_usage(span.since).order_by().values_list(where).annotate(n=Sum('sessions')))
    measured = dict(_usage().order_by().values_list(where).annotate(at=Max('hour')))
    accounts = {
        row['profile__facility']: row
        for row in User.objects.filter(is_superuser=False).order_by().values('profile__facility').annotate(n=Count('pk'), at=Max('last_login'))
    }
    rows = []
    for facility in HealthFacility.objects.filter(is_active=True).only('name', 'latitude', 'longitude'):
        account = accounts.get(facility.pk, {'n': 0, 'at': None})
        # Une connexion d'avant les mesures compte aussi : « jamais connecté » doit être vrai.
        seen = [moment for moment in (measured.get(facility.pk), account['at']) if moment]
        rows.append({
            'id': facility.pk,
            'name': facility.name,
            'latitude': facility.latitude,
            'longitude': facility.longitude,
            'sessions': sessions.get(facility.pk, 0),
            'last_seen': _as_date(max(seen)).isoformat() if seen else None,
            'accounts': account['n'],
        })
    return rows


def _roles(accounts, usage):
    totals = dict(accounts.values_list('kind').annotate(n=Count('pk')).order_by())
    active = dict(usage.values_list('kind').annotate(n=Count('user', distinct=True)).order_by())
    return [{'role': kind, 'total': totals[kind], 'active': active.get(kind, 0)} for kind in ACCOUNT_KINDS if totals.get(kind)]


def dashboard(period, facility=None):
    """Tout le tableau de bord pour une période de ``PERIODS``, pour le réseau ou un seul établissement."""
    span = Span(today=timezone.localdate(), days=PERIODS[period])
    usage, accounts = _usage(span.since, facility), _accounts(facility)
    activity, actions = _activity(span, facility, accounts)
    return {
        'period': period,
        'facility': facility,
        'today': span.today,
        'online': online_count(),
        'hours': _hours(usage),
        'users': _users(span, accounts),
        **_use(span, facility),
        'actions': actions,
        'activity': activity,
        **_requests(span, facility),
        # Toujours tout le réseau : la liste sert à passer d'un établissement à l'autre.
        'facilities': _facilities(span),
        'accounts': _roles(accounts, usage),
    }
