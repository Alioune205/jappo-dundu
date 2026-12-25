"""
API REST de l'application Users.

- POST  /api/users/register/        inscription publique d'un citoyen (donneur)
- GET   /api/users/me/              compte connecté ; PATCH pour le modifier
- POST  /api/users/me/password/     changement de mot de passe
- /api/users/                       gestion des comptes (admin)
- /api/facilities/                  établissements de santé

Auteur : Ibrahima Khalilou Diallo
"""

import logging

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import generics, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from core.openapi import TokenPairResponse
from geo.search import nearest
from geo.serializers import NearbyQuerySerializer, parse_nearby_query
from ml.constants import REGION_CODES
from security.authentication import JappoDunduTokenObtainPairSerializer
from security.permissions import IsAdmin
from security.roles import Domain, Role, manages

from .filters import boolean_param, choice_param, int_param
from .models import CAPABILITIES, FacilityApplication, HealthFacility
from .permissions import is_admin
from .services import user_facility_id
from .serializers import (
    AccountSerializer,
    FacilityApplicationSerializer,
    FacilityTechnicalSerializer,
    HealthFacilitySerializer,
    NearbyFacilitySerializer,
    PasswordChangeSerializer,
    RegisterSerializer,
    UserAdminSerializer,
)

logger = logging.getLogger('jappo_dundu.users')

User = get_user_model()

ROLE_CODES = tuple(role.value for role in Role)
# Filtre « personnel » : tous les comptes sauf ceux des donneurs.
STAFF_FILTER = 'staff'
FACILITY_TYPE_CODES = tuple(HealthFacility.FacilityType.values)


def token_pair(user):
    """Paire access/refresh avec les mêmes claims que POST /api/auth/token/."""
    refresh = JappoDunduTokenObtainPairSerializer.get_token(user)
    return {'access': str(refresh.access_token), 'refresh': str(refresh)}


class RegistrationThrottle(AnonRateThrottle):
    """Anti-abus : 20 inscriptions par heure et par adresse IP."""

    scope = 'register'
    rate = '20/hour'


class RegisterView(generics.CreateAPIView):
    """Inscription d'un citoyen donneur ; renvoie aussi ses tokens.

    POST /api/users/register/
    {"username", "password", "first_name", "last_name", "phone_number",
     "region", "accept_terms": true, "email" (facultatif)}
    """

    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]
    # Un token invalide envoyé par erreur ne doit pas bloquer l'inscription.
    authentication_classes = []

    def get_throttles(self):
        return [*super().get_throttles(), RegistrationThrottle()]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {**token_pair(user), 'user': AccountSerializer(user).data},
            status=status.HTTP_201_CREATED,
        )


class AccountView(generics.RetrieveUpdateAPIView):
    """Compte de l'utilisateur connecté.

    GET   /api/users/me/
    PATCH /api/users/me/  {"first_name", "last_name", "email", "phone_number", "region"}
    """

    serializer_class = AccountSerializer
    permission_classes = [IsAuthenticated]
    throttle_scope = 'credential_check'
    http_method_names = ['get', 'patch', 'head', 'options']

    def get_object(self):
        return self.request.user

    def get_throttles(self):
        # Le mot de passe actuel accompagne un changement de téléphone ou d'e-mail : essais limités.
        if 'current_password' in self.request.data:
            return [*super().get_throttles(), ScopedRateThrottle()]
        return super().get_throttles()


