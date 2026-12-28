"""
Sérialiseurs de l'application Users (web et mobile).

Conventions communes aux modules métier :
- chaque champ à choix est accompagné de son libellé ``<champ>_display`` ;
- une relation est lue sous forme d'objet imbriqué (``facility``) et
  écrite par identifiant (``facility_id``) ;
- les positions sont des nombres décimaux ``latitude``/``longitude``.

Auteur : Ibrahima Khalilou Diallo
"""

from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from geo.serializers import distance_km
from ml.constants import REGIONS
from security import audit
from security.roles import FACILITY_ROLES, Role, get_user_roles, primary_role

from . import services
from .models import CAPABILITIES, FacilityApplication, HealthFacility, UserProfile
from .validators import normalize_phone_number

User = get_user_model()

ROLE_CHOICES = [(role.value, role.value) for role in Role]

_Type = HealthFacility.FacilityType
# Établissement obligatoire, et types acceptés, pour chaque rôle rattaché.
FACILITY_TYPES_BY_ROLE = {
    Role.BED_MANAGER: frozenset({_Type.HOSPITAL, _Type.HEALTH_CENTER, _Type.CLINIC}),
    Role.BLOOD_MANAGER: frozenset({_Type.BLOOD_BANK, _Type.HOSPITAL, _Type.HEALTH_CENTER, _Type.CLINIC}),
    Role.HOSPITAL_STAFF: frozenset(_Type.values),
}
ROLE_LABELS = {
    Role.BED_MANAGER: "l'administrateur des lits",
    Role.BLOOD_MANAGER: "l'administrateur du sang",
    Role.HOSPITAL_STAFF: "le personnel hospitalier",
}

DUPLICATE_PHONE = "Ce numéro de téléphone est déjà utilisé."
DUPLICATE_EMAIL = "Cette adresse e-mail est déjà utilisée."
DUPLICATE_USERNAME = "Ce nom d'utilisateur est déjà pris."
CURRENT_PASSWORD_REQUIRED = (
    "Saisissez votre mot de passe actuel pour modifier votre téléphone ou votre e-mail."
)


def _django_errors(exc):
    return serializers.ValidationError(list(exc.messages))


class PhoneNumberField(serializers.CharField):
    """Numéro sénégalais, normalisé au format +221XXXXXXXXX."""

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if value == '':
            return value
        try:
            return normalize_phone_number(value)
        except DjangoValidationError as exc:
            raise _django_errors(exc) from exc


class RoleField(serializers.ChoiceField):
    """Rôle principal de l'utilisateur (lu à partir de ses rôles)."""

    def __init__(self, **kwargs):
        super().__init__(choices=ROLE_CHOICES, **kwargs)

    def get_attribute(self, instance):
        return primary_role(get_user_roles(instance))

    def to_internal_value(self, data):
        return Role(super().to_internal_value(data))


# =============================================================
# ÉTABLISSEMENTS
# =============================================================


class CapabilitiesField(serializers.ListField):
    """Plateau technique : codes connus, sans doublon, dans l'ordre du référentiel."""

    child = serializers.ChoiceField(choices=CAPABILITIES)

    def to_internal_value(self, data):
        codes = set(super().to_internal_value(data))
        return [code for code, _ in CAPABILITIES if code in codes]


class FacilityTechnicalSerializer(serializers.ModelSerializer):
    """Ce que le personnel d'un établissement déclare lui-même : plateau technique, garde."""

    on_call_phone = PhoneNumberField(required=False, allow_blank=True)
    capabilities = CapabilitiesField(required=False)

    class Meta:
        model = HealthFacility
        fields = ['capabilities', 'on_call_phone', 'opening_hours']


class HealthFacilitySummarySerializer(serializers.ModelSerializer):
    """Établissement en version courte (objets imbriqués, cartes)."""

    facility_type_display = serializers.CharField(
        source='get_facility_type_display', read_only=True
    )
    region_display = serializers.CharField(source='get_region_display', read_only=True)

    class Meta:
        model = HealthFacility
        fields = [
            'id',
            'name',
            'facility_type',
            'facility_type_display',
            'region',
            'region_display',
            'city',
            'phone_number',
            'on_call_phone',
            'opening_hours',
            'capabilities',
            'latitude',
            'longitude',
        ]
        read_only_fields = fields


