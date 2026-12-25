"""
Modèles de l'application Sang de Jappo Dundu.

- Donor         : profil donneur d'un citoyen (groupe, position, disponibilité)
- BloodRequest  : demande de sang émise par un établissement
- DonorResponse : réponse d'un donneur à une demande
- Donation      : don effectué (historique du donneur)

Auteur : Ibrahima Khalilou Diallo
"""

from datetime import timedelta

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Count, F, IntegerField, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from geo.fields import coordinates_constraint, latitude_field, longitude_field
from ml.constants import BLOOD_GROUPS, REGIONS
from users.models import HealthFacility

from . import eligibility
from .cards import generate_card_code

MAX_UNITS_PER_REQUEST = 50
MAX_SEARCH_RADIUS_KM = 200
DEFAULT_SEARCH_RADIUS_KM = 20


class DonorQuerySet(models.QuerySet):
    def eligible(self, today=None):
        """Donneurs pouvant donner à ``today`` (mêmes règles que ``eligibility``)."""
        today = today or timezone.localdate()
        born_on_or_before, born_after = eligibility.birth_date_bounds(today)
        interval_elapsed = Q(last_donation_date__isnull=True)
        for sex, days in eligibility.DONATION_INTERVAL_DAYS.items():
            interval_elapsed |= Q(sex=sex, last_donation_date__lte=today - timedelta(days=days))

        # Plafond annuel : dons enregistrés sur les 365 derniers jours (sous-requête,
        # sans GROUP BY sur la requête principale, qui peut être triée par distance).
        donations_this_year = (
            Donation.objects.filter(
                donor=OuterRef('pk'),
                donated_on__gt=today - timedelta(days=eligibility.YEAR_DAYS),
            )
            .order_by()
            .values('donor')
            .annotate(total=Count('pk'))
            .values('total')
        )
        under_cap = Q()
        for sex, cap in eligibility.MAX_DONATIONS_PER_YEAR.items():
            under_cap |= Q(sex=sex, donations_this_year__lt=cap)

        return self.annotate(
            donations_this_year=Coalesce(
                Subquery(donations_this_year, output_field=IntegerField()), Value(0)
            )
        ).filter(
            interval_elapsed,
            under_cap,
            Q(weight_kg__isnull=True) | Q(weight_kg__gte=eligibility.MIN_DONOR_WEIGHT_KG),
            is_available=True,
            user__is_active=True,
            date_of_birth__lte=born_on_or_before,
            date_of_birth__gt=born_after,
        )


class RarePhenotype(models.TextChoices):
    """Phénotypes rares recherchés dans toute la région de Dakar (liste à compléter avec le CNTS)."""

    BOMBAY = 'bombay', "Phénotype Bombay (Oh)"
    RH_NULL = 'rh_null', "Rh nul"
    KELL_NEG = 'kell_null', "Kell nul (K0)"
    DUFFY_NEG = 'duffy_null', "Duffy négatif Fy(a-b-)"
    U_NEG = 'u_negative', "U négatif (S-s-U-)"
    OTHER = 'other', "Autre (attesté par le CNTS)"


