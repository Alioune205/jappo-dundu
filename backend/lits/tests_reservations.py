"""
Tests des réservations de lits.

Établissements : deux hôpitaux à Dakar (A, B) et un à Thiès. Le service
testé (A, réanimation) a 4 lits dont 2 occupés. La réservation est faite par
l'hôpital lui-même, jamais par l'administrateur général (lecture seule) :
elle n'est liée à aucune mission d'ambulance.
"""

from datetime import timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone

from security.roles import Role
from sih import services as sih_services
from users.tests.factories import api_client, make_facility, make_user

from . import services
from .models import BedCapacity, BedReservation

RESERVATIONS = '/api/lits/reservations/'
CAPACITIES = '/api/lits/capacities/'

# Les diffusions temps réel ne sont pas l'objet de ces tests.
_quiet = mock.patch('lits.services.transaction.on_commit', lambda fn: None)


class ReservationFixtures:
    @classmethod
    def setUpTestData(cls):
        cls.hosp_a = make_facility("Hôpital A")
        cls.hosp_b = make_facility("Hôpital B", east_km=4)
        cls.hosp_thies = make_facility("Hôpital Thiès", region='thies', city='Thiès', north_km=60)
        cls.admin = make_user('admin', Role.ADMIN)
        cls.bed_a = make_user('lits_a', Role.BED_MANAGER, facility=cls.hosp_a)
        cls.bed_b = make_user('lits_b', Role.BED_MANAGER, facility=cls.hosp_b)
        cls.blood_a = make_user('sang_a', Role.BLOOD_MANAGER, facility=cls.hosp_a)

    def setUp(self):
        _quiet.start()
        self.addCleanup(_quiet.stop)
        self.rea = BedCapacity.objects.create(
            facility=self.hosp_a, category='intensive_care', total_beds=4, occupied_beds=2
        )

    def reserve(self, user, **payload):
        payload.setdefault('capacity_id', self.rea.pk)
        return api_client(user).post(RESERVATIONS, payload, format='json')