class NearbyFacilitySerializer(HealthFacilitySummarySerializer):
    """Établissement trouvé par une recherche de proximité."""

    distance_km = serializers.SerializerMethodField()

    class Meta(HealthFacilitySummarySerializer.Meta):
        fields = [*HealthFacilitySummarySerializer.Meta.fields, 'address', 'distance_km']
        read_only_fields = fields

    def get_distance_km(self, obj) -> float | None:
        return distance_km(obj)


class HealthFacilitySerializer(serializers.ModelSerializer):
    """Établissement complet (consultation et administration)."""

    facility_type_display = serializers.CharField(
        source='get_facility_type_display', read_only=True
    )
    region_display = serializers.CharField(source='get_region_display', read_only=True)
    phone_number = PhoneNumberField(required=False, allow_blank=True)
    on_call_phone = PhoneNumberField(required=False, allow_blank=True)
    capabilities = CapabilitiesField(required=False)

    class Meta:
        model = HealthFacility
        fields = [
            'id',
            'name',
            'facility_type',
            'facility_type_display',
            'region',
            'region_display',
            'city',
            'address',
            'phone_number',
            'on_call_phone',
            'opening_hours',
            'capabilities',
            'latitude',
            'longitude',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_name(self, value):
        return " ".join(value.split())

    def validate(self, attrs):
        name = attrs.get('name', getattr(self.instance, 'name', None))
        region = attrs.get('region', getattr(self.instance, 'region', None))
        duplicates = HealthFacility.objects.filter(name__iexact=name, region=region)
        if self.instance is not None:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError(
                {'name': "Un établissement porte déjà ce nom dans cette région."}
            )
        return attrs


# =============================================================
# COMPTES
# =============================================================


class AccountSerializer(serializers.ModelSerializer):
    """Compte de l'utilisateur connecté (GET/PATCH /api/users/me/)."""

    full_name = serializers.SerializerMethodField()
    phone_number = PhoneNumberField(source='profile.phone_number', required=False)
    region = serializers.ChoiceField(source='profile.region', choices=REGIONS, required=False)
    region_display = serializers.CharField(source='profile.get_region_display', read_only=True)
    role = RoleField(read_only=True)
    roles = serializers.SerializerMethodField()
    # Équipe Jappo Dundu (super administrateur) : ouvre le tableau de bord de l'équipe sur le web.
    is_team = serializers.BooleanField(source='is_superuser', read_only=True)
    facility = HealthFacilitySummarySerializer(source='profile.facility', read_only=True)
    # Exigé pour remplacer un téléphone ou un e-mail déjà renseigné : ce sont
    # l'identifiant de connexion et les canaux de réinitialisation du mot de
    # passe. Sans cela, une session volée quelques minutes suffirait à prendre
    # le compte définitivement.
    current_password = serializers.CharField(
        write_only=True, required=False, trim_whitespace=False, style={'input_type': 'password'}
    )
    # Compte créé par Google ou Apple : les conditions sont acceptées en complétant le profil.
    accept_terms = serializers.BooleanField(write_only=True, required=False)

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'email',
            'first_name',
            'last_name',
            'full_name',
            'phone_number',
            'region',
            'region_display',
            'role',
            'roles',
            'is_team',
            'facility',
            'date_joined',
            'last_login',
            'current_password',
            'accept_terms',
        ]
        read_only_fields = ['id', 'username', 'date_joined', 'last_login']

    def to_representation(self, instance):
        if not hasattr(instance, 'profile'):
            # Compte sans profil (ex. createsuperuser) : profil vide, non enregistré.
            instance.profile = UserProfile(user=instance)
        return super().to_representation(instance)

    def get_full_name(self, obj) -> str:
        return obj.get_full_name() or obj.get_username()

    def get_roles(self, obj) -> list[str]:
        return sorted(get_user_roles(obj))

    def validate_email(self, value):
        duplicates = User.objects.filter(email__iexact=value)
        if self.instance is not None:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if value and duplicates.exists():
            raise serializers.ValidationError(DUPLICATE_EMAIL)
        return value

    def validate_phone_number(self, value):
        if not value:
            return None
        duplicates = UserProfile.objects.filter(phone_number=value)
        if self.instance is not None:
            duplicates = duplicates.exclude(user=self.instance)
        if duplicates.exists():
            raise serializers.ValidationError(DUPLICATE_PHONE)
        return value

    def validate(self, attrs):
        current_password = attrs.pop('current_password', None)
        instance = self.instance
        if instance is not None and self._changes_recovery_channel(instance, attrs):
            if not instance.has_usable_password():
                raise serializers.ValidationError(
                    {
                        'current_password': [
                            "Définissez d'abord un mot de passe (« Mot de passe oublié ») "
                            "pour modifier votre téléphone ou votre e-mail."
                        ]
                    }
                )
            if not current_password or not instance.check_password(current_password):
                raise serializers.ValidationError({'current_password': [CURRENT_PASSWORD_REQUIRED]})
        return attrs

    @staticmethod
    def _changes_recovery_channel(instance, attrs):
        """Remplace-t-on un téléphone ou un e-mail déjà renseigné ?

        Une première saisie (champ vide) reste libre : c'est le cas d'un compte
        créé par connexion sociale qui complète son profil.
        """
        new_email = attrs.get('email')
        old_email = instance.email or ''
        if new_email is not None and old_email and new_email.lower() != old_email.lower():
            return True
        profile_data = attrs.get('profile', {})
        if 'phone_number' in profile_data:
            old_phone = services.get_profile(instance).phone_number
            if old_phone and profile_data['phone_number'] != old_phone:
                return True
        return False

    def update(self, instance, validated_data):
        accepts_terms = validated_data.pop('accept_terms', False)
        profile_data = validated_data.pop('profile', {})
        new_email = validated_data.get('email')
        if new_email is not None and new_email.lower() != (instance.email or '').lower():
            # Adresse saisie, jamais prouvée : elle ne doit pas permettre de rattacher une connexion sociale.
            profile_data['email_verified'] = False
        try:
            with transaction.atomic():
                for attr, value in validated_data.items():
                    setattr(instance, attr, value)
                instance.save()
                profile = services.get_profile(instance)
                for attr, value in profile_data.items():
                    setattr(profile, attr, value)
                profile.save()
                if accepts_terms and profile.terms_accepted_at is None:
                    services.record_terms_acceptance(instance)
        except IntegrityError as exc:
            # Course entre deux requêtes : la contrainte d'unicité a tranché.
            raise serializers.ValidationError({'phone_number': [DUPLICATE_PHONE]}) from exc
        return instance