class Donor(models.Model):
    """Profil donneur (un par compte citoyen)."""

    class Sex(models.TextChoices):
        MALE = 'M', 'Homme'
        FEMALE = 'F', 'Femme'

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='donor_profile',
        verbose_name="Utilisateur",
    )
    # Vide = « Je ne sais pas » (choix possible à l'inscription) : le donneur
    # garde un compte et un profil, mais ne reçoit aucune demande tant que le
    # groupe n'est pas renseigné (compatibility.compatible_recipient_groups).
    blood_group = models.CharField(
        max_length=3, choices=BLOOD_GROUPS, blank=True, default='', verbose_name="Groupe sanguin"
    )
    sex = models.CharField(
        max_length=1,
        choices=Sex.choices,
        verbose_name="Sexe",
        help_text="Détermine le délai minimal entre deux dons.",
    )
    date_of_birth = models.DateField(verbose_name="Date de naissance")
    card_code = models.CharField(
        max_length=12,
        unique=True,
        default=generate_card_code,
        editable=False,
        verbose_name="Code de la carte donneur",
        help_text="Code aléatoire du QR code de la carte donneur.",
    )
    weight_kg = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(20), MaxValueValidator(300)],
        verbose_name="Poids (kg)",
        help_text="Le CNTS exige au moins 50 kg pour donner.",
    )
    is_available = models.BooleanField(
        default=True,
        verbose_name="Disponible",
        help_text="Le donneur accepte d'être sollicité pour des demandes urgentes.",
    )
    latitude = latitude_field(null=True)
    longitude = longitude_field(null=True)
    location_updated_at = models.DateTimeField(
        null=True, blank=True, verbose_name="Position mise à jour le"
    )
    last_donation_date = models.DateField(
        null=True, blank=True, verbose_name="Date du dernier don"
    )
    # Registre des groupes rares (inscription volontaire) : ces donneurs sont
    # recherchés dans toute la région de Dakar quand un patient a besoin de leur phénotype.
    rare_phenotype = models.CharField(
        max_length=20,
        choices=RarePhenotype.choices,
        blank=True,
        verbose_name="Phénotype rare",
    )
    # Parrainage : donneur qui a invité celui-ci (code de sa carte saisi à l'inscription).
    referred_by = models.ForeignKey(
        'self', on_delete=models.SET_NULL, null=True, blank=True, related_name='referrals', verbose_name="Parrain"
    )
    # Don après lequel le rappel « vous pouvez de nouveau donner » est parti :
    # un seul rappel par don (sang/reminders.py).
    eligibility_reminded_for = models.DateField(
        null=True, blank=True, editable=False, verbose_name="Rappel d'éligibilité envoyé pour le don du"
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Créé le")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Modifié le")

    objects = DonorQuerySet.as_manager()

    class Meta:
        verbose_name = "Donneur"
        verbose_name_plural = "Donneurs"
        ordering = ['-created_at']
        constraints = [
            coordinates_constraint('donor_coordinates_valid', nullable=True),
        ]
        indexes = [
            models.Index(fields=['blood_group', 'is_available'], name='idx_donor_group_available'),
        ]

    def __str__(self):
        return f"{self.user.get_full_name() or self.user.get_username()} ({self.blood_group})"

    @property
    def has_location(self):
        return self.latitude is not None and self.longitude is not None

    def recent_donation_dates(self):
        """Dates des derniers dons enregistrés, assez pour le plafond annuel."""
        cap = eligibility.MAX_DONATIONS_PER_YEAR[self.sex]
        return list(self.donations.order_by('-donated_on').values_list('donated_on', flat=True)[:cap])

    def next_eligible_date(self):
        return eligibility.next_eligible_date(
            self.sex, self.last_donation_date, self.recent_donation_dates()
        )

    def ineligibility_reasons(self, today=None):
        return eligibility.ineligibility_reasons(
            self, today or timezone.localdate(), self.recent_donation_dates()
        )

    def record_donation_date(self, donated_on):
        """Met à jour la date du dernier don (jamais vers le passé)."""
        if self.last_donation_date is None or donated_on > self.last_donation_date:
            self.last_donation_date = donated_on
            self.save(update_fields=['last_donation_date', 'updated_at'])


class Component(models.TextChoices):
    """Produit sanguin : une demande et un stock portent sur un produit précis."""

    RED_CELLS = 'red_cells', "Globules rouges (CGR)"
    PLASMA = 'plasma', "Plasma frais congelé (PFC)"
    PLATELETS = 'platelets', "Plaquettes"
    WHOLE_BLOOD = 'whole_blood', "Sang total"


