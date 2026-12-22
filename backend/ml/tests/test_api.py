"""
Tests de l'API REST ML : permissions, filtres, validation, prédiction à la
demande et limitation de débit.

Auteur : El Hadji Massogui Diop
"""

from datetime import timedelta
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

from ml.models import BloodStockRecord, MLModelMetadata, PredictionResult
from ml.services import jobs

from .helpers import TEST_SERIES, TrainedModelTestCase

# Tous les centres de test sont dans la région de Dakar (seul périmètre) : 2 centres × 8 groupes.
DAKAR_SERIES = TEST_SERIES

User = get_user_model()

ENDPOINTS = (
    '/api/ml/predictions/',
    '/api/ml/predictions/summary/',
    '/api/ml/model-info/',
    '/api/ml/stocks/',
)


@override_settings(ML_PREDICT_ASYNC=False)
class MLAPITestCase(TrainedModelTestCase):

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        call_command('setup_roles', stdout=StringIO())
        # Les scénarios portent sur des données nationales (toutes les séries,
        # stocks du CNTS) : périmètre de l'administrateur général. Les autres
        # rôles sont limités à leur établissement (security/tests_access_audit.py).
        cls.national = User.objects.create_user('national', is_staff=True)
        cls.hospital = User.objects.create_user('hospital')
        cls.hospital.groups.add(Group.objects.get(name='hospital_staff'))
        cls.donor = User.objects.create_user('donor')
        cls.donor.groups.add(Group.objects.get(name='donor'))
        # Lancer un calcul remplace les prévisions : opération de l'administrateur
        # du sang, pour sa région (Dakar pour un centre de transfusion de Dakar).
        from security.roles import Role
        from users.tests.factories import make_facility, make_user

        cts = make_facility('Centre de transfusion (tests de prédiction)', facility_type='blood_bank')
        cls.operator = make_user('sang_prevision', Role.BLOOD_MANAGER, facility=cts)

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.client.force_authenticate(self.national)

    def predict(self, **payload):
        with mock.patch('ml.services.notifications.broadcast_dashboard'), \
                mock.patch('ml.services.notifications.broadcast_alert'):
            return self.client.post('/api/ml/predict/', payload, format='json')


class PermissionTests(MLAPITestCase):

    def test_anonymous_is_rejected(self):
        self.client.force_authenticate(None)
        for url in ENDPOINTS:
            self.assertEqual(self.client.get(url).status_code, 401, url)
        self.assertEqual(self.client.post('/api/ml/predict/').status_code, 401)

    def test_donor_is_forbidden(self):
        self.client.force_authenticate(self.donor)
        for url in ENDPOINTS:
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.assertEqual(self.client.post('/api/ml/predict/').status_code, 403)

    def test_hospital_staff_is_allowed(self):
        self.client.force_authenticate(self.hospital)
        for url in ENDPOINTS:
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_general_admin_cannot_launch_a_prediction(self):
        # Supervision en lecture seule : le calcul supprime et recrée les
        # prévisions, puis alerte les banques de sang.
        PredictionResult.objects.create(
            center_name='CNTS Dakar', region='dakar', blood_group='O+',
            prediction_date=timezone.localdate() + timedelta(days=1), predicted_units=10,
        )
        response = self.predict(days_ahead=7)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(PredictionResult.objects.count(), 1)


class PredictEndpointTests(MLAPITestCase):

    def setUp(self):
        super().setUp()
        self.client.force_authenticate(self.operator)

    def test_predict_then_list(self):
        response = self.predict(days_ahead=7)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data['status'], 'succeeded')
        # Région de l'opérateur seulement (Dakar), jamais tout le pays.
        self.assertEqual(response.data['predictions_count'], DAKAR_SERIES * 7)
        self.assertEqual(response.data['model_version'], 'test-1')
        self.assertEqual(sum(response.data['risk_summary'].values()), DAKAR_SERIES * 7)

        listing = self.client.get('/api/ml/predictions/?region=dakar')
        self.assertEqual(listing.data['count'], TEST_SERIES * 7)  # tous les centres de test sont à Dakar
        first = listing.data['results'][0]
        for field in ('lower_bound', 'upper_bound', 'days_of_supply', 'risk_level_display'):
            self.assertIn(field, first)

    def test_invalid_parameters(self):
        self.assertEqual(self.predict(days_ahead=0).status_code, 400)
        self.assertEqual(self.predict(days_ahead=31).status_code, 400)
        self.assertEqual(self.predict(region='atlantis').status_code, 400)

    def test_other_region_is_refused(self):
        # Hors de Dakar, la région est refusée dès la validation (400).
        self.assertEqual(self.predict(region='thies').status_code, 400)

    def test_service_unavailable_without_model(self):
        MLModelMetadata.objects.update(is_active=False)
        response = self.predict()
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertNotIn(str(self.model_dir), response.data['detail'])

    def test_predict_is_rate_limited(self):
        rates = {**SimpleRateThrottle.THROTTLE_RATES, 'ml_predict': '1/hour'}
        with mock.patch.object(SimpleRateThrottle, 'THROTTLE_RATES', rates):
            self.assertEqual(self.predict(days_ahead=1).status_code, 202)
            self.assertEqual(self.predict(days_ahead=1).status_code, 429)


