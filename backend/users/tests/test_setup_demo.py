"""
Installation de la démonstration (python manage.py setup_demo) : comptes du
circuit complet, stock réel aligné sur l'historique ML, collectes à venir.
Le volet ML (génération, entraînement) a ses propres tests : ici --skip-ml.
"""

from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from ml.models import BloodStockRecord
from ml.services.data_generator import CENTER_CATALOG
from sang.models import BloodDrive, BloodStock
from security.roles import Role, user_has_role
from users.demo import seed_reference_data
from users.models import HealthFacility

User = get_user_model()


def run_setup(**options):
    out = StringIO()
    call_command('setup_demo', skip_ml=True, donors=3, stdout=out, **options)
    return out.getvalue()


@override_settings(DEBUG=True)
class SetupDemoTests(TestCase):
    def setUp(self):
        # Dernier relevé de l'historique ML pour deux banques de sang du pilote.
        today = timezone.localdate()
        for center, units in (('Centre National de Transfusion Sanguine (CNTS)', 42), ('Hôpital Principal de Dakar', 9)):
            BloodStockRecord.objects.create(
                center_name=center, region='dakar', blood_group='O-', date=today, units_available=units,
                source=BloodStockRecord.Source.SYNTHETIC,
            )

    def test_full_demo_is_ready(self):
        output = run_setup()
        # Circuit complet : l'hôpital a son administrateur du sang pour commander au CNTS.
        banque = User.objects.get(username='banque.principal')
        self.assertTrue(user_has_role(banque, Role.BLOOD_MANAGER))
        self.assertEqual(banque.profile.facility.name, 'Hôpital Principal de Dakar')
        # Stock réel = dernier relevé de l'historique, pour chaque banque de sang.
        cnts_stock = BloodStock.objects.get(facility__name__startswith='Centre National', blood_group='O-')
        self.assertEqual(cnts_stock.units_available, 42)
        self.assertEqual(
            BloodStock.objects.get(facility__name='Hôpital Principal de Dakar', blood_group='O-').units_available, 9
        )
        self.assertEqual(BloodDrive.objects.filter(starts_at__gt=timezone.now()).count(), 3)
        self.assertIn('banque.principal', output)

    def test_running_twice_changes_nothing(self):
        run_setup()
        counts = (User.objects.count(), BloodStock.objects.count(), BloodDrive.objects.count())
        run_setup()
        self.assertEqual((User.objects.count(), BloodStock.objects.count(), BloodDrive.objects.count()), counts)

    @override_settings(DEBUG=False)
    def test_refused_outside_development(self):
        with self.assertRaises(CommandError):
            run_setup()


class CatalogMatchesFacilitiesTests(TestCase):
    def test_dakar_ml_centers_are_platform_facilities(self):
        # L'historique ML est rattaché aux établissements par leur nom exact.
        seed_reference_data(log=lambda *args: None)
        facilities = set(HealthFacility.objects.filter(region='dakar').values_list('name', flat=True))
        dakar_centers = {name for name, region, _ in CENTER_CATALOG if region == 'dakar'}
        self.assertEqual(dakar_centers, facilities)