class ReservationLifecycleTests(ReservationFixtures, TestCase):
    def test_reserving_takes_a_free_bed(self):
        response = self.reserve(self.bed_a, reference="Transfert bloc 2")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['status'], 'active')
        self.rea.refresh_from_db()
        self.assertEqual((self.rea.reserved_beds, self.rea.available_beds), (1, 1))
        listed = api_client(self.bed_a).get(CAPACITIES, {'facility': self.hosp_a.pk}).data['results'][0]
        self.assertEqual((listed['reserved_beds'], listed['available_beds']), (1, 1))

    def test_full_service_cannot_be_reserved(self):
        self.reserve(self.bed_a)
        self.reserve(self.bed_a)
        self.assertEqual(self.reserve(self.bed_a).status_code, 409)

    def test_walk_in_admission_cannot_take_a_reserved_bed(self):
        self.reserve(self.bed_a)
        self.reserve(self.bed_a)
        response = api_client(self.bed_a).post(f'{CAPACITIES}{self.rea.pk}/admit/')
        self.assertEqual(response.status_code, 409)

    def test_fulfill_turns_the_reserved_bed_into_an_occupied_one(self):
        reservation_id = self.reserve(self.bed_a).data['id']
        response = api_client(self.bed_a).post(f'{RESERVATIONS}{reservation_id}/fulfill/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['status'], 'fulfilled')
        self.rea.refresh_from_db()
        self.assertEqual((self.rea.occupied_beds, self.rea.reserved_beds, self.rea.available_beds), (3, 0, 1))
        # Une réservation clôturée ne se clôt pas deux fois.
        self.assertEqual(api_client(self.bed_a).post(f'{RESERVATIONS}{reservation_id}/cancel/').status_code, 409)

    def test_cancel_frees_the_bed(self):
        reservation_id = self.reserve(self.bed_a).data['id']
        response = api_client(self.bed_a).post(f'{RESERVATIONS}{reservation_id}/cancel/', {'reason': 'Réorienté'})
        self.assertEqual(response.data['status'], 'cancelled')
        self.assertEqual(response.data['closing_reason'], 'Réorienté')
        self.rea.refresh_from_db()
        self.assertEqual((self.rea.reserved_beds, self.rea.available_beds), (0, 2))

    def test_expired_reservations_release_their_bed(self):
        reservation_id = self.reserve(self.bed_a).data['id']
        BedReservation.objects.filter(pk=reservation_id).update(expires_at=timezone.now() - timedelta(minutes=1))
        rows = api_client(self.bed_a).get(RESERVATIONS).data['results']
        self.assertEqual(rows[0]['status'], 'expired')
        self.rea.refresh_from_db()
        self.assertEqual(self.rea.reserved_beds, 0)

    def test_manual_adjustment_cannot_drop_a_promised_bed(self):
        self.reserve(self.bed_a)
        response = api_client(self.bed_a).patch(f'{CAPACITIES}{self.rea.pk}/', {'occupied_beds': 4}, format='json')
        self.assertEqual(response.status_code, 409)

    def test_hold_duration_is_bounded(self):
        self.assertEqual(self.reserve(self.bed_a, hold_minutes=600).status_code, 400)
        response = self.reserve(self.bed_a, hold_minutes=30)
        expires = BedReservation.objects.get(pk=response.data['id']).expires_at
        self.assertAlmostEqual((expires - timezone.now()).total_seconds(), 30 * 60, delta=60)


class ReservationAccessTests(ReservationFixtures, TestCase):
    def test_bed_manager_reserves_only_in_its_hospital(self):
        self.assertEqual(self.reserve(self.bed_b).status_code, 403)
        self.assertEqual(self.reserve(self.bed_a).status_code, 201)

    def test_another_hospital_cannot_admit_or_cancel(self):
        reservation = self.reserve(self.bed_a).data['id']
        other = api_client(self.bed_b)
        # Hôpital B ne voit pas la réservation de l'hôpital A : 404, pas 403.
        self.assertEqual(other.post(f"{RESERVATIONS}{reservation}/fulfill/").status_code, 404)
        self.assertEqual(other.post(f"{RESERVATIONS}{reservation}/cancel/").status_code, 404)

    def test_blood_manager_has_no_access(self):
        self.assertEqual(api_client(self.blood_a).get(RESERVATIONS).status_code, 403)
        self.assertEqual(self.reserve(self.blood_a).status_code, 403)

    def test_listing_is_scoped(self):
        self.reserve(self.bed_a)
        thies = BedCapacity.objects.create(facility=self.hosp_thies, category='emergency', total_beds=5)
        self.reserve(make_user('lits_thies', Role.BED_MANAGER, facility=self.hosp_thies), capacity_id=thies.pk)

        def facilities(user):
            return {row['facility']['id'] for row in api_client(user).get(RESERVATIONS).data['results']}

        # Supervision : l'administrateur général voit toutes les réservations, sans en faire.
        self.assertEqual(facilities(self.admin), {self.hosp_a.pk, self.hosp_thies.pk})
        self.assertEqual(self.reserve(self.admin, capacity_id=thies.pk).status_code, 403)
        self.assertEqual(facilities(self.bed_a), {self.hosp_a.pk})
        self.assertEqual(facilities(self.bed_b), set())


class ReservationWithoutMissionTests(ReservationFixtures, TestCase):
    """Le module Ambulances est retiré : une réservation ne porte que sur un lit."""

    def test_reservation_has_no_mission(self):
        data = self.reserve(self.bed_a).data
        self.assertNotIn('mission', data)
        self.assertEqual(data['capacity']['id'], self.rea.pk)

    def test_unknown_mission_field_is_ignored(self):
        self.assertEqual(self.reserve(self.bed_a, mission_id=12).status_code, 201)


class SIHReservationTests(ReservationFixtures, TestCase):
    def test_sih_declaring_the_service_full_releases_reservations(self):
        self.reserve(self.bed_a)
        self.reserve(self.bed_a)
        sih_services.sync_beds_batch(
            self.hosp_a, [{'category': 'intensive_care', 'total_beds': 4, 'occupied_beds': 3}]
        )
        self.rea.refresh_from_db()
        self.assertEqual((self.rea.occupied_beds, self.rea.reserved_beds), (3, 1))
        # La réservation la plus récente est libérée d'abord.
        statuses = list(BedReservation.objects.order_by('created_at').values_list('status', flat=True))
        self.assertEqual(statuses, ['active', 'cancelled'])

    def test_expiry_command(self):
        reservation = services.reserve(self.rea, created_by=self.bed_a)
        BedReservation.objects.filter(pk=reservation.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(services.release_expired(), 1)