class PredictionJobTests(MLAPITestCase):
    """Suivi des prédictions exécutées en arrière-plan."""

    def setUp(self):
        super().setUp()
        self.client.force_authenticate(self.operator)

    def test_job_status_is_readable_by_its_author(self):
        job = self.predict(days_ahead=2).data
        response = self.client.get(f"/api/ml/predict/{job['job_id']}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['status'], 'succeeded')
        self.assertEqual(response.data['predictions_count'], DAKAR_SERIES * 2)
        self.assertTrue(job['status_url'].endswith(f"/api/ml/predict/{job['job_id']}/"))

    def test_job_is_hidden_from_other_users(self):
        job = self.predict(days_ahead=2).data
        other = User.objects.create_user('autre')
        other.groups.add(Group.objects.get(name='hospital_staff'))
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get(f"/api/ml/predict/{job['job_id']}/").status_code, 404)

    def test_unknown_job(self):
        self.assertEqual(self.client.get('/api/ml/predict/inconnu/').status_code, 404)

    def test_failure_is_reported_on_the_job(self):
        with mock.patch(
            'ml.services.predictor.BloodShortagePredictor.predict_and_save',
            side_effect=RuntimeError('séries incohérentes'),
        ):
            response = self.predict(days_ahead=2)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data['status'], 'failed')
        self.assertEqual(response.data['message'], 'séries incohérentes')

    @override_settings(ML_PREDICT_ASYNC=True)
    def test_async_request_returns_before_the_computation(self):
        with mock.patch('ml.services.jobs._get_executor') as executor:
            response = self.predict(days_ahead=3)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data['status'], 'pending')
        self.assertNotIn('predictions_count', response.data)
        executor.return_value.submit.assert_called_once()

    @override_settings(ML_PREDICT_ASYNC=True)
    def test_identical_pending_request_is_not_duplicated(self):
        with mock.patch('ml.services.jobs._get_executor') as executor:
            first = self.predict(days_ahead=3).data
            second = self.predict(days_ahead=3).data
            other_scope = self.predict(days_ahead=4).data
        self.assertEqual(first['job_id'], second['job_id'])
        self.assertNotEqual(first['job_id'], other_scope['job_id'])
        self.assertEqual(executor.return_value.submit.call_count, 2)

    @override_settings(ML_PREDICT_ASYNC=True, ML_JOB_STALE_SECONDS=60)
    def test_lost_job_does_not_block_its_scope(self):
        # Processus redémarré pendant le calcul : la tâche reste « pending » en cache.
        with mock.patch('ml.services.jobs._get_executor') as executor:
            lost = self.predict(days_ahead=3).data
            self.assertEqual(self.predict(days_ahead=3).data['job_id'], lost['job_id'])
            later = timezone.now() + timedelta(minutes=5)
            with mock.patch('ml.services.jobs.timezone.now', return_value=later):
                retried = self.predict(days_ahead=3).data
        self.assertNotEqual(retried['job_id'], lost['job_id'])
        self.assertEqual(executor.return_value.submit.call_count, 2)
        self.assertEqual(jobs.get_job(lost['job_id'])['status'], jobs.FAILED)


