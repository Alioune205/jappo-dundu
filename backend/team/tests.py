"""Tests du tableau de bord de l'équipe : accès, comptage des sessions, chiffres."""

import importlib
from datetime import timedelta

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from lits.models import BedCapacity
from sang.models import BloodRequest, BloodSupplyOrder
from sang.tests.helpers import make_donor
from security.roles import Role
from users.tests.factories import PASSWORD, api_client, make_facility, make_user

from .models import UsageHour
from .stats import dashboard

URL = '/api/team/dashboard/'
User = get_user_model()


def make_team(username='createur'):
    return User.objects.create_superuser(username, password=PASSWORD)


def use(user, *, days_ago=0, hour=10, sessions=1):
    moment = timezone.localtime().replace(hour=hour, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    return UsageHour.objects.create(user=user, hour=moment, sessions=sessions)


class AccessTests(TestCase):
    def test_reserved_to_the_team(self):
        self.assertEqual(api_client().get(URL).status_code, 401)
        for role in (Role.ADMIN, Role.BLOOD_MANAGER, Role.DONOR):
            user = make_user(f'compte-{role}', role, facility=make_facility(f'H {role}') if role == Role.BLOOD_MANAGER else None)
            self.assertEqual(api_client(user).get(URL).status_code, 403, role)
        self.assertEqual(api_client(make_team()).get(URL).status_code, 200)

    def test_account_says_who_is_team(self):
        self.assertTrue(api_client(make_team()).get('/api/users/me/').data['is_team'])
        ministry = api_client(make_user('ministere', Role.ADMIN))
        self.assertFalse(ministry.get('/api/users/me/').data['is_team'])
        # Le champ ne s'écrit pas : personne ne se déclare membre de l'équipe.
        ministry.patch('/api/users/me/', {'is_team': True}, format='json')
        self.assertFalse(User.objects.get(username='ministere').is_superuser)

    def test_unknown_period(self):
        self.assertEqual(api_client(make_team()).get(URL, {'period': '12'}).status_code, 400)

    def test_unknown_facility(self):
        client = api_client(make_team())
        closed = make_facility('Fermé', is_active=False)
        for value in ('abc', '0', '999999', closed.pk):
            self.assertEqual(client.get(URL, {'facility': value}).status_code, 400, value)
        response = client.get(URL, {'facility': make_facility('Ouvert').pk})
        self.assertEqual((response.status_code, response.data['users']['total']), (200, 0))

    def test_no_personal_data(self):
        make_user('awa-secrete', Role.DONOR, first_name='Aminata', last_name='Confidentielle', email='secret@example.sn')
        body = api_client(make_team()).get(URL, {'period': 'all'}).content.decode()
        for word in ('awa-secrete', 'Aminata', 'Confidentielle', 'secret@example.sn', '+221'):
            self.assertNotIn(word, body)


class SessionCountTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_login_and_refresh_are_counted(self):
        user = make_user('diop', Role.DONOR, password=PASSWORD)
        tokens = api_client().post('/api/auth/token/', {'username': 'diop', 'password': PASSWORD}, format='json').data
        self.assertEqual(UsageHour.objects.get(user=user).sessions, 1)
        response = api_client().post('/api/auth/token/refresh/', {'refresh': tokens['refresh']}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(sum(UsageHour.objects.filter(user=user).values_list('sessions', flat=True)), 2)

    def test_online_for_a_few_minutes_after_a_request(self):
        user = make_user('fatou', Role.DONOR, password=PASSWORD)
        tokens = api_client().post('/api/auth/token/', {'username': 'fatou', 'password': PASSWORD}, format='json').data
        self.assertEqual(dashboard('7')['online'], 0)
        client = api_client()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        self.assertEqual(client.get('/api/users/me/').status_code, 200)
        self.assertEqual(dashboard('7')['online'], 1)
        cache.clear()
        self.assertEqual(dashboard('7')['online'], 0)
        self.assertTrue(UsageHour.objects.filter(user=user).exists())

    def test_migration_recovers_past_sessions(self):
        user = make_user('ancien', Role.DONOR, password=PASSWORD)
        for _ in range(3):
            api_client().post('/api/auth/token/', {'username': 'ancien', 'password': PASSWORD}, format='json')
        UsageHour.objects.all().delete()
        importlib.import_module('team.migrations.0002_reprise_des_sessions').forwards(apps, None)
        self.assertEqual(sum(UsageHour.objects.filter(user=user).values_list('sessions', flat=True)), 3)


class DashboardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.hospital, cls.quiet = make_facility('Hôpital A'), make_facility('Hôpital B', north_km=3)
        cls.donor = make_user('donneur', Role.DONOR)
        cls.blood = make_user('sang', Role.BLOOD_MANAGER, facility=cls.hospital)
        cls.ministry = make_user('ministere', Role.ADMIN)
        cls.team = make_team()

    def test_peak_hour_and_groups(self):
        use(self.donor, hour=9, sessions=2)
        use(self.blood, hour=23, days_ago=1, sessions=5)
        use(self.ministry, hour=23, days_ago=1, sessions=4)
        data = dashboard('7')
        self.assertEqual(data['hours'][9], {'hour': 9, 'value': 2, 'parts': [2, 0]})
        self.assertEqual(data['hours'][23], {'hour': 23, 'value': 9, 'parts': [0, 9]})
        self.assertEqual(data['sessions']['total'], 11)
        self.assertEqual(data['active']['total'], 3)
        self.assertEqual(data['active']['points'][-1]['parts'], [1, 0])
        self.assertEqual((data['active']['points'][-2]['value'], data['active']['points'][-2]['parts']), (2, [0, 2]))

    def test_team_accounts_are_not_counted(self):
        use(self.team, sessions=50)
        data = dashboard('30')
        self.assertEqual((data['sessions']['total'], data['active']['total'], data['users']['total']), (0, 0, 3))
        self.assertEqual({row['role']: row['total'] for row in data['accounts']}, {'donor': 1, 'blood_manager': 1, 'admin': 1})

    def test_period_limits(self):
        use(self.donor, days_ago=6, hour=0, sessions=1)
        use(self.donor, days_ago=7, hour=23, sessions=10)
        self.assertEqual(dashboard('7')['sessions']['total'], 1)
        self.assertEqual(dashboard('30')['sessions']['total'], 11)
        User.objects.filter(pk=self.donor.pk).update(date_joined=timezone.now() - timedelta(days=100))
        week, everything = dashboard('7')['users'], dashboard('all')['users']
        self.assertEqual((week['total'], week['change']), (3, 2))
        self.assertEqual((week['points'][0]['parts'], week['points'][-1]['parts']), ([1, 0], [1, 2]))
        self.assertEqual(week['previous'], [1] * 7)
        self.assertEqual((everything['change'], everything['previous'], everything['unit']), (None, None, 'month'))
        self.assertEqual((everything['points'][0]['parts'], everything['points'][-1]['parts']), ([1, 0], [1, 2]))

    def test_long_measure_switches_to_months(self):
        use(self.donor, days_ago=90, sessions=3)
        use(self.donor, sessions=1)
        sessions = dashboard('all')['sessions']
        self.assertEqual(sessions['unit'], 'month')
        self.assertEqual(sum(point['parts'][0] for point in sessions['points']), 4)

    def test_use_is_compared_only_with_a_fully_measured_period(self):
        use(self.donor, days_ago=13, hour=9, sessions=2)
        use(self.blood, days_ago=8, sessions=3)
        use(self.donor, sessions=4)
        # Le premier jour mesuré tombe dans la période d'avant : elle est peut-être incomplète.
        week = dashboard('7')
        for name in ('active', 'sessions'):
            self.assertIsNone(week[name]['change'], name)
            self.assertIsNone(week[name]['previous'], name)
        self.assertEqual(week['sessions']['total'], 4)
        use(self.ministry, days_ago=14)
        week = dashboard('7')
        self.assertEqual((week['active']['total'], week['active']['change']), (1, -1))
        self.assertEqual((week['sessions']['total'], week['sessions']['change']), (4, -1))
        self.assertEqual(week['sessions']['previous'], [2, 0, 0, 0, 0, 3, 0])
        self.assertIsNone(dashboard('30')['sessions']['change'])

    def test_facilities(self):
        use(self.blood, days_ago=10, sessions=3)
        rows = {row['name']: row for row in dashboard('7')['facilities']}
        # Hors période : aucune session, mais la dernière connexion reste connue.
        self.assertEqual(rows['Hôpital A']['sessions'], 0)
        self.assertEqual(rows['Hôpital A']['last_seen'], (timezone.localdate() - timedelta(days=10)).isoformat())
        self.assertIsNone(rows['Hôpital B']['last_seen'])
        self.assertEqual([rows[name]['accounts'] for name in ('Hôpital A', 'Hôpital B')], [1, 0])
        # Connecté avant le début des mesures : « jamais connecté » serait faux.
        moment = timezone.localtime() - timedelta(days=40)
        make_user('lits', Role.BED_MANAGER, facility=self.quiet)
        User.objects.filter(username='lits').update(last_login=moment)
        rows = {row['name']: row for row in dashboard('7')['facilities']}
        self.assertEqual(rows['Hôpital B']['last_seen'], moment.date().isoformat())

    def test_one_facility(self):
        use(self.donor, hour=8, sessions=5)
        use(self.blood, hour=9, sessions=2)
        for facility in (self.hospital, self.quiet, self.quiet):
            BloodRequest.objects.create(facility=facility, blood_group='O+', units_needed=1)
        BloodSupplyOrder.objects.create(requester=self.quiet, supplier=self.hospital, blood_group='O+', units=2)
        data = dashboard('30', self.hospital.pk)
        self.assertEqual(data['facility'], self.hospital.pk)
        self.assertEqual([data[name]['total'] for name in ('users', 'active', 'sessions')], [1, 1, 2])
        self.assertEqual((data['hours'][8]['value'], data['hours'][9]['value']), (0, 2))
        # Une commande compte pour celui qui demande et pour celui qui fournit.
        self.assertEqual({k: m['total'] for k, m in data['activity'].items() if m['total']}, {'requests': 1, 'orders': 1, 'signups': 1})
        self.assertEqual(dashboard('30', self.quiet.pk)['activity']['orders']['total'], 1)
        self.assertEqual(dashboard('30')['activity']['orders']['total'], 1)
        self.assertEqual([row['facility'] for row in data['open_requests']], [self.hospital.pk])
        self.assertEqual(data['accounts'], [{'role': 'blood_manager', 'total': 1, 'active': 1}])
        # La liste reste complète pour passer à un autre établissement.
        self.assertEqual(len(data['facilities']), 2)

    def test_requests_and_activity(self):
        common = {'facility': self.hospital, 'blood_group': 'O+', 'units_needed': 1}
        for status in ('open', 'fulfilled', 'fulfilled'):
            BloodRequest.objects.create(status=status, **common)
        make_donor('nouveau')
        data = dashboard('30')
        self.assertEqual(data['requests'], {'fulfilled': 2, 'open': 1, 'cancelled': 0})
        self.assertEqual((data['activity']['requests']['total'], data['activity']['signups']['total']), (3, 4))
        self.assertEqual((data['actions']['total'], data['actions']['change']), (3, 3))
        self.assertEqual(data['actions']['points'][-1], {'date': timezone.localdate().isoformat(), 'value': 3, 'parts': [3, 0]})

    def test_actions_against_the_period_before(self):
        moment = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        # Bornes : premier jour de la période, dernier et premier jours d'avant, puis trop ancien.
        for days_ago in (6, 7, 13, 13, 14):
            request = BloodRequest.objects.create(facility=self.hospital, blood_group='O+', units_needed=1)
            BloodRequest.objects.filter(pk=request.pk).update(created_at=moment - timedelta(days=days_ago))
        data = dashboard('7')
        for metric in (data['actions'], data['activity']['requests']):
            self.assertEqual((metric['total'], metric['change']), (1, -2))
            self.assertEqual(metric['points'][0]['value'], 1)
            self.assertEqual(metric['previous'], [2, 0, 0, 0, 0, 0, 1])
        self.assertEqual(dashboard('all')['actions']['total'], 5)
        self.assertIsNone(dashboard('all')['actions']['change'])

    def test_open_requests_stay_listed_after_the_period(self):
        request = BloodRequest.objects.create(facility=self.hospital, blood_group='O-', units_needed=4, urgency='critical')
        BloodRequest.objects.create(facility=self.hospital, blood_group='A+', units_needed=1, status='fulfilled')
        moment = timezone.localtime() - timedelta(days=50)
        BloodRequest.objects.filter(pk=request.pk).update(created_at=moment)
        data = dashboard('7')
        self.assertEqual(data['requests']['open'], 0)
        self.assertEqual(data['open_requests'], [{
            'id': request.pk, 'facility': self.hospital.pk, 'facility_name': 'Hôpital A', 'blood_group': 'O-',
            'urgency': 'critical', 'since': moment.date().isoformat(), 'needed': 4, 'collected': 0,
        }])

    def test_empty_platform(self):
        User.objects.exclude(pk=self.team.pk).delete()
        BedCapacity.objects.all().delete()
        for period in ('7', '30', 'all'):
            data = dashboard(period)
            self.assertEqual((data['users']['total'], data['sessions']['total'], data['online']), (0, 0, 0))
            self.assertTrue(data['sessions']['points'])
