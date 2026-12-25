"""
Activité de démonstration (users/demo_activity.py) : effectifs, cohérence avec
les règles métier, idempotence et respect des saisies réelles.
"""

from datetime import timedelta
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db.models import Count, F, Q
from django.test import TestCase, override_settings
from django.utils import timezone

from lits import services as bed_services
from lits.models import BedCapacity, BedReservation
from ml.models import BloodStockRecord
from sang import services as blood_services
from sang import stocks
from sang.alerts import escalate_open_requests
from sang.compatibility import can_donate, compatible_donor_groups
from sang.eligibility import donation_conflict
from sang.models import (
    BloodDrive,
    BloodRequest,
    BloodStock,
    BloodSupplyOrder,
    Donation,
    Donor,
    DonorAlert,
    DonorResponse,
)
from security.roles import Role, get_user_roles
from users.demo import DEMO_ACCOUNTS, FACILITY_NAMES, REFERENCE_REQUESTS
from users.demo_activity import seed_activity
from users.demo_dossiers import DOSSIER_REGEX, dossier_number
from users.models import HealthFacility, UserProfile

from .factories import api_client

User = get_user_model()

HISTORY_DAYS = 91


def run_setup():
    call_command('setup_demo', skip_ml=True, stdout=StringIO(), stderr=StringIO())


def on_day(days_later):
    """Horloge avancée de ``days_later`` jours."""
    moment = timezone.now() + timedelta(days=days_later)
    return mock.patch('django.utils.timezone.now', return_value=moment)


def tomorrow_at(hour, minute=0):
    moment = timezone.localtime() + timedelta(days=1)
    moment = moment.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return mock.patch('django.utils.timezone.now', return_value=moment)


def volumes():
    models = (User, BloodRequest, DonorResponse, Donation, BloodSupplyOrder, BloodDrive, BedCapacity, BedReservation)
    return {model.__name__: model.objects.count() for model in models}


class DemoActivityTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        for group, units in (('O+', 90), ('A+', 80), ('B+', 50), ('O-', 10)):
            BloodStockRecord.objects.create(
                center_name=FACILITY_NAMES['cnts'], region='dakar', blood_group=group,
                date=timezone.localdate(), units_available=units, source=BloodStockRecord.Source.SYNTHETIC,
            )
        with override_settings(DEBUG=True):
            run_setup()

    def assert_coherent(self):
        now = timezone.now()
        for request in BloodRequest.objects.prefetch_related('supply_orders', 'donations'):
            donated = request.donations.count()
            delivered = sum(o.units for o in request.supply_orders.all() if o.status == 'delivered')
            self.assertEqual(request.units_collected, donated + delivered, request)
            if request.status == 'fulfilled':
                self.assertEqual(request.units_collected, request.units_needed)
            else:
                self.assertLess(request.units_collected, request.units_needed)
            self.assertEqual(request.closed_at is None, request.is_open)
            self.assertLessEqual(request.closed_at or request.created_at, now)
        for response in DonorResponse.objects.select_related('donor', 'blood_request'):
            self.assertTrue(can_donate(response.donor.blood_group, response.blood_request.blood_group))
            self.assertGreaterEqual(response.created_at, response.blood_request.created_at)
            self.assertEqual(response.status == 'donated', hasattr(response, 'donation'))
        for donor in Donor.objects.filter(donations__isnull=False).distinct():
            dates = list(donor.donations.values_list('donated_on', flat=True))
            self.assertEqual(donor.last_donation_date, max(dates))
            for index, day in enumerate(dates):
                self.assertIsNone(donation_conflict(donor.sex, day, dates[:index] + dates[index + 1:]))
        engaged = DonorResponse.objects.filter(status='accepted', blood_request__status='open')
        self.assertEqual(engaged.count(), engaged.values('donor').distinct().count())
        for capacity in BedCapacity.objects.annotate(
            active=Count('reservations', filter=Q(reservations__status='active'))
        ):
            self.assertEqual(capacity.reserved_beds, capacity.active)
            self.assertLessEqual(capacity.occupied_beds + capacity.reserved_beds, capacity.total_beds)
            self.assertEqual(capacity.freshness, 'fresh')


