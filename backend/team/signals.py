"""Chaque jeton de rafraîchissement émis est une session ouverte (connexion) ou prolongée (rotation)."""

from django.db.models.signals import post_save
from django.dispatch import receiver
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from .usage import record_session


@receiver(post_save, sender=OutstandingToken, dispatch_uid='team.record_session')
def count_session(sender, instance, created, raw=False, **kwargs):
    if created and not raw and instance.user_id and instance.created_at:
        record_session(instance.user_id, instance.created_at)