class BloodRequest(models.Model):
    """Demande de sang émise par un établissement de santé."""

    class Urgency(models.TextChoices):
        CRITICAL = 'critical', "Critique (pronostic vital engagé)"
        URGENT = 'urgent', 'Urgente'
        NORMAL = 'normal', 'Normale'

    class Status(models.TextChoices):
        OPEN = 'open', 'Ouverte'
        FULFILLED = 'fulfilled', 'Satisfaite'
        CANCELLED = 'cancelled', "Annulée"

    facility = models.ForeignKey(
        HealthFacility,
        on_delete=models.PROTECT,
        related_name='blood_requests',
        verbose_name="Établissement demandeur",
    )
    blood_group = models.CharField(
        max_length=3, choices=BLOOD_GROUPS, verbose_name="Groupe sanguin du receveur"
    )
    units_needed = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(MAX_UNITS_PER_REQUEST)],
        verbose_name="Poches nécessaires",
    )
    units_collected = models.PositiveSmallIntegerField(default=0, verbose_name="Poches collectées")
    urgency = models.CharField(
        max_length=10,
        choices=Urgency.choices,
        default=Urgency.URGENT,
        verbose_name="Urgence",
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.OPEN,
        verbose_name="Statut",
    )
    component = models.CharField(
        max_length=12,
        choices=Component.choices,
        default=Component.RED_CELLS,
        verbose_name="Produit sanguin",
    )
    rare_phenotype = models.CharField(
        max_length=20,
        choices=RarePhenotype.choices,
        blank=True,
        verbose_name="Phénotype rare requis",
        help_text="Les donneurs inscrits au registre de ce phénotype sont alertés dans toute la région de Dakar.",
    )
    notes = models.CharField(
        max_length=500,
        blank=True,
        verbose_name="Précisions",
        help_text="Contexte utile aux équipes, sans donnée identifiant le patient.",
    )
    needed_by = models.DateTimeField(null=True, blank=True, verbose_name="Nécessaire avant le")
    search_radius_km = models.PositiveSmallIntegerField(
        default=DEFAULT_SEARCH_RADIUS_KM,
        validators=[MinValueValidator(1), MaxValueValidator(MAX_SEARCH_RADIUS_KM)],
        verbose_name="Rayon de recherche (km)",
        help_text="Distance maximale entre l'établissement et les donneurs sollicités.",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='blood_requests_created',
        verbose_name="Créée par",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Créée le")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Modifiée le")
    closed_at = models.DateTimeField(null=True, blank=True, verbose_name="Clôturée le")
    # Alertes par vagues (sang/alerts.py) : numéro de la dernière vague envoyée.
    alert_wave = models.PositiveSmallIntegerField(default=0, verbose_name="Vagues d'alerte envoyées")
    last_alert_at = models.DateTimeField(null=True, blank=True, verbose_name="Dernière vague le")

    class Meta:
        verbose_name = "Demande de sang"
        verbose_name_plural = "Demandes de sang"
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                condition=Q(units_needed__gte=1, units_needed__lte=MAX_UNITS_PER_REQUEST),
                name='blood_request_units_needed_range',
            ),
            models.CheckConstraint(
                condition=Q(units_collected__lte=F('units_needed')),
                name='blood_request_collected_lte_needed',
            ),
            models.CheckConstraint(
                condition=Q(search_radius_km__gte=1, search_radius_km__lte=MAX_SEARCH_RADIUS_KM),
                name='blood_request_radius_range',
            ),
        ]
        indexes = [
            models.Index(fields=['status', 'blood_group'], name='idx_bloodreq_status_group'),
            models.Index(fields=['facility', 'status'], name='idx_bloodreq_facility_status'),
        ]

    def __str__(self):
        return f"{self.blood_group} × {self.units_needed} — {self.facility.name} ({self.status})"

    @property
    def units_remaining(self):
        return max(0, self.units_needed - self.units_collected)

    @property
    def is_open(self):
        return self.status == self.Status.OPEN