@override_settings(DEBUG=True)
class DemoVolumesTests(DemoActivityTestCase):
    def test_volumes(self):
        statuses = dict(BloodRequest.objects.values_list('status').annotate(Count('pk')).order_by())
        self.assertEqual(statuses, {'open': 8, 'fulfilled': 47, 'cancelled': 5})
        self.assertEqual(BloodRequest.objects.values('facility').distinct().count(), 6)
        self.assertEqual(set(BloodRequest.objects.filter(status='open').values_list('urgency', flat=True)),
                         {'critical', 'urgent', 'normal'})
        reservations = dict(BedReservation.objects.values_list('status').annotate(Count('pk')).order_by())
        self.assertEqual(reservations, {'fulfilled': 24, 'expired': 6, 'cancelled': 6, 'active': 4})
        self.assertEqual(
            set(BloodSupplyOrder.objects.values_list('status', flat=True)), set(BloodSupplyOrder.Status.values)
        )
        now = timezone.now()
        self.assertEqual(BloodDrive.objects.filter(ends_at__lt=now).count(), 5)
        self.assertEqual(BloodDrive.objects.filter(starts_at__gt=now).count(), 3)
        self.assertGreater(Donation.objects.filter(blood_request__isnull=False).count(), 25)
        # Il reste assez de donneurs éligibles pour les demandes ouvertes.
        self.assertGreater(Donor.objects.eligible().count(), 30)

    def test_coherence(self):
        self.assert_coherent()
        oldest = timezone.now() - timedelta(days=HISTORY_DAYS)
        self.assertFalse(BloodRequest.objects.filter(created_at__lt=oldest).exists())
        self.assertFalse(BedReservation.objects.filter(created_at__lt=oldest).exists())
        self.assertFalse(DonorResponse.objects.filter(created_at__lt=F('donor__created_at')).exists())
        for order in BloodSupplyOrder.objects.exclude(blood_request=None).select_related('blood_request'):
            self.assertIn(order.blood_group, compatible_donor_groups(order.blood_request.blood_group))
            self.assertLessEqual(order.closed_at, order.blood_request.closed_at)

    def test_pilot_stays_in_dakar(self):
        self.assertEqual(set(HealthFacility.objects.values_list('name', flat=True)), set(FACILITY_NAMES.values()))
        self.assertEqual(set(BloodDrive.objects.values_list('region', flat=True)), {'dakar'})
        self.assertEqual(set(UserProfile.objects.values_list('region', flat=True)), {'dakar'})

    def test_each_hospital_has_its_managers_and_services(self):
        for hospital in HealthFacility.objects.filter(facility_type='hospital'):
            for role in (Role.BED_MANAGER, Role.BLOOD_MANAGER):
                self.assertEqual(User.objects.filter(profile__facility=hospital, groups__name=role.value).count(), 1)
            self.assertGreaterEqual(hospital.bed_capacities.count(), 4)
        self.assertEqual(
            set(User.objects.exclude(username__startswith='donneur.demo.').values_list('username', flat=True)),
            {username for username, _ in DEMO_ACCOUNTS},
        )

    def test_real_stock_is_unchanged_and_covers_pending_orders(self):
        stock = dict(BloodStock.objects.values_list('blood_group', 'units_available'))
        self.assertEqual(stock, {'O+': 90, 'A+': 80, 'B+': 50, 'O-': 10})
        for order in BloodSupplyOrder.objects.filter(status__in=['requested', 'accepted']):
            self.assertLessEqual(order.units, stock[order.blood_group])

    def test_nothing_is_sent(self):
        with self.captureOnCommitCallbacks() as callbacks:
            seed_activity(log=lambda *args: None)
        self.assertEqual(callbacks, [])
        # La tâche planifiée n'alerte personne pour les demandes du peuplement.
        escalate_open_requests()
        self.assertFalse(DonorAlert.objects.filter(blood_request__notes__regex=DOSSIER_REGEX).exists())


@override_settings(DEBUG=True)
class DemoGeneralAdminTests(DemoActivityTestCase):
    def test_admin_supervises_without_superuser(self):
        admin = User.objects.get(username='admin')
        self.assertFalse(admin.is_superuser)
        self.assertTrue(admin.is_staff)
        self.assertEqual(get_user_roles(admin), {Role.ADMIN})

        client = api_client(admin)
        self.assertEqual(client.get('/api/users/').status_code, 200)
        self.assertEqual(client.get('/api/sang/requests/').data['count'], BloodRequest.objects.count())
        capacity = BedCapacity.objects.first()
        response = client.patch(f'/api/lits/capacities/{capacity.pk}/', {'occupied_beds': 0}, format='json')
        self.assertEqual(response.status_code, 403)

    def test_django_admin_exposes_no_business_data(self):
        self.client.force_login(User.objects.get(username='admin'))
        for path in ('sang/bloodrequest/', 'lits/bedcapacity/', 'auth/user/'):
            self.assertEqual(self.client.get(f'/admin/{path}').status_code, 403)

    def test_previous_superuser_is_demoted(self):
        User.objects.filter(username='admin').update(is_superuser=True)
        run_setup()
        self.assertFalse(User.objects.get(username='admin').is_superuser)


