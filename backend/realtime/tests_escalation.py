"""Tests des alertes critiques : création, fermeture automatique, accusé, relances SMS.

Depuis le retrait du module Ambulances, la seule alerte critique est la
commande de poches de sang « critique » : le centre de transfusion doit
l'accepter ou la refuser, sinon il est relancé par SMS.
"""

from datetime import timedelta
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from sang import stocks
from security.roles import Role
from users.models import HealthFacility
from users.tests.factories import api_client, make_facility, make_user

from .escalation import escalate
from .models import CriticalAlert


@override_settings(CRITICAL_ESCALATION_MINUTES=2)
class CriticalAlertTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.hospital = make_facility("Hôpital A")
        cls.cnts = make_facility(
            "CNTS Dakar", east_km=2, facility_type=HealthFacility.FacilityType.BLOOD_BANK
        )
        cls.cnts.on_call_phone = '+221338000000'
        cls.cnts.save()
        cls.admin = make_user('admin', Role.ADMIN)
        cls.admin.profile.phone_number = '+221770000001'
        cls.admin.profile.save()
        cls.cnts_manager = make_user('sang_cnts', Role.BLOOD_MANAGER, facility=cls.cnts)
        cls.hospital_manager = make_user('sang_a', Role.BLOOD_MANAGER, facility=cls.hospital)

    def order_critical(self):
        with self.captureOnCommitCallbacks(execute=True):
            return stocks.create_order(
                requester=self.hospital,
                supplier=self.cnts,
                blood_group='O-',
                component='whole_blood',
                units=2,
                created_by=self.hospital_manager,
                urgency='critical',
            )

    def test_critical_order_alert_closes_when_the_center_answers(self):
        order = self.order_critical()
        alert = CriticalAlert.objects.get(target_id=order.pk, kind='blood_order')
        self.assertEqual(alert.facility, self.cnts)
        stocks.accept_order(order)
        alert.refresh_from_db()
        self.assertIsNotNone(alert.acknowledged_at)

    def test_unanswered_alert_goes_to_on_call_then_admins(self):
        self.order_critical()
        CriticalAlert.objects.update(created_at=timezone.now() - timedelta(minutes=3))
        with mock.patch('identity.sms.send_sms') as sms:
            self.assertEqual(escalate(), 1)
            sms.assert_called_once()
            self.assertEqual(sms.call_args.args[0], '+221338000000')
        CriticalAlert.objects.update(created_at=timezone.now() - timedelta(minutes=5))
        with mock.patch('identity.sms.send_sms') as sms:
            self.assertEqual(escalate(), 1)
            self.assertEqual(sms.call_args.args[0], '+221770000001')
            # L'administrateur général supervise : il est orienté vers le centre qui doit répondre.
            self.assertIn("Contactez le centre fournisseur", sms.call_args.args[1])
        with mock.patch('identity.sms.send_sms') as sms:
            self.assertEqual(escalate(), 0)  # plus de relance au-delà de l'administrateur

    def test_supervisor_sees_alert_but_cannot_acknowledge_it(self):
        self.order_critical()
        alert = CriticalAlert.objects.get()
        admin = api_client(self.admin)
        # Il la voit toujours...
        self.assertEqual([a['critical_alert_id'] for a in admin.get('/api/realtime/critical-alerts/').data], [alert.pk])
        # ... mais ne peut pas la marquer prise en charge (lecture seule).
        response = admin.post(f'/api/realtime/critical-alerts/{alert.pk}/ack/')
        self.assertEqual(response.status_code, 403)
        self.assertIn('Lecture seule', str(response.data['detail']))
        alert.refresh_from_db()
        self.assertIsNone(alert.acknowledged_at)
        # La relance continue donc vers la ligne de garde.
        CriticalAlert.objects.update(created_at=timezone.now() - timedelta(minutes=3))
        with mock.patch('identity.sms.send_sms') as sms:
            self.assertEqual(escalate(), 1)
            self.assertEqual(sms.call_args.args[0], '+221338000000')

    def test_manual_acknowledgement(self):
        self.order_critical()
        alert = CriticalAlert.objects.get()
        # L'hôpital qui commande ne peut pas accuser réception à la place du CNTS.
        self.assertEqual(
            api_client(self.hospital_manager).post(f'/api/realtime/critical-alerts/{alert.pk}/ack/').status_code, 404
        )
        response = api_client(self.cnts_manager).post(f'/api/realtime/critical-alerts/{alert.pk}/ack/')
        self.assertEqual(response.data['acknowledged'], True)
        with mock.patch('identity.sms.send_sms') as sms:
            CriticalAlert.objects.update(created_at=timezone.now() - timedelta(minutes=10))
            self.assertEqual(escalate(), 0)
            sms.assert_not_called()
