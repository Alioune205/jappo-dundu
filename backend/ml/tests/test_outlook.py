"""
Lecture des prévisions par réserve (groupe × banque).

Auteur : El Hadji Massogui Diop
"""

from datetime import timedelta

from django.contrib.auth.models import User
from django.core.cache import cache
from django.db.models import Q
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from ml.models import BloodStockRecord, PredictionResult
from ml.services import risk
from ml.services.outlook import HORIZON_DAYS, count_reserves, forecast_outlook

URL = '/api/ml/predictions/outlook/'
DAKAR = Q(region='dakar')


def predict(day, level, center='CNTS', group='O-', days=6.0, order=0):
    return PredictionResult.objects.create(
        center_name=center, region='dakar', blood_group=group,
        prediction_date=timezone.localdate() + timedelta(days=day),
        predicted_units=10, days_of_supply=days, units_to_order=order, risk_level=level,
    )


class UnitsToOrderTests(SimpleTestCase):

    def test_missing_units_are_rounded_up(self):
        # 5 jours à 2 poches par jour : il en faut 10, il en reste 6,5.
        self.assertEqual(risk.units_to_order([6.5], [2.0], 5).tolist(), [4])

    def test_nothing_to_order_above_the_threshold(self):
        self.assertEqual(risk.units_to_order([30], [2.0], 5).tolist(), [0])


class OutlookTests(TestCase):

    def test_a_reserve_is_counted_once_at_its_worst_level(self):
        for day in range(1, 6):
            predict(day, 'WARNING')
        predict(6, 'CRITICAL')
        predict(1, 'NORMAL', group='O+')
        counts = count_reserves(DAKAR)['dakar']
        self.assertEqual((counts['CRITICAL'], counts['WARNING'], counts['NORMAL']), (1, 0, 1))

    def test_days_beyond_the_horizon_are_ignored(self):
        predict(HORIZON_DAYS + 1, 'CRITICAL')
        self.assertEqual(count_reserves(DAKAR), {})
        self.assertEqual(forecast_outlook(DAKAR)['banks'], [])

    def test_reserve_summary(self):
        predict(1, 'NORMAL', days=6.1)
        predict(2, 'WARNING', days=3.4, order=3)
        predict(3, 'WARNING', days=2.2, order=5)
        outlook = forecast_outlook(DAKAR)
        [reserve] = outlook['banks'][0]['reserves']
        self.assertEqual(reserve['risk_level'], 'WARNING')
        self.assertEqual(reserve['risk_date'], timezone.localdate() + timedelta(days=2))
        self.assertEqual(reserve['lowest_days_of_supply'], 2.2)
        self.assertEqual(reserve['units_to_order'], 5)
        self.assertEqual(len(reserve['days']), 3)
        self.assertIsNotNone(outlook['updated_at'])
        self.assertFalse(outlook['simulated'])

    def test_a_stable_reserve_has_no_risk_date(self):
        predict(1, 'NORMAL')
        self.assertIsNone(forecast_outlook(DAKAR)['banks'][0]['reserves'][0]['risk_date'])

    def test_simulated_history_is_flagged(self):
        BloodStockRecord.objects.create(
            center_name='CNTS', region='dakar', blood_group='O-', date=timezone.localdate(),
            units_available=3, source=BloodStockRecord.Source.SYNTHETIC,
        )
        self.assertTrue(forecast_outlook(DAKAR)['simulated'])


class OutlookEndpointTests(TestCase):

    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_general_admin_reads_the_outlook(self):
        predict(1, 'CRITICAL', order=4)
        self.client.force_authenticate(User.objects.create_user('chef', is_staff=True))
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['banks'][0]['reserves'][0]['units_to_order'], 4)

    def test_anonymous_and_plain_accounts_are_refused(self):
        self.assertEqual(self.client.get(URL).status_code, 401)
        self.client.force_authenticate(User.objects.create_user('citoyen'))
        self.assertEqual(self.client.get(URL).status_code, 403)
