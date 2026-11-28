"""
Tests des administrateurs spécialisés (lits, sang) et de l'administrateur
général : une ligne de la matrice des droits par test.

Établissements : deux hôpitaux à Dakar (A, B), un à Thiès (C) et le CNTS de
Dakar.
"""

from io import StringIO

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.management import call_command
from django.test import TestCase, TransactionTestCase, override_settings

from core.asgi import application
from lits.models import BedCapacity
from realtime.broadcast import broadcast_alert
from realtime.tickets import issue_ticket
from sang.models import BloodRequest
from security.roles import Role
from users.tests.factories import api_client, make_facility, make_user

BEDS = '/api/lits/capacities/'
REQUESTS = '/api/sang/requests/'
USERS = '/api/users/'


def ids(response):
    return {row['id'] for row in response.data['results']}


class Network:
    """Établissements et comptes partagés par les tests."""

    @classmethod
    def build(cls, target):
        target.hosp_a = make_facility("Hôpital A")
        target.hosp_b = make_facility("Hôpital B", east_km=5)
        target.hosp_c = make_facility("Hôpital C", region='thies', city='Thiès', north_km=60)
        target.cnts = make_facility("CNTS Dakar", facility_type='blood_bank', east_km=2)

        target.admin = make_user('admin', Role.ADMIN)
        target.bed_a = make_user('lits_a', Role.BED_MANAGER, facility=target.hosp_a)
        target.blood_a = make_user('sang_a', Role.BLOOD_MANAGER, facility=target.hosp_a)
        target.cnts_user = make_user('sang_cnts', Role.BLOOD_MANAGER, facility=target.cnts)
        target.legacy = make_user('historique', Role.HOSPITAL_STAFF, facility=target.hosp_a)


class DomainRolesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        Network.build(cls)
        cls.cap_a = BedCapacity.objects.create(
            facility=cls.hosp_a, category='emergency', total_beds=10, occupied_beds=2
        )
        cls.cap_b = BedCapacity.objects.create(
            facility=cls.hosp_b, category='emergency', total_beds=10, occupied_beds=2
        )
        cls.req_a = BloodRequest.objects.create(facility=cls.hosp_a, blood_group='O+', units_needed=2)
        cls.req_b = BloodRequest.objects.create(facility=cls.hosp_b, blood_group='A+', units_needed=2)
        cls.req_c = BloodRequest.objects.create(facility=cls.hosp_c, blood_group='B+', units_needed=2)
    # --- Lits -----------------------------------------------------------

    def test_bed_manager_manages_only_own_hospital(self):
        client = api_client(self.bed_a)
        self.assertEqual(client.post(f'{BEDS}{self.cap_a.pk}/admit/').status_code, 200)
        self.assertEqual(client.post(f'{BEDS}{self.cap_b.pk}/admit/').status_code, 403)

    def test_blood_manager_has_no_access_to_beds(self):
        self.assertEqual(api_client(self.blood_a).get(BEDS).status_code, 403)

    # --- Sang -----------------------------------------------------------

    def test_hospital_blood_manager_sees_only_own_requests(self):
        client = api_client(self.blood_a)
        self.assertEqual(ids(client.get(REQUESTS)), {self.req_a.pk})
        self.assertEqual(client.patch(f'{REQUESTS}{self.req_b.pk}/', {'units_needed': 3}, format='json').status_code, 404)
        created = client.post(REQUESTS, {'blood_group': 'O-', 'units_needed': 1, 'urgency': 'urgent'}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['facility']['id'], self.hosp_a.pk)

    def test_cnts_blood_manager_covers_its_region(self):
        client = api_client(self.cnts_user)
        self.assertEqual(ids(client.get(REQUESTS)), {self.req_a.pk, self.req_b.pk})
        response = client.patch(f'{REQUESTS}{self.req_b.pk}/', {'units_needed': 3}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(client.get(f'{REQUESTS}{self.req_c.pk}/').status_code, 404)

    def test_other_domains_cannot_reach_blood_or_forecasts(self):
        for user in (self.bed_a,):
            with self.subTest(user=user.username):
                client = api_client(user)
                self.assertEqual(client.get(REQUESTS).status_code, 403)
                self.assertEqual(client.get('/api/ml/predictions/').status_code, 403)
        self.assertEqual(api_client(self.blood_a).get('/api/ml/predictions/').status_code, 200)

    # --- Rôle historique et administrateur général ----------------------

    def test_legacy_hospital_staff_keeps_its_rights_within_its_region(self):
        client = api_client(self.legacy)
        self.assertEqual(client.post(f'{BEDS}{self.cap_a.pk}/admit/').status_code, 200)
        self.assertEqual(ids(client.get(REQUESTS)), {self.req_a.pk})

    def test_general_admin_sees_everything(self):
        client = api_client(self.admin)
        self.assertEqual(ids(client.get(REQUESTS)), {self.req_a.pk, self.req_b.pk, self.req_c.pk})
        self.assertEqual(client.post(f'{BEDS}{self.cap_b.pk}/admit/').status_code, 200)

    # --- Création des comptes -------------------------------------------

    def create_account(self, **overrides):
        payload = {
            'username': 'nouveau',
            'password': 'Dund0u-Secure!',
            'first_name': 'Aliou',
            'last_name': 'Sow',
            'role': 'bed_manager',
            'facility_id': self.hosp_a.pk,
        }
        payload.update(overrides)
        return api_client(self.admin).post(USERS, payload, format='json')

    def test_specialized_roles_need_a_compatible_facility(self):
        self.assertEqual(self.create_account().status_code, 201)
        cases = [
            {'facility_id': None},
            {'role': 'bed_manager', 'facility_id': self.cnts.pk},
        ]
        for overrides in cases:
            with self.subTest(overrides=overrides):
                response = self.create_account(username='autre', **overrides)
                self.assertEqual(response.status_code, 400)
                self.assertIn('facility_id', response.data)
        # Les rôles du module Ambulances (retiré, prévu en perspective) n'existent plus.
        for role in ('ambulance_manager', 'ambulance_driver'):
            with self.subTest(role=role):
                response = self.create_account(username='autre', role=role)
                self.assertEqual(response.status_code, 400)
                self.assertIn('role', response.data)
        cnts_account = self.create_account(username='sang2', role='blood_manager', facility_id=self.cnts.pk)
        self.assertEqual(cnts_account.status_code, 201, cnts_account.data)
        self.assertEqual(cnts_account.data['role'], 'blood_manager')


@override_settings(CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}})
class DomainAlertsTests(TransactionTestCase):
    """Chaque administrateur ne reçoit que les alertes de son domaine."""

    def setUp(self):
        call_command('setup_roles', stdout=StringIO())
        Network.build(self)

    async def open(self, user):
        ticket = await sync_to_async(lambda: issue_ticket(user)[0])()
        communicator = WebsocketCommunicator(application, f'/ws/alerts/?ticket={ticket}')
        connected, _ = await communicator.connect()
        self.assertTrue(connected)
        self.assertEqual((await communicator.receive_json_from())['type'], 'connection_established')
        return communicator

    async def received(self, communicator):
        types = []
        while not await communicator.receive_nothing(timeout=0.2):
            types.append((await communicator.receive_json_from())['type'])
        return types

    async def test_alerts_are_filtered_by_domain(self):
        bed = await self.open(self.bed_a)
        blood = await self.open(self.blood_a)
        for kind in ('bed', 'blood'):
            await sync_to_async(broadcast_alert)(kind, {'event': kind}, region='dakar')

        self.assertEqual(await self.received(bed), ['bed_alert'])
        self.assertEqual(await self.received(blood), ['blood_alert'])
        for communicator in (bed, blood):
            await communicator.disconnect()
