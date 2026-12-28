"""Enregistrement de l'utilisation : sessions par heure et comptes en ligne."""

from datetime import timedelta

from django.core.cache import cache
from django.db.models import F
from django.utils import timezone

from .models import UsageHour

# Un compte est « en ligne » s'il a appelé l'API dans les cinq dernières minutes.
ONLINE_SECONDS = 5 * 60
# Un jeton d'accès dure 30 minutes : qui est en ligne a forcément une session récente.
RECENT = timedelta(hours=2)


def _key(user_id):
    return f'team:online:{user_id}'


def record_session(user_id, moment):
    """Compte une session ouverte ou prolongée dans l'heure de ``moment``."""
    UsageHour.objects.update_or_create(
        user_id=user_id,
        hour=moment.replace(minute=0, second=0, microsecond=0),
        defaults={'sessions': F('sessions') + 1},
        create_defaults={'sessions': 1},
    )


def mark_online(user_id):
    cache.set(_key(user_id), 1, ONLINE_SECONDS)


def online_count():
    """Comptes en ligne, sans ceux de l'équipe."""
    recent = UsageHour.objects.filter(hour__gte=timezone.now() - RECENT, user__is_superuser=False)
    keys = [_key(pk) for pk in recent.values_list('user_id', flat=True).distinct()]
    return len(cache.get_many(keys)) if keys else 0
