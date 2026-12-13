"""
Historique ML alimenté par le stock réel : chaque mouvement de la banque de
sang (inventaire, expédition d'une commande) écrit le relevé du jour, et les
tableaux de bord lisent le dernier relevé de chaque centre.

Auteur : El Hadji Massogui Diop
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from ml.models import BloodStockRecord
from ml.services.inventory import snapshot_inventory
from sang import stocks
from sang.models import BloodSupplyOrder
from security.roles import Role
from users.models import HealthFacility
from users.tests.factories import api_client, make_facility, make_user

Source = BloodStockRecord.Source


class InventoryHistoryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.today = timezone.localdate()
        cls.cnts = make_facility(
            'Centre National de Transfusion Sanguine (CNTS)', facility_type=HealthFacility.FacilityType.BLOOD_BANK
        )
        cls.hospital = make_facility('Hôpital Principal de Dakar', north_km=2)

    def record(self, group='O-'):
        return BloodStockRecord.objects.get(center_name=self.cnts.name, blood_group=group, date=self.today)

    def test_inventory_writes_todays_record(self):
        stocks.set_stock(self.cnts, blood_group='O-', component='red_cells', units_available=12)
        record = self.record()
        self.assertEqual((record.units_available, record.region, record.source), (12, 'dakar', Source.INVENTORY))
        # Plasma et plaquettes restent hors de l'historique (globules rouges seulement).
        stocks.set_stock(self.cnts, blood_group='A+', component='plasma', units_available=5)
        self.assertFalse(BloodStockRecord.objects.filter(blood_group='A+').exists())

    def test_real_stock_replaces_the_simulation_of_the_day(self):
        BloodStockRecord.objects.create(
            center_name=self.cnts.name, region='dakar', blood_group='O-', date=self.today,
            units_available=3, units_donated=4, source=Source.SYNTHETIC,
        )
        stocks.set_stock(self.cnts, blood_group='O-', component='red_cells', units_available=12)
        record = self.record()
        self.assertEqual((record.units_available, record.source, record.units_donated), (12, Source.INVENTORY, 4))

    def test_sih_record_keeps_its_source(self):
        BloodStockRecord.objects.create(
            center_name=self.cnts.name, region='dakar', blood_group='O-', date=self.today,
            units_available=12, source=Source.SIH,
        )
        stocks.set_stock(self.cnts, blood_group='O-', component='red_cells', units_available=12)
        self.assertEqual(self.record().source, Source.SIH)

    def test_dispatched_order_lowers_the_history_too(self):
        # Le cas relevé par l'audit : stock réel 8 après livraison, tableau de bord à 3.
        stocks.set_stock(self.cnts, blood_group='O-', component='red_cells', units_available=12)
        manager = make_user('banque_principal', Role.BLOOD_MANAGER, facility=self.hospital)
        order = stocks.create_order(
            requester=self.hospital, supplier=self.cnts, blood_group='O-', component='red_cells',
            units=4, created_by=manager,
        )
        stocks.dispatch_order(order)
        self.assertEqual(BloodSupplyOrder.objects.get(pk=order.pk).status, BloodSupplyOrder.Status.DISPATCHED)
        self.assertEqual(self.record().units_available, 8)

    def test_daily_snapshot_keeps_series_continuous(self):
        stocks.set_stock(self.cnts, blood_group='O-', component='red_cells', units_available=7)
        stocks.set_stock(self.cnts, blood_group='B+', component='red_cells', units_available=9)
        tomorrow = self.today + timedelta(days=1)
        self.assertEqual(snapshot_inventory(date=tomorrow), 2)
        self.assertEqual(
            BloodStockRecord.objects.get(center_name=self.cnts.name, blood_group='B+', date=tomorrow).units_available, 9
        )


class LatestRecordTests(TestCase):
    """GET /api/ml/stocks/?latest=true : dernier relevé de chaque centre et groupe."""

    def test_each_center_keeps_its_own_latest_record(self):
        today = timezone.localdate()
        for center, days_ago, units in (('Centre A', 3, 10), ('Centre A', 0, 12), ('Centre B', 2, 30)):
            BloodStockRecord.objects.create(
                center_name=center, region='dakar', blood_group='O+',
                date=today - timedelta(days=days_ago), units_available=units,
            )
        client = api_client(make_user('national', Role.ADMIN))
        data = client.get('/api/ml/stocks/?days=30&latest=true').data
        # Un total sur la seule date la plus récente oublierait le centre B.
        self.assertEqual(sorted((r['center_name'], r['units_available']) for r in data['results']),
                         [('Centre A', 12), ('Centre B', 30)])
        self.assertEqual(client.get('/api/ml/stocks/?days=30').data['count'], 3)