@override_settings(DEBUG=True)
class DemoIdempotenceTests(DemoActivityTestCase):
    def test_second_run_and_run_on_another_day(self):
        with tomorrow_at(15):
            run_setup()
            before = volumes()
            latest = BloodRequest.objects.latest('created_at').created_at
        with tomorrow_at(15, minute=20):
            run_setup()
            self.assertEqual(volumes(), before)
            self.assert_coherent()

        with on_day(6):
            run_setup()
            after = volumes()
            # L'éligibilité des donneurs évolue avec la date : dons et commandes peuvent se compenser.
            for name in ('User', 'BloodRequest', 'BloodDrive', 'BedCapacity', 'BedReservation'):
                self.assertEqual(after[name], before[name], name)
            self.assert_coherent()
            self.assertEqual(BedReservation.objects.filter(status='active').count(), 4)
            self.assertGreater(BloodRequest.objects.latest('created_at').created_at, latest + timedelta(days=4))
        numbers = [dossier_number(notes) for notes in
                   BloodRequest.objects.filter(notes__regex=DOSSIER_REGEX).values_list('notes', flat=True)]
        self.assertEqual(len(numbers), len(set(numbers)))

    def test_same_requests_on_another_day(self):
        def picture():
            return list(BloodRequest.objects.order_by('notes').values_list(
                'notes', 'blood_group', 'units_needed', 'status', 'facility__name'))

        before = picture()
        with on_day(3):
            run_setup()
        self.assertEqual(picture(), before)


@override_settings(DEBUG=True)
class RealDataIsPreservedTests(DemoActivityTestCase):
    def setUp(self):
        self.fann = HealthFacility.objects.get(name=FACILITY_NAMES['fann'])
        self.blood_manager = User.objects.get(username='banque.fann')
        self.bed_manager = User.objects.get(username='lits.fann')

    def rerun_next_week(self):
        with on_day(7):
            run_setup()
            self.assert_coherent()

    def test_rows_entered_by_a_person(self):
        request = blood_services.create_request(
            facility=self.fann, created_by=self.blood_manager, blood_group='B+', units_needed=2,
            urgency='urgent', notes="Saisie réelle",
        )
        capacity = BedCapacity.objects.get(facility=self.fann, category='surgery')
        bed_services.update_capacity(capacity, updated_by=self.bed_manager, occupied_beds=21)
        reservation = bed_services.reserve(capacity, created_by=self.bed_manager, reference="Transfert réel")
        order = stocks.create_order(
            requester=self.fann, supplier=HealthFacility.objects.get(name=FACILITY_NAMES['cnts']),
            blood_group='O+', component='red_cells', units=3, created_by=self.blood_manager,
        )
        snapshots = [(row, type(row).objects.filter(pk=row.pk).values().get()) for row in (request, reservation, order)]
        self.rerun_next_week()
        for row, values in snapshots:
            self.assertEqual(type(row).objects.filter(pk=row.pk).values().get(), values)
        capacity.refresh_from_db()
        self.assertEqual((capacity.occupied_beds, capacity.updated_by), (21, self.bed_manager))

    def test_demo_rows_taken_over_by_a_person(self):
        response = DonorResponse.objects.filter(status='accepted', blood_request__status='open').first()
        donation = blood_services.confirm_donation(
            response.blood_request, response.pk, recorded_by=self.blood_manager
        )
        order = stocks.accept_order(BloodSupplyOrder.objects.filter(status='requested').first(), note="Accord réel")
        reservation = BedReservation.objects.filter(status='active').first()
        bed_services.fulfill_reservation(reservation, closed_by=self.bed_manager)
        before = volumes()
        self.rerun_next_week()

        self.assertTrue(Donation.objects.filter(pk=donation.pk, blood_request=response.blood_request_id).exists())
        order.refresh_from_db()
        self.assertEqual((order.status, order.answer_note), ('accepted', "Accord réel"))
        reservation.refresh_from_db()
        self.assertEqual((reservation.status, reservation.closed_by), ('fulfilled', self.bed_manager))
        # Les dossiers repris ne sont pas recréés en double.
        self.assertEqual(BloodRequest.objects.count(), before['BloodRequest'])
        self.assertEqual(BedReservation.objects.count(), before['BedReservation'])

    def test_answered_reference_request_keeps_its_date(self):
        spec = REFERENCE_REQUESTS[1]
        request = BloodRequest.objects.get(notes=spec['notes'])
        awa = Donor.objects.get(user__username='awa.ndiaye')
        blood_services.respond(awa, request, 'accepted')
        self.rerun_next_week()
        self.assertEqual(BloodRequest.objects.get(notes=spec['notes']).created_at, request.created_at)
        self.assertEqual(DonorResponse.objects.get(donor=awa).blood_request, request)

    def test_donor_profile_changed_by_its_owner(self):
        Donor.objects.filter(user__username='awa.ndiaye').update(is_available=False, weight_kg=70)
        self.rerun_next_week()
        awa = Donor.objects.get(user__username='awa.ndiaye')
        self.assertEqual((awa.is_available, awa.weight_kg), (False, 70))