class ListingTests(MLAPITestCase):

    def create_prediction(self, days_from_today, risk_level='NORMAL', region='dakar'):
        return PredictionResult.objects.create(
            center_name=f'Centre {days_from_today}{risk_level}{region}',
            region=region,
            blood_group='O+',
            prediction_date=self.today + timedelta(days=days_from_today),
            predicted_units=10,
            risk_level=risk_level,
        )

    def test_past_predictions_hidden_by_default(self):
        self.create_prediction(-3)
        self.create_prediction(2)
        self.assertEqual(self.client.get('/api/ml/predictions/').data['count'], 1)
        self.assertEqual(
            self.client.get('/api/ml/predictions/?include_past=true').data['count'], 2
        )

    def test_filters_are_validated(self):
        for query in ('region=atlantis', 'blood_group=Z+', 'risk_level=panic'):
            self.assertEqual(self.client.get(f'/api/ml/predictions/?{query}').status_code, 400)
        self.create_prediction(1, 'CRITICAL')
        self.create_prediction(1, 'NORMAL')
        response = self.client.get('/api/ml/predictions/?risk_level=critical')
        self.assertEqual(response.data['count'], 1)

    def test_summary_orders_most_critical_first(self):
        self.create_prediction(1, 'CRITICAL')
        self.create_prediction(2, 'CRITICAL')
        self.create_prediction(1, 'WARNING')
        data = self.client.get('/api/ml/predictions/summary/').data
        self.assertEqual(data[0]['region'], 'dakar')
        self.assertEqual(data[0]['critical_count'], 2)
        self.assertEqual(data[0]['region_display'], 'Dakar')

    def test_model_info(self):
        data = self.client.get('/api/ml/model-info/').data
        self.assertEqual(data['status'], 'active')
        self.assertIn('baseline_mae', data['model']['metrics'])
        # Historique de test entièrement simulé : l'API doit le dire.
        self.assertEqual(data['training_data']['synthetic_share'], 1.0)
        MLModelMetadata.objects.update(is_active=False)
        self.assertEqual(self.client.get('/api/ml/model-info/').status_code, 404)

    def test_stock_history(self):
        response = self.client.get('/api/ml/stocks/?days=7&region=dakar')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 2 * 8 * 8)  # 2 centres × 8 groupes × 8 jours
        self.assertEqual(self.client.get('/api/ml/stocks/?region=thies').status_code, 400)
        for query in ('days=abc', 'days=0', 'days=366'):
            self.assertEqual(self.client.get(f'/api/ml/stocks/?{query}').status_code, 400)

    def test_old_regions_are_left_out(self):
        # Relevés simulés d'avant le recentrage sur Dakar : ils gonflaient le stock du tableau de bord.
        BloodStockRecord.objects.create(
            center_name='CTS Louga', region='louga', blood_group='O+', date=timezone.localdate(), units_available=40
        )
        self.create_prediction(1, 'CRITICAL')
        self.create_prediction(1, 'CRITICAL', region='louga')
        for url in ('/api/ml/stocks/?latest=true&page_size=500', '/api/ml/predictions/?page_size=500'):
            rows = self.client.get(url).data['results']
            self.assertEqual({row['region'] for row in rows}, {'dakar'}, url)

    def test_page_size_is_adjustable(self):
        # 50 par page par défaut ; ?page_size= jusqu'à 500 pour lire une liste en entier.
        url = '/api/ml/stocks/?days=7&region=dakar'
        self.assertEqual(len(self.client.get(url).data['results']), 50)
        self.assertEqual(len(self.client.get(f'{url}&page_size=10').data['results']), 10)
        full = self.client.get(f'{url}&page_size=1000').data
        self.assertEqual(len(full['results']), 2 * 8 * 8)
        self.assertIsNone(full['next'])

    def as_cnts_operator(self):
        """Saisie des stocks par l'administrateur du sang du CNTS : l'administrateur
        général (supervision) ne modifie pas les stocks."""
        from security.roles import Role
        from users.tests.factories import make_facility, make_user

        cnts = make_facility('Centre National de Transfusion Sanguine (CNTS)', facility_type='blood_bank')
        self.client.force_authenticate(make_user('sang_cnts', Role.BLOOD_MANAGER, facility=cnts))
        return cnts

    def test_direct_entry_refused_when_stock_is_kept_in_the_blood_bank(self):
        """Un centre qui tient son stock dans la banque de sang le saisit là : la
        saisie directe serait recalée au prochain relevé de l'inventaire."""
        from ml.models import BloodStockRecord
        from sang.models import BloodStock

        cnts = self.as_cnts_operator()
        BloodStock.objects.create(facility=cnts, blood_group='O-', component='red_cells', units_available=12)
        before = list(BloodStockRecord.objects.values_list('pk', 'units_available'))
        payloads = {
            '/api/ml/stocks/': {'blood_group': 'O-', 'units_available': 42},
            '/api/ml/stocks/batch/': {'items': [{'blood_group': 'A+', 'units_available': 35}]},
            '/api/ml/stocks/adjust/': {'blood_group': 'B-', 'adjustment_type': 'set', 'units': 20},
        }
        for url, payload in payloads.items():
            response = self.client.post(url, payload, format='json')
            self.assertEqual(response.status_code, 409, url)
            self.assertIn('banque de sang', response.data['detail'])
        self.assertEqual(list(BloodStockRecord.objects.values_list('pk', 'units_available')), before)

    def test_direct_entry_kept_for_a_center_without_blood_bank_stock(self):
        """Le plasma ne compte pas : seul le stock de globules rouges alimente l'historique."""
        from sang.models import BloodStock

        cnts = self.as_cnts_operator()
        BloodStock.objects.create(facility=cnts, blood_group='O-', component='plasma', units_available=12)
        response = self.client.post('/api/ml/stocks/', {'blood_group': 'O-', 'units_available': 42}, format='json')
        self.assertIn(response.status_code, (200, 201))

    def test_general_admin_cannot_write_stocks(self):
        payload = {'center_name': 'Centre National de Transfusion Sanguine (CNTS)', 'region': 'dakar',
                   'blood_group': 'O-', 'units_available': 42}
        for url in ('/api/ml/stocks/', '/api/ml/stocks/batch/', '/api/ml/stocks/adjust/'):
            self.assertEqual(self.client.post(url, payload, format='json').status_code, 403, url)

    def test_stock_create_and_update(self):
        self.as_cnts_operator()
        payload = {
            'center_name': 'Centre National de Transfusion Sanguine (CNTS)',
            'region': 'dakar',
            'blood_group': 'O-',
            'units_available': 42,
            'units_donated': 10,
            'units_used': 3,
            'units_expired': 0,
        }
        response = self.client.post('/api/ml/stocks/', payload, format='json')
        self.assertIn(response.status_code, (200, 201))
        self.assertEqual(response.data['blood_group'], 'O-')
        self.assertEqual(response.data['units_available'], 42)

        # Mise à jour le même jour : doit écraser/mettre à jour (idempotence)
        payload['units_available'] = 50
        response2 = self.client.post('/api/ml/stocks/', payload, format='json')
        self.assertEqual(response2.status_code, 200)
        self.assertEqual(response2.data['units_available'], 50)

    def test_stock_batch_create(self):
        self.as_cnts_operator()
        payload = {
            'center_name': 'Centre National de Transfusion Sanguine (CNTS)',
            'region': 'dakar',
            'items': [
                {'blood_group': 'A+', 'units_available': 35},
                {'blood_group': 'B+', 'units_available': 28},
                {'blood_group': 'AB+', 'units_available': 15},
                {'blood_group': 'O+', 'units_available': 40},
            ],
        }
        response = self.client.post('/api/ml/stocks/batch/', payload, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 4)
        self.assertEqual(len(response.data['records']), 4)

    def test_stock_adjustment(self):
        self.as_cnts_operator()
        # 1. Ajustement direct (set)
        response = self.client.post(
            '/api/ml/stocks/adjust/',
            {
                'center_name': 'Centre National de Transfusion Sanguine (CNTS)',
                'blood_group': 'B-',
                'adjustment_type': 'set',
                'units': 20,
            },
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['record']['units_available'], 20)

        # 2. Utilisation pour transfusion (use)
        response_use = self.client.post(
            '/api/ml/stocks/adjust/',
            {
                'center_name': 'Centre National de Transfusion Sanguine (CNTS)',
                'blood_group': 'B-',
                'adjustment_type': 'use',
                'units': 5,
            },
            format='json',
        )
        self.assertEqual(response_use.status_code, 200)
        self.assertEqual(response_use.data['record']['units_available'], 15)
        self.assertEqual(response_use.data['record']['units_used'], 5)

        # 3. Réception de don (add_donated)
        response_add = self.client.post(
            '/api/ml/stocks/adjust/',
            {
                'center_name': 'Centre National de Transfusion Sanguine (CNTS)',
                'blood_group': 'B-',
                'adjustment_type': 'add_donated',
                'units': 8,
            },
            format='json',
        )
        self.assertEqual(response_add.status_code, 200)
        self.assertEqual(response_add.data['record']['units_available'], 23)
        # Le relevé simulé du jour peut déjà compter des dons : on compare à l'avant.
        donated_before = response_use.data['record']['units_donated']
        self.assertEqual(response_add.data['record']['units_donated'], donated_before + 8)

    def test_stock_current_summary(self):
        response = self.client.get('/api/ml/stocks/current/?center=CNTS')
        self.assertEqual(response.status_code, 200)
        self.assertIn('total_units_available', response.data)
        self.assertIn('critical_groups', response.data)
        self.assertEqual(len(response.data['stocks']), 8)

    def test_stock_forbidden_for_donor(self):
        self.client.force_authenticate(user=self.donor)
        response = self.client.post(
            '/api/ml/stocks/',
            {'blood_group': 'O+', 'units_available': 10},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

