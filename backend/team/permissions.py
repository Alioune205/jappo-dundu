"""Accès réservé à l'équipe qui a construit la plateforme."""

from rest_framework.permissions import BasePermission


class IsTeam(BasePermission):
    """Super administrateur (``createsuperuser``).

    Distinct de l'administrateur général (``is_staff``, ministère), qui supervise
    le réseau mais n'a pas à voir l'usage de la plateforme.
    """

    message = "Réservé à l'équipe Jappo Dundu."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_superuser)
