"""
Sérialiseurs de l'application Sang (web et mobile).

Confidentialité :
- la position exacte d'un donneur n'est jamais renvoyée à un tiers ;
- les donneurs suggérés à un établissement sont anonymes (groupe, distance) ;
- nom et téléphone d'un donneur ne sont visibles par l'établissement
  qu'après son engagement (réponse acceptée), jamais par l'administrateur général ;
- les donneurs ne voient pas les précisions cliniques d'une demande.

Auteur : Ibrahima Khalilou Diallo
"""

from django.utils import timezone
from rest_framework import serializers

from geo.serializers import MAX_LIMIT, MIN_RADIUS_KM, distance_km, validate_finite
from ml.constants import BLOOD_GROUPS
from security.permissions import hides_personal_data
from users.models import HealthFacility
from users.serializers import HealthFacilitySummarySerializer

from . import eligibility
from .models import (
    MAX_SEARCH_RADIUS_KM,
    MAX_UNITS_PER_REQUEST,
    Badge,
    BloodRequest,
    BloodDrive,
    BloodStock,
    BloodSupplyOrder,
    Component,
    Donation,
    Donor,
    DonorResponse,
)

MIN_BIRTH_YEAR = 1900


def _person(user):
    return {
        'id': user.pk,
        'full_name': user.get_full_name() or user.get_username(),
    }


# =============================================================
# DONNEURS
# =============================================================


class DonorSerializer(serializers.ModelSerializer):
    """Profil donneur de l'utilisateur connecté (GET/PUT/PATCH /donors/me/)."""

    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    sex_display = serializers.CharField(source='get_sex_display', read_only=True)
    # DRF appelle la méthode du modèle et formate la date (AAAA-MM-JJ).
    next_eligible_date = serializers.DateField(read_only=True)
    is_eligible = serializers.SerializerMethodField()
    ineligibility_reasons = serializers.SerializerMethodField()
    # Code de carte du parrain, saisi une seule fois à la création du profil.
    referral_code = serializers.CharField(write_only=True, required=False, allow_blank=True)
    referrals_count = serializers.SerializerMethodField()

    class Meta:
        model = Donor
        fields = [
            'id',
            'card_code',
            'blood_group',
            'blood_group_display',
            'sex',
            'sex_display',
            'date_of_birth',
            'weight_kg',
            'is_available',
            'latitude',
            'longitude',
            'location_updated_at',
            'last_donation_date',
            'rare_phenotype',
            'referral_code',
            'referrals_count',
            'next_eligible_date',
            'is_eligible',
            'ineligibility_reasons',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'card_code', 'location_updated_at', 'created_at', 'updated_at']

    def get_ineligibility_reasons(self, obj) -> list[str]:
        return obj.ineligibility_reasons()

    def get_is_eligible(self, obj) -> bool:
        return not obj.ineligibility_reasons()

    def validate_date_of_birth(self, value):
        today = timezone.localdate()
        if value.year < MIN_BIRTH_YEAR or value > today:
            raise serializers.ValidationError("Date de naissance invalide.")
        if eligibility.age_on(value, today) < eligibility.MIN_DONOR_AGE:
            raise serializers.ValidationError(
                f"Il faut avoir au moins {eligibility.MIN_DONOR_AGE} ans pour donner son sang."
            )
        return value

    def validate_last_donation_date(self, value):
        if value is not None and value > timezone.localdate():
            raise serializers.ValidationError("La date du dernier don ne peut pas être future.")
        return value

    def validate(self, attrs):
        latitude = attrs.get('latitude', getattr(self.instance, 'latitude', None))
        longitude = attrs.get('longitude', getattr(self.instance, 'longitude', None))
        if (latitude is None) != (longitude is None):
            raise serializers.ValidationError(
                "La latitude et la longitude se renseignent ensemble (ou s'effacent ensemble)."
            )
        birth = attrs.get('date_of_birth', getattr(self.instance, 'date_of_birth', None))
        last = attrs.get('last_donation_date', getattr(self.instance, 'last_donation_date', None))
        if birth and last and last < birth:
            raise serializers.ValidationError(
                {'last_donation_date': ["Antérieure à la date de naissance."]}
            )
        self._check_recorded_donation(attrs)
        if 'latitude' in attrs or 'longitude' in attrs:
            changed = self.instance is None or (latitude, longitude) != (
                self.instance.latitude,
                self.instance.longitude,
            )
            if changed:
                attrs['location_updated_at'] = timezone.now() if latitude is not None else None
        return attrs

    def _check_recorded_donation(self, attrs):
        """Un don enregistré par un centre fixe le groupe sanguin et la date du dernier don."""
        donor = self.instance
        if donor is None or attrs.keys().isdisjoint({'blood_group', 'last_donation_date'}):
            return
        recorded = donor.donations.order_by('-donated_on').values_list('donated_on', flat=True).first()
        if recorded is None:
            return
        # Groupe encore inconnu : le donneur peut le renseigner.
        if donor.blood_group and attrs.get('blood_group', donor.blood_group) != donor.blood_group:
            raise serializers.ValidationError(
                {'blood_group': ["Groupe confirmé par le centre : adressez-vous à lui pour le corriger."]}
            )
        last = attrs.get('last_donation_date', recorded)
        if last is None or last < recorded:
            raise serializers.ValidationError(
                {'last_donation_date': [f"Un centre a enregistré votre don du {recorded:%d/%m/%Y}."]}
            )

    def get_referrals_count(self, obj) -> int:
        return obj.referrals.count() if obj.pk else 0

    def validate_referral_code(self, value):
        """Carte d'un autre donneur (format JD-XXXX-XXXX) ; ignorée si vide."""
        if not value.strip():
            return None
        from .cards import normalize_card_code

        code = normalize_card_code(value)
        referrer = Donor.objects.filter(card_code=code).first() if code else None
        if referrer is None:
            raise serializers.ValidationError("Code de parrainage inconnu.")
        return referrer

    def create(self, validated_data):
        referrer = validated_data.pop('referral_code', None)
        donor = super().create(validated_data)
        if referrer is not None and referrer.user_id != donor.user_id:
            Donor.objects.filter(pk=donor.pk).update(referred_by=referrer)
            donor.referred_by = referrer
        return donor

    def update(self, instance, validated_data):
        # Le parrain ne se choisit qu'à la création du profil.
        validated_data.pop('referral_code', None)
        return super().update(instance, validated_data)