class UserAdminSerializer(AccountSerializer):
    """Gestion des comptes par un administrateur (/api/users/)."""

    password = serializers.CharField(
        write_only=True,
        required=False,
        trim_whitespace=False,
        style={'input_type': 'password'},
    )
    role = RoleField(required=False)
    # L'administrateur modifie le compte d'un tiers : pas de mot de passe actuel.
    current_password = None
    # Le consentement ne se donne pas à la place d'un autre.
    accept_terms = None
    facility_id = serializers.PrimaryKeyRelatedField(
        source='profile.facility',
        queryset=HealthFacility.objects.all(),
        allow_null=True,
        required=False,
        write_only=True,
    )

    class Meta(AccountSerializer.Meta):
        fields = [
            *(f for f in AccountSerializer.Meta.fields if f not in ('current_password', 'accept_terms')),
            'password',
            'facility_id',
            'is_active',
        ]
        read_only_fields = ['id', 'date_joined', 'last_login']
        extra_kwargs = {
            'username': {'validators': [UnicodeUsernameValidator()]},
            'first_name': {'required': False},
            'last_name': {'required': False},
        }

    def validate_username(self, value):
        duplicates = User.objects.filter(username__iexact=value)
        if self.instance is not None:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError(DUPLICATE_USERNAME)
        return value

    def validate(self, attrs):
        instance = self.instance
        profile_data = attrs.setdefault('profile', {})

        if instance is None:
            for field in ('password', 'role'):
                if field not in attrs:
                    raise serializers.ValidationError({field: ["Ce champ est obligatoire."]})
            role = attrs['role']
            facility = profile_data.get('facility')
        else:
            role = attrs.get('role') or primary_role(get_user_roles(instance))
            facility = profile_data.get('facility', services.get_profile(instance).facility)

        if role not in FACILITY_ROLES:
            if profile_data.get('facility') is not None:
                raise serializers.ValidationError(
                    {
                        'facility_id': [
                            "Seuls les administrateurs spécialisés et le personnel hospitalier "
                            "sont rattachés à un établissement."
                        ]
                    }
                )
            profile_data['facility'] = facility = None
        allowed_types = FACILITY_TYPES_BY_ROLE.get(role)
        if allowed_types is not None:
            if facility is None:
                raise serializers.ValidationError(
                    {'facility_id': [f"Obligatoire pour {ROLE_LABELS[role]}."]}
                )
            if facility.facility_type not in allowed_types:
                kinds = ', '.join(sorted(_Type(t).label for t in allowed_types))
                raise serializers.ValidationError(
                    {'facility_id': [f"Établissement incompatible avec ce rôle (attendu : {kinds})."]}
                )
        if 'facility' in profile_data and facility is not None and not facility.is_active:
            raise serializers.ValidationError(
                {'facility_id': ["Cet établissement est désactivé."]}
            )

        if instance is not None:
            self._check_admin_safeguards(instance, attrs, role)
        self._check_password(instance, attrs)
        return attrs

    def _check_admin_safeguards(self, instance, attrs, role):
        request = self.context.get('request')
        if instance.is_superuser and not (request is not None and request.user.is_superuser):
            raise PermissionDenied("Seul un superutilisateur modifie ce compte.")
        if request is not None and instance.pk == request.user.pk:
            if role != Role.ADMIN:
                raise serializers.ValidationError(
                    {'role': ["Vous ne pouvez pas retirer votre propre rôle d'administrateur."]}
                )
            if attrs.get('is_active') is False:
                raise serializers.ValidationError(
                    {'is_active': ["Vous ne pouvez pas désactiver votre propre compte."]}
                )
        if instance.is_superuser and role != Role.ADMIN:
            raise serializers.ValidationError(
                {'role': ["Le rôle d'un superutilisateur ne peut pas être modifié."]}
            )

    def _check_password(self, instance, attrs):
        password = attrs.get('password')
        if password is None:
            return
        candidate = instance or User(
            username=attrs.get('username', ''),
            email=attrs.get('email', ''),
            first_name=attrs.get('first_name', ''),
            last_name=attrs.get('last_name', ''),
        )
        try:
            password_validation.validate_password(password, user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': list(exc.messages)}) from exc

    def create(self, validated_data):
        profile_data = validated_data.pop('profile', {})
        profile_data['phone_number'] = profile_data.get('phone_number') or None
        try:
            user = services.create_account(
                username=validated_data.pop('username'),
                password=validated_data.pop('password'),
                role=validated_data.pop('role'),
                profile=profile_data,
                **validated_data,
            )
        except IntegrityError as exc:
            raise serializers.ValidationError(
                "Nom d'utilisateur ou téléphone déjà utilisé."
            ) from exc
        self._audit('user.created', user, role=primary_role(get_user_roles(user)))
        return user

    def _audit(self, action, user, **detail):
        facility = services.get_profile(user).facility
        audit.record(self.context.get('request'), action, user, facility=facility, **detail)

    def update(self, instance, validated_data):
        role = validated_data.pop('role', None)
        password = validated_data.pop('password', None)
        was_active = instance.is_active
        old_role = primary_role(get_user_roles(instance))
        old_facility_id = services.get_profile(instance).facility_id
        role_changed = role is not None and role != old_role
        with transaction.atomic():
            if password:
                instance.set_password(password)
            instance = super().update(instance, validated_data)
            if role is not None:
                services.set_role(instance, role)
        facility_changed = services.get_profile(instance).facility_id != old_facility_id
        # Les jetons portent les rôles (claims) et les WebSockets ouverts gardent
        # le périmètre du moment : un changement de droits ferme les sessions.
        if password or not instance.is_active or role_changed or facility_changed:
            services.revoke_refresh_tokens(instance)
        if role_changed or facility_changed:
            self._audit('user.role_changed', instance, old_role=old_role, role=role or old_role)
        if password:
            self._audit('user.password_reset', instance)
        if was_active != instance.is_active:
            self._audit('user.reactivated' if instance.is_active else 'user.deactivated', instance)
        return instance


class RegisterSerializer(serializers.Serializer):
    """Inscription publique d'un citoyen (rôle donneur)."""

    username = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={'input_type': 'password'}
    )
    email = serializers.EmailField(required=False, allow_blank=True, max_length=254)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    phone_number = PhoneNumberField()
    region = serializers.ChoiceField(choices=REGIONS)
    accept_terms = serializers.BooleanField(
        write_only=True,
        help_text="Conditions d'utilisation et politique de confidentialité acceptées (obligatoire, horodaté).",
    )
    # Profil donneur saisi pendant l'inscription (groupe, sexe, naissance, poids) :
    # créé avec le compte, il n'est plus redemandé à l'ouverture de l'application.
    donor = serializers.DictField(
        required=False,
        write_only=True,
        help_text="Champs de PUT /api/sang/donors/me/ (facultatif).",
    )

    def validate_accept_terms(self, value):
        if not value:
            raise serializers.ValidationError("Acceptez les conditions pour créer votre compte.")
        return value

    def validate_donor(self, value):
        from sang.serializers import DonorSerializer

        donor = DonorSerializer(data=value)
        if not donor.is_valid():
            raise serializers.ValidationError(donor.errors)
        return donor.validated_data

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError(DUPLICATE_USERNAME)
        return value

    def validate_email(self, value):
        if value and User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(DUPLICATE_EMAIL)
        return value

    def validate_phone_number(self, value):
        if UserProfile.objects.filter(phone_number=value).exists():
            raise serializers.ValidationError(DUPLICATE_PHONE)
        return value

    def validate(self, attrs):
        candidate = User(
            username=attrs['username'],
            email=attrs.get('email', ''),
            first_name=attrs['first_name'],
            last_name=attrs['last_name'],
        )
        try:
            password_validation.validate_password(attrs['password'], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': list(exc.messages)}) from exc
        return attrs

    def create(self, validated_data):
        from sang.serializers import DonorSerializer

        validated_data.pop('accept_terms')
        donor = validated_data.pop('donor', None)
        try:
            with transaction.atomic():
                user = services.register_citizen(**validated_data)
                services.record_terms_acceptance(user)
                if donor is not None:
                    DonorSerializer().create({**donor, 'user': user})
        except IntegrityError as exc:
            raise serializers.ValidationError(
                "Nom d'utilisateur ou téléphone déjà utilisé."
            ) from exc
        return user


class PasswordChangeSerializer(serializers.Serializer):
    """Changement de mot de passe de l'utilisateur connecté."""

    current_password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={'input_type': 'password'}
    )
    new_password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={'input_type': 'password'}
    )

    def validate_current_password(self, value):
        if not self.context['request'].user.check_password(value):
            raise serializers.ValidationError("Mot de passe actuel incorrect.")
        return value

    def validate(self, attrs):
        if attrs['new_password'] == attrs['current_password']:
            raise serializers.ValidationError(
                {'new_password': ["Le nouveau mot de passe doit être différent de l'actuel."]}
            )
        try:
            password_validation.validate_password(
                attrs['new_password'], user=self.context['request'].user
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'new_password': list(exc.messages)}) from exc
        return attrs

    def save(self, **kwargs):
        user = self.context['request'].user
        user.set_password(self.validated_data['new_password'])
        user.save(update_fields=['password'])
        services.revoke_refresh_tokens(user)
        return user


class FacilityApplicationSerializer(serializers.ModelSerializer):
    """Demande d'adhésion (formulaire public) ; lue et traitée par l'administrateur général."""

    contact_phone = PhoneNumberField()
    facility_type_display = serializers.CharField(source='get_facility_type_display', read_only=True)
    region_display = serializers.CharField(source='get_region_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = FacilityApplication
        fields = [
            'id',
            'name',
            'facility_type',
            'facility_type_display',
            'region',
            'region_display',
            'city',
            'address',
            'latitude',
            'longitude',
            'contact_name',
            'contact_role',
            'contact_phone',
            'contact_email',
            'message',
            'status',
            'status_display',
            'review_note',
            'facility',
            'created_at',
            'reviewed_at',
        ]
        read_only_fields = ['id', 'status', 'review_note', 'facility', 'created_at', 'reviewed_at']
