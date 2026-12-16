"""
Journal de l'assistant : chaque question, ce qui a été consulté, l'avis de
l'utilisateur. Sert à la traçabilité (qui a demandé quoi, sur quelles
sources) et à l'amélioration (questions mal comprises, réponses jugées
inutiles), sans stocker les chiffres renvoyés.
"""

from django.conf import settings
from django.db import models


class AssistantExchange(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='assistant_exchanges', verbose_name="Utilisateur"
    )
    question = models.CharField(max_length=500, verbose_name="Question")
    kind = models.CharField(max_length=20, verbose_name="Type de réponse")
    topics = models.JSONField(default=list, blank=True, verbose_name="Domaines consultés")
    sources = models.JSONField(default=list, blank=True, verbose_name="Sources citées")
    generated_by = models.CharField(max_length=40, default='rules', verbose_name="Rédaction")
    latency_ms = models.PositiveIntegerField(default=0, verbose_name="Durée (ms)")
    helpful = models.BooleanField(null=True, blank=True, verbose_name="Réponse utile")
    feedback = models.CharField(max_length=500, blank=True, verbose_name="Commentaire")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Posée le")

    class Meta:
        verbose_name = "Échange avec l'assistant"
        verbose_name_plural = "Échanges avec l'assistant"
        ordering = ['-created_at']
        indexes = [models.Index(fields=['kind', 'created_at'], name='idx_assistant_kind_date')]

    def __str__(self):
        return f"{self.user} — {self.question[:60]}"
