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
from django.utils import timezone

from core.asgi import application
from lits.models import BedCapacity
from realtime.broadcast import broadcast_alert
from realtime.tickets import issue_ticket
from sang.models import BloodRequest, Donation, DonorResponse
from sang.tests.helpers import make_donor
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
        # Supervision : il voit tout mais n'opère pas (détail : SupervisionTests).
        self.assertEqual(client.post(f'{BEDS}{self.cap_b.pk}/admit/').status_code, 403)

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
class SupervisionTests(TestCase):
    """L'administrateur général supervise : 200 en lecture, 403 sur toute opération métier."""

    @classmethod
    def setUpTestData(cls):
        Network.build(cls)
        cls.cap_a = BedCapacity.objects.create(
            facility=cls.hosp_a, category='emergency', total_beds=10, occupied_beds=2
        )
        cls.req_a = BloodRequest.objects.create(facility=cls.hosp_a, blood_group='O+', units_needed=2)

    def setUp(self):
        self.client = api_client(self.admin)

    def assert_read_only(self, response, label):
        self.assertEqual(response.status_code, 403, label)
        self.assertIn('Lecture seule', str(response.data['detail']), label)

    def test_admin_reads_every_domain(self):
        for url in (
            REQUESTS,
            f'{REQUESTS}{self.req_a.pk}/',
            '/api/sang/stocks/',
            '/api/sang/orders/',
            '/api/sang/donations/',
            BEDS,
            f'{BEDS}summary/',
            f'{BEDS}tension/',
            '/api/lits/reservations/',
        ):
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_admin_cannot_operate_blood(self):
        req = f'{REQUESTS}{self.req_a.pk}/'
        cases = [
            ('post', REQUESTS, {'blood_group': 'O-', 'units_needed': 1, 'facility_id': self.hosp_a.pk}),
            ('patch', req, {'units_needed': 5}),
            ('post', f'{req}cancel/', {}),
            ('post', f'{req}alert-next-wave/', {}),
            ('post', '/api/sang/stocks/', {'blood_group': 'O-', 'component': 'red_cells', 'units_available': 3,
                                           'facility_id': self.cnts.pk}),
            ('post', '/api/sang/orders/', {'supplier_id': self.cnts.pk, 'blood_group': 'O-', 'units': 1,
                                           'requester_id': self.hosp_a.pk}),
            ('post', '/api/sang/campaigns/', {'region': 'dakar', 'blood_group': 'O-'}),
            ('post', '/api/sang/drives/', {'title': 'Collecte'}),
            ('post', f'{req}respond/', {'status': 'accepted'}),
            ('post', f'{req}on-my-way/', {'latitude': 14.7, 'longitude': -17.4}),
            ('put', '/api/sang/donors/me/', {'blood_group': 'O+', 'sex': 'F', 'date_of_birth': '1995-04-12'}),
            ('patch', '/api/sang/donors/me/', {'is_available': False}),
        ]
        for method, url, payload in cases:
            self.assert_read_only(getattr(self.client, method)(url, payload, format='json'), f'{method} {url}')
        self.req_a.refresh_from_db()
        self.assertEqual((self.req_a.status, self.req_a.units_needed), ('open', 2))
        self.assertEqual(BloodRequest.objects.count(), 1)

    def test_admin_cannot_look_up_a_donor(self):
        # Minimisation des données personnelles : réservé à qui enregistre le don.
        self.assert_read_only(self.client.get('/api/sang/donors/lookup/?phone_number=771234567'), 'lookup')

    def test_admin_sees_no_donor_identity(self):
        donor = make_donor('awa')
        DonorResponse.objects.create(blood_request=self.req_a, donor=donor, status='donated')
        Donation.objects.create(donor=donor, facility=self.hosp_a, donated_on=timezone.localdate())
        donations, responses = '/api/sang/donations/', f'{REQUESTS}{self.req_a.pk}/responses/'
        for url in (donations, responses):
            row = self.client.get(url).data['results'][0]
            self.assertEqual(set(row['donor']), {'id', 'blood_group'}, url)
            # Le centre, lui, en a besoin pour accueillir le donneur.
            row = api_client(self.blood_a).get(url).data['results'][0]
            self.assertEqual(row['donor']['full_name'], 'Awa Test', url)

    def test_admin_sees_no_patient_detail(self):
        url = '/api/lits/reservations/'
        detail = {'reference': 'Transfert bloc 2', 'notes': 'Polytraumatisé'}
        created = api_client(self.bed_a).post(url, {'capacity_id': self.cap_a.pk, **detail}, format='json')
        self.assertEqual(created.status_code, 201)
        row = self.client.get(url).data['results'][0]
        self.assertEqual((row['reference'], row['notes']), ('', ''))
        row = api_client(self.bed_a).get(url).data['results'][0]
        self.assertEqual((row['reference'], row['notes']), ('Transfert bloc 2', 'Polytraumatisé'))

    def test_admin_cannot_operate_beds(self):
        cap = f'{BEDS}{self.cap_a.pk}/'
        cases = [
            ('post', BEDS, {'category': 'pediatrics', 'total_beds': 4, 'facility_id': self.hosp_a.pk}),
            ('patch', cap, {'occupied_beds': 9}),
            ('post', f'{cap}admit/', {}),
            ('post', f'{cap}discharge/', {}),
            ('post', f'{cap}confirm/', {}),
            ('post', '/api/lits/reservations/', {'capacity_id': self.cap_a.pk}),
        ]
        for method, url, payload in cases:
            self.assert_read_only(getattr(self.client, method)(url, payload, format='json'), f'{method} {url}')
        self.cap_a.refresh_from_db()
        self.assertEqual((self.cap_a.occupied_beds, self.cap_a.reserved_beds), (2, 0))

    def test_admin_keeps_platform_administration(self):
        # Comptes, établissements (plateau technique) : droits inchangés.
        self.assertEqual(self.client.get(USERS).status_code, 200)
        response = self.client.patch(
            f'/api/facilities/{self.hosp_a.pk}/technical/', {'on_call_phone': '+221338000001'}, format='json'
        )
        self.assertEqual(response.status_code, 200)

    def test_operators_keep_their_actions(self):
        self.assertEqual(api_client(self.bed_a).post(f'{BEDS}{self.cap_a.pk}/admit/').status_code, 200)
        self.assertEqual(api_client(self.blood_a).post(f'{REQUESTS}{self.req_a.pk}/cancel/').status_code, 200)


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

    async def test_stock_alerts_never_reach_donors(self):
        # Prévisions ML et stock critique d'un centre : données internes des banques de sang.
        donor = await sync_to_async(make_user)('donneur', Role.DONOR)
        receivers = [await self.open(user) for user in (donor, self.bed_a, self.blood_a, self.admin)]
        await sync_to_async(broadcast_alert)(
            'blood_staff', {'event': 'critical_shortage', 'units_available': 3}, region='dakar'
        )
        received = [await self.received(communicator) for communicator in receivers]
        # Donneur et administrateur des lits : rien ; personnel du sang et supervision : un blood_alert.
        self.assertEqual(received, [[], [], ['blood_alert'], ['blood_alert']])
        for communicator in receivers:
            await communicator.disconnect()

    async def test_supervisor_still_receives_every_alert(self):
        # Lecture seule ne veut pas dire sourd : l'administrateur général reçoit tout.
        admin = await self.open(self.admin)
        for kind in ('bed', 'blood'):
            await sync_to_async(broadcast_alert)(kind, {'event': kind}, region='dakar')
        self.assertEqual(sorted(await self.received(admin)), ['bed_alert', 'blood_alert'])
        await admin.disconnect()
