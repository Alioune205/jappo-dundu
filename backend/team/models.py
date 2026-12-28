"""
Mesure de l'utilisation de la plateforme.

Une ligne par compte et par heure : combien de sessions ont été ouvertes ou
prolongées (le jeton d'accès dure 30 minutes). La table des jetons ne peut pas
servir de compteur : ``flushexpiredtokens`` la vide.
"""

from django.conf import settings
from django.db import models


class UsageHour(models.Model):
    """Sessions ouvertes ou prolongées par un compte pendant une heure."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    hour = models.DateTimeField(verbose_name="Heure", help_text="Début de l'heure mesurée.")
    sessions = models.PositiveIntegerField(default=0, verbose_name="Sessions")

    class Meta:
        verbose_name = "Heure d'utilisation"
        verbose_name_plural = "Heures d'utilisation"
        constraints = [models.UniqueConstraint(fields=['hour', 'user'], name='uniq_usage_hour_user')]

    def __str__(self):
        return f"{self.hour:%Y-%m-%d %H h} : {self.sessions}"
