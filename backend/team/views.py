"""GET /api/team/dashboard/ ?period=7|30|all&facility=<id> — tableau de bord de l'équipe."""

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import json_object
from users.filters import choice_param, int_param
from users.models import HealthFacility

from .permissions import IsTeam
from .stats import PERIODS, dashboard


class TeamDashboardView(APIView):
    """Utilisation de la plateforme : comptes, pics, sessions, activité. Totaux seulement, aucun nom."""

    permission_classes = [IsTeam]

    @extend_schema(
        summary="Tableau de bord de l'équipe",
        parameters=[
            OpenApiParameter('period', str, enum=list(PERIODS), description="Derniers jours, ou « all » (30 par défaut)."),
            OpenApiParameter('facility', int, description="Un seul établissement (tout le réseau par défaut)."),
        ],
        responses=json_object("Totaux et séries de la période, sans donnée personnelle."),
    )
    def get(self, request):
        period = choice_param(request.query_params, 'period', tuple(PERIODS)) or '30'
        facility = int_param(request.query_params, 'facility')
        if facility and not HealthFacility.objects.filter(pk=facility, is_active=True).exists():
            raise ValidationError({'facility': ["Établissement inconnu."]})
        return Response(dashboard(period, facility))