class DonorResponse(models.Model):
    """Réponse d'un donneur à une demande de sang."""

    class Status(models.TextChoices):
        ACCEPTED = 'accepted', "Accepte de donner"
        DECLINED = 'declined', "Décline"
        CANCELLED = 'cancelled', "Désistement"
        DONATED = 'donated', "Don effectué"
        NO_SHOW = 'no_show', "Ne s'est pas présenté"

    # Statuts modifiables par le donneur ; les autres sont fixés par l'établissement.
    DONOR_STATUSES = (Status.ACCEPTED, Status.DECLINED, Status.CANCELLED)
    FINAL_STATUSES = (Status.DONATED, Status.NO_SHOW)

    blood_request = models.ForeignKey(
        BloodRequest,
        on_delete=models.CASCADE,
        related_name='responses',
        verbose_name="Demande",
    )
    donor = models.ForeignKey(
        Donor,
        on_delete=models.CASCADE,
        related_name='responses',
        verbose_name="Donneur",
    )
    status = models.CharField(max_length=10, choices=Status.choices, verbose_name="Statut")
    # Donneur engagé en route : l'hôpital voit son heure d'arrivée estimée.
    on_the_way_at = models.DateTimeField(null=True, blank=True, verbose_name="En route depuis")
    eta_at = models.DateTimeField(null=True, blank=True, verbose_name="Arrivée estimée à")
    # Accueil au centre (carte QR scannée ou présentée).
    arrived_at = models.DateTimeField(null=True, blank=True, verbose_name="Arrivé le")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Répondu le")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Modifiée le")

    class Meta:
        verbose_name = "Réponse d'un donneur"
        verbose_name_plural = "Réponses des donneurs"
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['blood_request', 'donor'], name='uniq_response_request_donor'
            ),
        ]

    def __str__(self):
        return f"{self.donor} → demande {self.blood_request_id} : {self.status}"


class Donation(models.Model):
    """Don de sang effectué (lié ou non à une demande)."""

    donor = models.ForeignKey(
        Donor,
        on_delete=models.PROTECT,
        related_name='donations',
        verbose_name="Donneur",
    )
    facility = models.ForeignKey(
        HealthFacility,
        on_delete=models.PROTECT,
        related_name='donations',
        verbose_name="Lieu du don",
    )
    donated_on = models.DateField(verbose_name="Date du don")
    blood_request = models.ForeignKey(
        BloodRequest,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='donations',
        verbose_name="Demande satisfaite",
    )
    response = models.OneToOneField(
        DonorResponse,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='donation',
        verbose_name="Réponse à l'origine du don",
    )
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='donations_recorded',
        verbose_name="Enregistré par",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Enregistré le")

    class Meta:
        verbose_name = "Don"
        verbose_name_plural = "Dons"
        ordering = ['-donated_on', '-id']
        indexes = [
            models.Index(fields=['donor', '-donated_on'], name='idx_donation_donor_date'),
        ]

    def __str__(self):
        return f"Don de {self.donor} le {self.donated_on:%d/%m/%Y}"


