"""
Mémoire de l'assistant du donneur : ce qu'il retient d'une conversation à l'autre.

Seulement des préférences dites par le donneur lui-même (centre préféré, jours
libres, transport…), jamais sa santé (voir memory.py). Le donneur les voit,
les efface ou coupe la mémoire depuis l'application (« Ce que l'assistant
retient »).

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

from django.conf import settings
from django.db import models


class DonorMemory(models.Model):
    """Une ligne par donneur : la mémoire est-elle active, et ce qu'elle contient."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        primary_key=True,
        related_name='assistant_memory',
        verbose_name="Donneur",
    )
    enabled = models.BooleanField(default=True, verbose_name="Mémoire active")
    # [{"id": "3f9a1c2b", "texte": "Préfère donner au CNTS.", "date": "2026-12-17"}], du plus ancien au plus récent.
    notes = models.JSONField(default=list, blank=True, verbose_name="Souvenirs")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Mis à jour le")

    class Meta:
        verbose_name = "Mémoire de l'assistant"
        verbose_name_plural = "Mémoires de l'assistant"

    def __str__(self):
        return f"Mémoire de {self.user} ({len(self.notes)})"