class PasswordChangeView(APIView):
    """Change le mot de passe et ferme les autres sessions.

    POST /api/users/me/password/  {"current_password", "new_password"}
    Tous les refresh tokens existants sont révoqués ; une nouvelle paire
    est renvoyée pour la session courante.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = 'credential_check'

    def get_throttles(self):
        return [*super().get_throttles(), ScopedRateThrottle()]

    @extend_schema(
        summary="Changer son mot de passe (ferme les autres sessions)",
        request=PasswordChangeSerializer,
        responses=TokenPairResponse,
    )
    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        logger.info("Mot de passe modifié : user=%s", user.pk)
        return Response(
            {
                'detail': "Mot de passe modifié. Les autres sessions sont fermées.",
                **token_pair(user),
            },
            status=status.HTTP_200_OK,
        )


class UserAdminViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Gestion des comptes (administrateurs uniquement).

    GET   /api/users/   ?role=hospital_staff (ou staff : tous sauf les donneurs) &facility=3 &region=dakar
                        &is_active=true &search=diallo
    POST  /api/users/   création d'un compte avec son rôle
    GET   /api/users/<id>/
    PATCH /api/users/<id>/  (rôle, établissement, activation, mot de passe...)

    Pas de suppression : désactiver le compte (``is_active: false``)
    conserve l'historique et révoque ses sessions.
    """

    serializer_class = UserAdminSerializer
    permission_classes = [IsAdmin]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']
    lookup_value_regex = r'\d+'

    def get_queryset(self):
        params = self.request.query_params
        queryset = (
            User.objects.select_related('profile__facility')
            .prefetch_related('groups')
            .order_by('username')
        )

        role = choice_param(params, 'role', (*ROLE_CODES, STAFF_FILTER))
        if role == STAFF_FILTER:
            donors = Q(is_staff=False, is_superuser=False, groups__name=Role.DONOR)
            queryset = queryset.exclude(pk__in=User.objects.filter(donors).values('pk'))
        elif role == Role.ADMIN:
            queryset = queryset.filter(Q(is_staff=True) | Q(is_superuser=True))
        elif role:
            queryset = queryset.filter(groups__name=role)
        facility = int_param(params, 'facility')
        if facility is not None:
            queryset = queryset.filter(profile__facility_id=facility)
        region = choice_param(params, 'region', REGION_CODES)
        if region:
            queryset = queryset.filter(profile__region=region)
        is_active = boolean_param(params, 'is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active)
        search = params.get('search', '').strip()
        if search:
            queryset = queryset.filter(
                Q(username__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(email__icontains=search)
                | Q(profile__phone_number__icontains=search)
            )
        return queryset.distinct()


class HealthFacilityViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Établissements de santé.

    GET   /api/facilities/  ?region=dakar &facility_type=hospital &search=fann
                            &is_active=false (admin)
    GET   /api/facilities/nearest/ ?latitude=&longitude= &radius_km=50 &limit=10
                                   &facility_type=hospital
    POST  /api/facilities/          (admin)
    PATCH /api/facilities/<id>/     (admin ; ``is_active: false`` pour retirer)

    Lecture ouverte à tout utilisateur connecté (cartes web et mobile).
    """

    serializer_class = HealthFacilitySerializer
    http_method_names = ['get', 'post', 'patch', 'head', 'options']
    lookup_value_regex = r'\d+'
    default_radius_km = 50.0

    def get_permissions(self):
        if self.action in ('create', 'partial_update', 'update'):
            return [IsAdmin()]
        return [IsAuthenticated()]

    def get_queryset(self):
        params = self.request.query_params
        queryset = HealthFacility.objects.all()

        # Seul l'admin voit (et peut filtrer) les établissements désactivés ;
        # une recherche de proximité ne porte que sur les actifs par défaut.
        if is_admin(self.request.user):
            default = True if self.action == 'nearest' else None
            is_active = boolean_param(params, 'is_active', default=default)
            if is_active is not None:
                queryset = queryset.filter(is_active=is_active)
        else:
            queryset = queryset.filter(is_active=True)

        region = choice_param(params, 'region', REGION_CODES)
        if region:
            queryset = queryset.filter(region=region)
        facility_type = choice_param(params, 'facility_type', FACILITY_TYPE_CODES)
        if facility_type:
            queryset = queryset.filter(facility_type=facility_type)
        search = params.get('search', '').strip()
        if search:
            queryset = queryset.filter(Q(name__icontains=search) | Q(city__icontains=search))
        return queryset.order_by('name')

    @action(detail=True, methods=['get', 'patch'])
    def technical(self, request, pk=None):
        """Plateau technique et téléphone de garde, déclarés par l'établissement lui-même.

        GET/PATCH /api/facilities/<id>/technical/ {"capabilities": [...], "on_call_phone"}
        Écriture : administrateur général, ou administrateur (lits, sang)
        rattaché à cet établissement.
        """
        facility = self.get_object()
        if request.method == 'PATCH':
            own = user_facility_id(request.user) == facility.pk and any(
                manages(request.user, domain) for domain in Domain
            )
            if not (is_admin(request.user) or own):
                raise PermissionDenied("Seul le personnel de cet établissement déclare son plateau technique.")
            serializer = FacilityTechnicalSerializer(facility, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
        return Response(
            {
                **FacilityTechnicalSerializer(facility).data,
                'available': [{'code': code, 'label': label} for code, label in CAPABILITIES],
            }
        )

    @extend_schema(
        summary="Établissements les plus proches d'un point",
        parameters=[NearbyQuerySerializer],
        responses=NearbyFacilitySerializer(many=True),
    )
    @action(detail=False, methods=['get'], pagination_class=None)
    def nearest(self, request):
        query = parse_nearby_query(request.query_params, default_radius_km=self.default_radius_km)
        facilities = nearest(
            self.get_queryset(),
            query['point'],
            radius_m=query['radius_m'],
            limit=query['limit'],
        )
        return Response(NearbyFacilitySerializer(facilities, many=True).data)


class FacilityApplicationViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    """Adhésion d'un établissement au réseau.

    POST /api/facilities/applications/            formulaire public (limité par adresse IP)
    GET  /api/facilities/applications/ ?status=   administrateur général
    POST /api/facilities/applications/<id>/approve/ {"latitude", "longitude"} : crée l'établissement
    POST /api/facilities/applications/<id>/reject/  {"note"}
    """

    serializer_class = FacilityApplicationSerializer
    queryset = FacilityApplication.objects.all()
    throttle_scope = 'facility_application'

    def get_permissions(self):
        return [AllowAny()] if self.action == 'create' else [IsAdmin()]

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.action == 'create' else super().get_throttles()

    def get_queryset(self):
        status_filter = self.request.query_params.get('status')
        queryset = FacilityApplication.objects.all()
        return queryset.filter(status=status_filter) if status_filter else queryset

    def _pending(self):
        application = self.get_object()
        if application.status != FacilityApplication.Status.PENDING:
            raise ValidationError({'status': ["Cette demande a déjà été traitée."]})
        return application

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        application = self._pending()
        latitude = request.data.get('latitude', application.latitude)
        longitude = request.data.get('longitude', application.longitude)
        if latitude in (None, '') or longitude in (None, ''):
            raise ValidationError({'latitude': ["Position de l'établissement requise pour le valider."]})
        facility = HealthFacilitySerializer(
            data={
                'name': application.name,
                'facility_type': application.facility_type,
                'region': application.region,
                'city': application.city,
                'address': application.address,
                'phone_number': application.contact_phone,
                'latitude': latitude,
                'longitude': longitude,
            }
        )
        facility.is_valid(raise_exception=True)
        application.status = FacilityApplication.Status.APPROVED
        application.facility = facility.save()
        application.reviewed_at = timezone.now()
        application.save()
        return Response(self.get_serializer(application).data)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        application = self._pending()
        application.status = FacilityApplication.Status.REJECTED
        application.review_note = str(request.data.get('note', ''))[:255]
        application.reviewed_at = timezone.now()
        application.save()
        return Response(self.get_serializer(application).data)
