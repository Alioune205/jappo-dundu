"""
Routes de récupération de compte et de connexion sociale (montées sous /api/auth/).

POST /api/auth/password-reset/          {"identifier"}                          → 202
POST /api/auth/password-reset/confirm/  {"identifier", "code", "new_password"}  → 200 + jetons
     (sans jetons si la double authentification est active : se connecter)
POST /api/auth/social/<google|facebook|apple>/
     google   : {"id_token"}
     apple    : {"identity_token", "first_name"?, "last_name"?}
     facebook : {"access_token"}                                               → 200 + jetons
POST /api/auth/social/link/             {"phone_number", "password"}            → 200 + jetons
     (session ouverte par Google ou Apple : relie cette connexion au compte existant)

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from core.openapi import DetailResponse, TokenPairResponse
from security.authentication import JappoDunduTokenObtainPairSerializer
from security.models import TwoFactor
from users.views import token_pair

from . import services
from .social import SocialAuthError, verify

RESET_SENT = (
    "Si un compte correspond, un code à 6 chiffres vient d'être envoyé par SMS "
    "(et par e-mail s'il est renseigné). Il expire dans 15 minutes."
)


SECOND_FACTOR_REQUIRED = (
    "Ce compte est protégé par une double authentification : "
    "connectez-vous avec votre numéro et votre mot de passe."
)


def has_second_factor(user):
    return TwoFactor.objects.filter(user=user, confirmed_at__isnull=False).exists()


class ScopedView(APIView):
    """Vue publique avec limitation de débit dédiée (``throttle_scope``)."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get_throttles(self):
        return [*super().get_throttles(), ScopedRateThrottle()]


class ResetRequestSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254)


class ResetConfirmSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254)
    code = serializers.CharField(max_length=6, min_length=6)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)


class PasswordResetRequestView(ScopedView):
    """Demande d'un code. Réponse identique que le compte existe ou non."""

    throttle_scope = 'password_reset'

    @extend_schema(
        summary="Demander un code de réinitialisation",
        request=ResetRequestSerializer,
        responses={202: DetailResponse},
        auth=[],
    )
    def post(self, request):
        serializer = ResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.request_reset(serializer.validated_data['identifier'])
        return Response({'detail': RESET_SENT}, status=status.HTTP_202_ACCEPTED)


class PasswordResetConfirmView(ScopedView):
    """Nouveau mot de passe avec le code reçu ; ouvre une session, sauf double authentification."""

    throttle_scope = 'password_reset_confirm'

    @extend_schema(
        summary="Choisir un nouveau mot de passe avec le code reçu",
        request=ResetConfirmSerializer,
        responses=TokenPairResponse,
        auth=[],
    )
    def post(self, request):
        serializer = ResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            user = services.confirm_reset(data['identifier'], data['code'], data['new_password'])
        except services.ResetError as exc:
            raise serializers.ValidationError({'code': [str(exc)]}) from exc
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'new_password': list(exc.messages)}) from exc
        if has_second_factor(user):
            # Le code reçu ne remplace pas le second facteur : la connexion le demandera.
            return Response({'detail': "Mot de passe modifié. Connectez-vous."})
        return Response({'detail': "Mot de passe modifié. Vous êtes connecté.", **token_pair(user)})


class SocialLoginView(ScopedView):
    """Connexion (ou inscription) par Google, Facebook ou Apple."""

    throttle_scope = 'login'

    @extend_schema(
        summary="Connexion par Google, Facebook ou Apple",
        request=inline_serializer(
            'SocialLoginRequest',
            fields={
                'id_token': serializers.CharField(required=False, help_text="Google."),
                'access_token': serializers.CharField(required=False, help_text="Facebook."),
                'identity_token': serializers.CharField(required=False, help_text="Apple."),
                'first_name': serializers.CharField(required=False),
                'last_name': serializers.CharField(required=False),
            },
        ),
        responses={
            200: inline_serializer(
                'SocialLoginResponse',
                fields={
                    'access': serializers.CharField(),
                    'refresh': serializers.CharField(),
                    'created': serializers.BooleanField(),
                    'profile_complete': serializers.BooleanField(),
                },
            ),
            201: None,
            400: DetailResponse,
        },
        auth=[],
    )
    def post(self, request, provider):
        try:
            identity = verify(provider, request.data if isinstance(request.data, dict) else {})
            user, created = services.social_login(identity)
        except SocialAuthError as exc:
            return Response({'detail': exc.message}, status=exc.status)
        if has_second_factor(user):
            # Google ne remplace pas le second facteur : la connexion par mot de passe le demande.
            return Response({'detail': SECOND_FACTOR_REQUIRED}, status=status.HTTP_403_FORBIDDEN)
        return Response(
            {
                **token_pair(user),
                'created': created,
                # Téléphone et région manquent après une inscription sociale : l'application les demande.
                'profile_complete': services.profile_complete(user),
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class IpScopedRateThrottle(ScopedRateThrottle):
    """Quota par adresse IP même connecté : plusieurs comptes Google ne donnent pas plus d'essais."""

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class SocialLinkSerializer(serializers.Serializer):
    phone_number = serializers.CharField(max_length=20)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)


class SocialLinkView(APIView):
    """Donneur déjà inscrit par téléphone : relie sa connexion Google à ce compte.

    Le mot de passe du compte existant est exigé ; le numéro seul ne prouve rien.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = 'login'

    def get_throttles(self):
        return [*super().get_throttles(), IpScopedRateThrottle()]

    @extend_schema(
        summary="Relier la connexion Google ou Apple à un compte existant",
        request=SocialLinkSerializer,
        responses=TokenPairResponse,
    )
    def post(self, request):
        serializer = SocialLinkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        login = JappoDunduTokenObtainPairSerializer(
            data={'username': data['phone_number'], 'password': data['password']}, context={'request': request}
        )
        try:
            login.is_valid(raise_exception=True)
        except AuthenticationFailed as exc:
            # 400 et non 401 : la session en cours est valable, c'est la saisie qui ne l'est pas.
            code = exc.detail.get('code') if isinstance(exc.detail, dict) else ''
            message = SECOND_FACTOR_REQUIRED if code == 'otp_required' else "Mot de passe incorrect."
            raise serializers.ValidationError({'password': [message]}) from exc
        try:
            services.link_existing_account(request.user, login.user)
        except SocialAuthError as exc:
            return Response({'detail': exc.message}, status=exc.status)
        tokens = login.validated_data
        return Response({'detail': "Votre compte est relié.", 'access': tokens['access'], 'refresh': tokens['refresh']})
