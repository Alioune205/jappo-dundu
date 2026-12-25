"""
Base des pages de l'administration Django consultées sans être modifiées.
"""

from django.contrib import admin


class ReadOnlyMixin:
    """Consultation seule, même pour un superutilisateur.

    Les données métier (lits, sang) ne s'écrivent que par l'API, qui applique le
    périmètre de chacun, tient les compteurs à jour et prévient les personnes concernées.
    """

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class ReadOnlyAdmin(ReadOnlyMixin, admin.ModelAdmin):
    """Page de liste et de détail en consultation seule."""