class Badge(models.Model):
    """Badge de valorisation pour un donneur."""

    class Category(models.TextChoices):
        MILESTONE = 'milestone', 'Paliers de dons'
        SOLIDARITY = 'solidarity', 'Solidarité & Urgences'
        SPECIAL = 'special', 'Spécial'

    code = models.CharField(max_length=50, unique=True, verbose_name="Code unique")
    name = models.CharField(max_length=100, verbose_name="Nom du badge")
    description = models.CharField(max_length=255, verbose_name="Description / Objectif")
    icon = models.CharField(max_length=50, default='award', verbose_name="Identifiant d'icône")
    points_bonus = models.PositiveIntegerField(default=50, verbose_name="Points bonus")
    category = models.CharField(
        max_length=20,
        choices=Category.choices,
        default=Category.MILESTONE,
        verbose_name="Catégorie",
    )
    required_donations = models.PositiveSmallIntegerField(
        default=0,
        verbose_name="Nombre de dons requis",
        help_text="0 si condition spéciale (ex: urgence, groupe rare).",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Badge"
        verbose_name_plural = "Badges"
        ordering = ['required_donations', 'points_bonus']

    def __str__(self):
        return f"{self.name} (+{self.points_bonus} pts)"


class DonorBadge(models.Model):
    """Badge obtenu par un donneur."""

    donor = models.ForeignKey(
        Donor,
        on_delete=models.CASCADE,
        related_name='earned_badges',
        verbose_name="Donneur",
    )
    badge = models.ForeignKey(
        Badge,
        on_delete=models.CASCADE,
        related_name='awarded_to',
        verbose_name="Badge",
    )
    awarded_at = models.DateTimeField(auto_now_add=True, verbose_name="Obtenu le")

    class Meta:
        verbose_name = "Badge de donneur"
        verbose_name_plural = "Badges de donneurs"
        ordering = ['-awarded_at']
        constraints = [
            models.UniqueConstraint(
                fields=['donor', 'badge'],
                name='uniq_donor_badge',
            ),
        ]

    def __str__(self):
        return f"{self.donor} — {self.badge.name}"


class DonorAlert(models.Model):
    """Donneur prévenu d'une demande (notification push ou SMS).

    Garantit qu'un donneur n'est alerté qu'une fois par demande, et permet de
    limiter le nombre d'alertes reçues par semaine (sang/alerts.py).
    """

    class Channel(models.TextChoices):
        PUSH = 'push', 'Notification'
        SMS = 'sms', 'SMS'

    blood_request = models.ForeignKey(
        BloodRequest, on_delete=models.CASCADE, related_name='alerts', verbose_name="Demande"
    )
    donor = models.ForeignKey(Donor, on_delete=models.CASCADE, related_name='alerts', verbose_name="Donneur")
    wave = models.PositiveSmallIntegerField(verbose_name="Vague")
    channel = models.CharField(max_length=5, choices=Channel.choices, verbose_name="Canal")
    sent_at = models.DateTimeField(auto_now_add=True, verbose_name="Envoyée le")

    class Meta:
        verbose_name = "Alerte donneur"
        verbose_name_plural = "Alertes donneurs"
        constraints = [
            models.UniqueConstraint(fields=['blood_request', 'donor'], name='uniq_donor_alert_request'),
        ]
        indexes = [models.Index(fields=['donor', 'sent_at'], name='idx_donor_alert_sent')]

    def __str__(self):
        return f"Vague {self.wave} — {self.donor} ({self.get_channel_display()})"


class BloodStock(models.Model):
    """Poches disponibles d'un établissement (centre de transfusion ou dépôt hospitalier).

    Une ligne par groupe et par produit, tenue à jour par l'administrateur du
    sang ou le SIH. Les commandes expédiées la décrémentent (sang/stocks.py).
    """

    facility = models.ForeignKey(
        HealthFacility, on_delete=models.PROTECT, related_name='blood_stocks', verbose_name="Établissement"
    )
    blood_group = models.CharField(max_length=3, choices=BLOOD_GROUPS, verbose_name="Groupe sanguin")
    component = models.CharField(max_length=12, choices=Component.choices, verbose_name="Produit sanguin")
    units_available = models.PositiveIntegerField(default=0, verbose_name="Poches disponibles")
    units_expiring_soon = models.PositiveIntegerField(
        default=0,
        verbose_name="Poches périmant sous 72 h",
        help_text="À utiliser ou transférer en priorité.",
    )
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Mis à jour le")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )

    class Meta:
        verbose_name = "Stock de sang"
        verbose_name_plural = "Stocks de sang"
        ordering = ['facility__name', 'component', 'blood_group']
        constraints = [
            models.UniqueConstraint(
                fields=['facility', 'blood_group', 'component'], name='uniq_blood_stock_line'
            ),
            models.CheckConstraint(
                condition=Q(units_expiring_soon__lte=F('units_available')),
                name='blood_stock_expiring_lte_available',
            ),
        ]

    def __str__(self):
        return f"{self.facility.name} — {self.blood_group} {self.get_component_display()} : {self.units_available}"


class BloodSupplyOrder(models.Model):
    """Commande de poches d'un hôpital à un centre de transfusion (ou un autre dépôt).

    Le stock répond à l'urgence immédiate : une poche donnée aujourd'hui doit
    encore être qualifiée (analyses) avant d'être transfusée.
    """

    class Status(models.TextChoices):
        REQUESTED = 'requested', "Envoyée"
        ACCEPTED = 'accepted', "Acceptée"
        DISPATCHED = 'dispatched', "En route"
        DELIVERED = 'delivered', "Reçue"
        REFUSED = 'refused', "Refusée"
        CANCELLED = 'cancelled', "Annulée"

    OPEN_STATUSES = (Status.REQUESTED, Status.ACCEPTED, Status.DISPATCHED)

    requester = models.ForeignKey(
        HealthFacility, on_delete=models.PROTECT, related_name='blood_orders_sent', verbose_name="Demandeur"
    )
    supplier = models.ForeignKey(
        HealthFacility, on_delete=models.PROTECT, related_name='blood_orders_received', verbose_name="Fournisseur"
    )
    blood_request = models.ForeignKey(
        BloodRequest,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supply_orders',
        verbose_name="Demande couverte",
    )
    blood_group = models.CharField(max_length=3, choices=BLOOD_GROUPS, verbose_name="Groupe des poches")
    component = models.CharField(max_length=12, choices=Component.choices, verbose_name="Produit sanguin")
    units = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(MAX_UNITS_PER_REQUEST)], verbose_name="Poches"
    )
    urgency = models.CharField(
        max_length=10, choices=BloodRequest.Urgency.choices, default=BloodRequest.Urgency.URGENT
    )
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.REQUESTED)
    note = models.CharField(max_length=255, blank=True, verbose_name="Précisions du demandeur")
    answer_note = models.CharField(
        max_length=255, blank=True, verbose_name="Réponse du fournisseur (motif, transport)"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Commande de poches"
        verbose_name_plural = "Commandes de poches"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['supplier', 'status'], name='idx_order_supplier_status'),
            models.Index(fields=['requester', 'status'], name='idx_order_requester_status'),
        ]

    def __str__(self):
        return f"{self.units} × {self.blood_group} ({self.component}) — {self.requester} → {self.supplier}"

    @property
    def is_open(self):
        return self.status in self.OPEN_STATUSES