class DonorLookupSerializer(serializers.ModelSerializer):
    """Donneur retrouvé par un établissement (enregistrement d'un don)."""

    full_name = serializers.SerializerMethodField()
    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    is_eligible = serializers.SerializerMethodField()
    # DRF appelle la méthode du modèle et formate la date (AAAA-MM-JJ).
    next_eligible_date = serializers.DateField(read_only=True)

    class Meta:
        model = Donor
        fields = [
            'id',
            'full_name',
            'blood_group',
            'blood_group_display',
            'last_donation_date',
            'next_eligible_date',
            'is_eligible',
        ]
        read_only_fields = fields

    def get_full_name(self, obj) -> str:
        return _person(obj.user)['full_name']

    def get_is_eligible(self, obj) -> bool:
        return not obj.ineligibility_reasons()


class DonorMatchSerializer(serializers.ModelSerializer):
    """Donneur compatible suggéré, anonyme : ni donnée personnelle, ni identifiant."""

    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    is_exact_match = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()

    class Meta:
        model = Donor
        fields = [
            'blood_group',
            'blood_group_display',
            'is_exact_match',
            'distance_km',
        ]
        read_only_fields = fields

    def get_is_exact_match(self, obj):
        return obj.blood_group == self.context['blood_request'].blood_group

    def get_distance_km(self, obj) -> float | None:
        return distance_km(obj)


# =============================================================
# DEMANDES
# =============================================================