class BloodDrive(models.Model):
    """Collecte mobile ou journée de don publiée par un centre de transfusion."""

    organizer = models.ForeignKey(
        HealthFacility, on_delete=models.PROTECT, related_name='blood_drives', verbose_name="Organisateur"
    )
    title = models.CharField(max_length=120, verbose_name="Titre")
    location = models.CharField(max_length=255, verbose_name="Lieu")
    city = models.CharField(max_length=100, verbose_name="Ville")
    region = models.CharField(max_length=50, choices=REGIONS, verbose_name="Région")
    latitude = latitude_field(null=True)
    longitude = longitude_field(null=True)
    starts_at = models.DateTimeField(verbose_name="Début")
    ends_at = models.DateTimeField(verbose_name="Fin")
    target_units = models.PositiveSmallIntegerField(null=True, blank=True, verbose_name="Objectif (poches)")
    notes = models.CharField(max_length=255, blank=True, verbose_name="Précisions")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Collecte"
        verbose_name_plural = "Collectes"
        ordering = ['starts_at']
        constraints = [
            models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='blood_drive_ends_after_start'),
        ]

    def __str__(self):
        return f"{self.title} — {self.starts_at:%d/%m/%Y}"


class DonorCampaign(models.Model):
    """Appel préventif aux donneurs d'un groupe dans une région (avant une pénurie prévue)."""

    region = models.CharField(max_length=50, choices=REGIONS, verbose_name="Région")
    blood_group = models.CharField(max_length=3, choices=BLOOD_GROUPS, verbose_name="Groupe")
    message = models.CharField(max_length=255, blank=True, verbose_name="Message")
    recipients = models.ManyToManyField(Donor, related_name='campaigns', blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Campagne d'appel aux donneurs"
        verbose_name_plural = "Campagnes d'appel aux donneurs"
        ordering = ['-created_at']

    def __str__(self):
        return f"Campagne {self.blood_group} : {self.get_region_display()}"