class BloodRequestSerializer(serializers.ModelSerializer):
    """Demande de sang, vue de l'établissement (et de l'admin)."""

    facility = HealthFacilitySummarySerializer(read_only=True)
    facility_id = serializers.PrimaryKeyRelatedField(
        source='facility',
        queryset=HealthFacility.objects.all(),
        write_only=True,
        required=False,
        help_text="Obligatoire pour un administrateur ; ignoré pour le personnel.",
    )
    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    component_display = serializers.CharField(source='get_component_display', read_only=True)
    urgency_display = serializers.CharField(source='get_urgency_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    units_remaining = serializers.IntegerField(read_only=True)
    created_by = serializers.SerializerMethodField()
    response_counts = serializers.SerializerMethodField()

    class Meta:
        model = BloodRequest
        fields = [
            'id',
            'facility',
            'facility_id',
            'blood_group',
            'blood_group_display',
            'component',
            'component_display',
            'rare_phenotype',
            'units_needed',
            'units_collected',
            'units_remaining',
            'urgency',
            'urgency_display',
            'status',
            'status_display',
            'notes',
            'needed_by',
            'search_radius_km',
            'created_by',
            'response_counts',
            'alert_wave',
            'last_alert_at',
            'created_at',
            'updated_at',
            'closed_at',
        ]
        read_only_fields = [
            'id',
            'units_collected',
            'status',
            'alert_wave',
            'last_alert_at',
            'created_at',
            'updated_at',
            'closed_at',
        ]

    def get_fields(self):
        fields = super().get_fields()
        # Le groupe et l'établissement d'une demande existante ne changent pas.
        if isinstance(self.instance, BloodRequest):
            fields['blood_group'].read_only = True
            fields['component'].read_only = True
            fields['facility_id'].read_only = True
        return fields

    def get_created_by(self, obj) -> dict | None:
        return _person(obj.created_by) if obj.created_by_id else None

    def get_response_counts(self, obj) -> dict | None:
        if not hasattr(obj, 'accepted_count'):
            return None
        return {
            'accepted': obj.accepted_count,
            'declined': obj.declined_count,
            'donated': obj.donated_count,
        }

    def validate_needed_by(self, value):
        if value is not None and value <= timezone.now():
            raise serializers.ValidationError("Cette échéance est déjà passée.")
        return value


class NearbyBloodRequestSerializer(serializers.ModelSerializer):
    """Demande vue par un donneur (écran « Alertes » du mobile)."""

    facility = HealthFacilitySummarySerializer(read_only=True)
    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    urgency_display = serializers.CharField(source='get_urgency_display', read_only=True)
    units_remaining = serializers.IntegerField(read_only=True)
    distance_km = serializers.SerializerMethodField()
    my_response = serializers.SerializerMethodField()

    class Meta:
        model = BloodRequest
        fields = [
            'id',
            'facility',
            'blood_group',
            'blood_group_display',
            'units_remaining',
            'urgency',
            'urgency_display',
            'needed_by',
            'created_at',
            'distance_km',
            'my_response',
        ]
        read_only_fields = fields

    def get_distance_km(self, obj) -> float | None:
        return distance_km(obj)

    def get_my_response(self, obj) -> str | None:
        return self.context.get('my_responses', {}).get(obj.pk)


class BloodRequestBriefSerializer(serializers.ModelSerializer):
    """Demande en version courte (historique du donneur)."""

    facility = HealthFacilitySummarySerializer(read_only=True)
    blood_group_display = serializers.CharField(source='get_blood_group_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = BloodRequest
        fields = [
            'id',
            'facility',
            'blood_group',
            'blood_group_display',
            'urgency',
            'status',
            'status_display',
            'created_at',
        ]
        read_only_fields = fields


class NearbyRequestsQuerySerializer(serializers.Serializer):
    """Query string de GET /api/sang/requests/nearby/ (position facultative)."""

    latitude = serializers.FloatField(
        min_value=-90, max_value=90, required=False, validators=[validate_finite]
    )
    longitude = serializers.FloatField(
        min_value=-180, max_value=180, required=False, validators=[validate_finite]
    )
    radius_km = serializers.FloatField(
        min_value=MIN_RADIUS_KM,
        max_value=MAX_SEARCH_RADIUS_KM,
        default=MAX_SEARCH_RADIUS_KM,
        validators=[validate_finite],
    )
    limit = serializers.IntegerField(min_value=1, max_value=MAX_LIMIT, default=20)

    def validate(self, attrs):
        if ('latitude' in attrs) != ('longitude' in attrs):
            raise serializers.ValidationError(
                "La latitude et la longitude se renseignent ensemble."
            )
        return attrs


# =============================================================
# RÉPONSES
# =============================================================


class RespondSerializer(serializers.Serializer):
    """Réponse d'un donneur : accepted, declined ou cancelled (désistement)."""

    status = serializers.ChoiceField(
        choices=[(status.value, status.label) for status in DonorResponse.DONOR_STATUSES]
    )


class DonorResponseSerializer(serializers.ModelSerializer):
    """Réponse vue par l'établissement ; contact visible après engagement."""

    status_display = serializers.CharField(source='get_status_display', read_only=True)
    donor = serializers.SerializerMethodField()

    CONTACT_STATUSES = frozenset(
        {
            DonorResponse.Status.ACCEPTED,
            DonorResponse.Status.DONATED,
            DonorResponse.Status.NO_SHOW,
        }
    )

    class Meta:
        model = DonorResponse
        fields = [
            'id',
            'status',
            'status_display',
            'donor',
            'on_the_way_at',
            'eta_at',
            'arrived_at',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def get_donor(self, obj) -> dict:
        data = {'id': obj.donor_id, 'blood_group': obj.donor.blood_group}
        if obj.status in self.CONTACT_STATUSES and not hides_personal_data(self.context):
            user = obj.donor.user
            profile = getattr(user, 'profile', None)
            data.update(
                full_name=_person(user)['full_name'],
                phone_number=profile.phone_number if profile else None,
            )
        return data


class MyResponseSerializer(serializers.ModelSerializer):
    """Réponse vue par le donneur (écran « Historique »)."""

    status_display = serializers.CharField(source='get_status_display', read_only=True)
    blood_request = BloodRequestBriefSerializer(read_only=True)

    class Meta:
        model = DonorResponse
        fields = ['id', 'status', 'status_display', 'blood_request', 'on_the_way_at', 'eta_at', 'created_at', 'updated_at']
        read_only_fields = fields


# =============================================================
# DONS
# =============================================================


class DonationSerializer(serializers.ModelSerializer):
    """Don enregistré par un établissement."""

    donor = serializers.SerializerMethodField()
    donor_id = serializers.PrimaryKeyRelatedField(
        source='donor',
        queryset=Donor.objects.select_related('user'),
        write_only=True,
    )
    facility = HealthFacilitySummarySerializer(read_only=True)
    facility_id = serializers.PrimaryKeyRelatedField(
        source='facility',
        queryset=HealthFacility.objects.all(),
        write_only=True,
        required=False,
        help_text="Obligatoire pour un administrateur ; ignoré pour le personnel.",
    )
    donated_on = serializers.DateField(required=False)
    recorded_by = serializers.SerializerMethodField()

    class Meta:
        model = Donation
        fields = [
            'id',
            'donor',
            'donor_id',
            'facility',
            'facility_id',
            'donated_on',
            'blood_request',
            'recorded_by',
            'created_at',
        ]
        read_only_fields = ['id', 'blood_request', 'created_at']

    def get_donor(self, obj) -> dict:
        if hides_personal_data(self.context):
            return {'id': obj.donor.user_id, 'blood_group': obj.donor.blood_group}
        return {**_person(obj.donor.user), 'blood_group': obj.donor.blood_group}

    def get_recorded_by(self, obj) -> dict | None:
        return _person(obj.recorded_by) if obj.recorded_by_id else None

    def validate_donated_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("La date du don ne peut pas être future.")
        return value


class MyDonationSerializer(serializers.ModelSerializer):
    """Don vu par le donneur (écran « Historique »)."""

    facility = HealthFacilitySummarySerializer(read_only=True)

    class Meta:
        model = Donation
        fields = ['id', 'facility', 'donated_on', 'blood_request', 'created_at']
        read_only_fields = fields


class BadgeSerializer(serializers.ModelSerializer):
    """Référentiel d'un badge de valorisation."""

    category_display = serializers.CharField(source='get_category_display', read_only=True)

    class Meta:
        model = Badge
        fields = [
            'id',
            'code',
            'name',
            'description',
            'icon',
            'points_bonus',
            'category',
            'category_display',
            'required_donations',
        ]
        read_only_fields = fields


class GamificationProfileSerializer(serializers.Serializer):
    """Profil complet de gamification d'un donneur."""

    donor_id = serializers.IntegerField()
    blood_group = serializers.CharField()
    points = serializers.IntegerField()
    donation_points = serializers.IntegerField()
    badge_points = serializers.IntegerField()
    donations_count = serializers.IntegerField()
    level = serializers.IntegerField()
    title = serializers.CharField()
    progress_percent = serializers.IntegerField()
    next_level_points = serializers.IntegerField(allow_null=True)
    points_to_next_level = serializers.IntegerField()
    earned_badges_count = serializers.IntegerField()
    badges = serializers.ListField(child=serializers.DictField())
    locked_badges = serializers.ListField(child=serializers.DictField())


# =============================================================
# STOCK ET COMMANDES DE POCHES
# =============================================================


class BloodStockSerializer(serializers.ModelSerializer):
    """Ligne de stock (groupe × produit) d'un établissement."""

    facility = HealthFacilitySummarySerializer(read_only=True)
    facility_id = serializers.PrimaryKeyRelatedField(
        source='facility', queryset=HealthFacility.objects.all(), write_only=True, required=False
    )
    component_display = serializers.CharField(source='get_component_display', read_only=True)

    class Meta:
        model = BloodStock
        fields = [
            'id',
            'facility',
            'facility_id',
            'blood_group',
            'component',
            'component_display',
            'units_available',
            'units_expiring_soon',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']
        validators = []

    def validate(self, attrs):
        if attrs.get('units_expiring_soon', 0) > attrs.get('units_available', 0):
            raise serializers.ValidationError(
                {'units_expiring_soon': ["Ne peut pas dépasser les poches disponibles."]}
            )
        return attrs


class StockSearchSerializer(serializers.Serializer):
    """Recherche de poches compatibles autour d'un établissement ou d'un point."""

    blood_group = serializers.ChoiceField(choices=BLOOD_GROUPS)
    component = serializers.ChoiceField(choices=Component.choices, default=Component.RED_CELLS)
    units = serializers.IntegerField(min_value=1, max_value=MAX_UNITS_PER_REQUEST, default=1)
    radius_km = serializers.IntegerField(min_value=1, max_value=500, default=100)
    facility = serializers.PrimaryKeyRelatedField(queryset=HealthFacility.objects.filter(is_active=True), required=False)


class NearbyStockFacilitySerializer(HealthFacilitySummarySerializer):
    """Établissement ayant des poches compatibles en stock."""

    distance_km = serializers.SerializerMethodField()
    stock_lines = serializers.ListField(read_only=True)
    total_units = serializers.IntegerField(read_only=True)

    class Meta(HealthFacilitySummarySerializer.Meta):
        fields = [*HealthFacilitySummarySerializer.Meta.fields, 'distance_km', 'stock_lines', 'total_units']
        read_only_fields = fields

    def get_distance_km(self, obj) -> float | None:
        return distance_km(obj)


class BloodSupplyOrderSerializer(serializers.ModelSerializer):
    """Commande de poches entre deux établissements."""

    requester = HealthFacilitySummarySerializer(read_only=True)
    supplier = HealthFacilitySummarySerializer(read_only=True)
    requester_id = serializers.PrimaryKeyRelatedField(
        source='requester', queryset=HealthFacility.objects.all(), write_only=True, required=False
    )
    supplier_id = serializers.PrimaryKeyRelatedField(
        source='supplier', queryset=HealthFacility.objects.filter(is_active=True), write_only=True
    )
    blood_request_id = serializers.PrimaryKeyRelatedField(
        source='blood_request',
        queryset=BloodRequest.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    component_display = serializers.CharField(source='get_component_display', read_only=True)
    urgency_display = serializers.CharField(source='get_urgency_display', read_only=True)

    class Meta:
        model = BloodSupplyOrder
        fields = [
            'id',
            'requester',
            'requester_id',
            'supplier',
            'supplier_id',
            'blood_request',
            'blood_request_id',
            'blood_group',
            'component',
            'component_display',
            'units',
            'urgency',
            'urgency_display',
            'status',
            'status_display',
            'note',
            'answer_note',
            'created_at',
            'accepted_at',
            'dispatched_at',
            'delivered_at',
            'closed_at',
        ]
        read_only_fields = [
            'id',
            'blood_request',
            'status',
            'answer_note',
            'created_at',
            'accepted_at',
            'dispatched_at',
            'delivered_at',
            'closed_at',
        ]


class OrderAnswerSerializer(serializers.Serializer):
    """Réponse du fournisseur : précisions (transport) ou motif de refus."""

    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')


class BloodDriveSerializer(serializers.ModelSerializer):
    """Collecte publiée par un centre ; lue par l'application des donneurs."""

    organizer = HealthFacilitySummarySerializer(read_only=True)
    organizer_id = serializers.PrimaryKeyRelatedField(
        source='organizer', queryset=HealthFacility.objects.all(), write_only=True, required=False
    )
    region_display = serializers.CharField(source='get_region_display', read_only=True)

    class Meta:
        model = BloodDrive
        fields = [
            'id',
            'organizer',
            'organizer_id',
            'title',
            'location',
            'city',
            'region',
            'region_display',
            'latitude',
            'longitude',
            'starts_at',
            'ends_at',
            'target_units',
            'notes',
        ]
        read_only_fields = ['id']

    def validate(self, attrs):
        starts = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        ends = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if starts and ends and ends <= starts:
            raise serializers.ValidationError({'ends_at': ["La fin doit suivre le début."]})
        return attrs
