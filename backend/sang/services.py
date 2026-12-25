"""
Logique métier du module Sang.

Algorithme d'appariement donneurs ↔ demande (``find_matching_donors``) :
1. groupes compatibles avec le receveur (ABO/Rh, ``compatibility``) ;
2. donneurs éligibles aujourd'hui (âge, délai depuis le dernier don,
   disponibilité, compte actif), filtrés en SQL ;
3. exclusion des donneurs ayant déjà répondu à la demande ;
4. recherche géographique autour de l'établissement, dans le rayon de la
   demande, du plus proche au plus éloigné (PostGIS : index GiST + KNN).

Les opérations qui modifient une demande verrouillent sa ligne
(``select_for_update``) : deux confirmations simultanées ne peuvent pas
dépasser le nombre de poches demandé.

Auteur : Ibrahima Khalilou Diallo
"""

import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from geo.distance import GeoPoint
from geo.search import MAX_RESULTS, nearest
from users.exceptions import Conflict

from . import eligibility, notifications
from .compatibility import can_donate, compatible_donor_groups, compatible_recipient_groups
from .models import MAX_SEARCH_RADIUS_KM, BloodRequest, Donation, Donor, DonorResponse

logger = logging.getLogger('jappo_dundu.sang')

Status = BloodRequest.Status
ResponseStatus = DonorResponse.Status


def facility_point(facility):
    return GeoPoint(facility.latitude, facility.longitude)


# =============================================================
# RECHERCHE
# =============================================================


def find_matching_donors(blood_request, *, radius_km=None, limit=20, today=None, queryset=None):
    """Donneurs éligibles et compatibles les plus proches de l'établissement.

    Chaque donneur retourné porte ``distance_m``. ``queryset`` restreint les
    candidats (ex. donneurs pas encore alertés, voir ``sang.alerts``).
    """
    radius_km = min(radius_km or blood_request.search_radius_km, blood_request.search_radius_km)
    if blood_request.rare_phenotype:
        # Phénotype rare : seuls les donneurs du registre, recherchés sans limite de rayon.
        queryset = (queryset if queryset is not None else Donor.objects.all()).filter(
            rare_phenotype=blood_request.rare_phenotype
        )
        radius_km = MAX_SEARCH_RADIUS_KM * 10
    queryset = (
        (queryset if queryset is not None else Donor.objects.all())
        .eligible(today)
        .filter(blood_group__in=compatible_donor_groups(blood_request.blood_group))
        .exclude(responses__blood_request=blood_request)
        .exclude(
            responses__status=DonorResponse.Status.ACCEPTED,
            responses__blood_request__status=BloodRequest.Status.OPEN,
        )
        .select_related('user')
    )
    return nearest(
        queryset,
        facility_point(blood_request.facility),
        radius_m=radius_km * 1000,
        limit=limit,
    )


def find_nearby_requests(donor, point, *, radius_km, limit):
    """Demandes ouvertes compatibles, dont le rayon de recherche atteint ``point``.

    Une demande de phénotype rare n'atteint que les donneurs de ce phénotype,
    où qu'ils soient (en tête de liste). Chaque demande retournée porte
    ``distance_m`` (établissement ↔ point).
    """
    queryset = BloodRequest.objects.filter(
        status=Status.OPEN,
        blood_group__in=compatible_recipient_groups(donor.blood_group),
        facility__is_active=True,
    ).select_related('facility')
    candidates = nearest(
        queryset,
        point,
        radius_m=radius_km * 1000,
        limit=MAX_RESULTS,
        latitude_field='facility__latitude',
        longitude_field='facility__longitude',
    )
    reachable = [
        req for req in candidates if req.distance_m <= req.search_radius_km * 1000 and not req.rare_phenotype
    ]
    if donor.rare_phenotype:
        # Registre des groupes rares : ses demandes atteignent le donneur où qu'il soit.
        rare = nearest(
            queryset.filter(rare_phenotype=donor.rare_phenotype),
            point,
            radius_m=MAX_SEARCH_RADIUS_KM * 10 * 1000,
            limit=MAX_RESULTS,
            latitude_field='facility__latitude',
            longitude_field='facility__longitude',
        )
        reachable = sorted([*rare, *reachable], key=lambda req: (not req.rare_phenotype, req.distance_m))
    return reachable[:limit]


# =============================================================
# DEMANDES
# =============================================================


def create_request(*, facility, created_by, **data):
    if not facility.is_active:
        raise Conflict("Cet établissement est désactivé.")
    with transaction.atomic():
        blood_request = BloodRequest.objects.create(
            facility=facility, created_by=created_by, **data
        )
        notifications.notify_request(blood_request, notifications.REQUEST_CREATED)
    logger.info(
        "Demande de sang %s créée : %s × %d, établissement=%s",
        blood_request.pk,
        blood_request.blood_group,
        blood_request.units_needed,
        facility.pk,
    )
    return blood_request


def _locked_request(blood_request):
    locked = BloodRequest.objects.select_for_update().get(pk=blood_request.pk)
    # Évite une requête pour l'établissement, déjà chargé par l'appelant.
    locked.facility = blood_request.facility
    return locked


def _close(blood_request, status):
    blood_request.status = status
    blood_request.closed_at = timezone.now()


@transaction.atomic
def update_request(blood_request, **changes):
    """Modifie une demande ouverte ; la clôture si le besoin est couvert."""
    blood_request = _locked_request(blood_request)
    if not blood_request.is_open:
        raise Conflict("Seule une demande ouverte peut être modifiée.")
    units_needed = changes.get('units_needed', blood_request.units_needed)
    if units_needed < blood_request.units_collected:
        raise Conflict(
            f"{blood_request.units_collected} poche(s) déjà collectée(s) : "
            f"le besoin ne peut pas être inférieur."
        )
    for field, value in changes.items():
        setattr(blood_request, field, value)
    event = notifications.REQUEST_UPDATED
    if blood_request.units_remaining == 0:
        _close(blood_request, Status.FULFILLED)
        event = notifications.REQUEST_CLOSED
    blood_request.save()
    notifications.notify_request(blood_request, event)
    return blood_request


@transaction.atomic
def cancel_request(blood_request):
    blood_request = _locked_request(blood_request)
    if not blood_request.is_open:
        raise Conflict("Cette demande est déjà clôturée.")
    _close(blood_request, Status.CANCELLED)
    blood_request.save(update_fields=['status', 'closed_at', 'updated_at'])
    notifications.notify_request(blood_request, notifications.REQUEST_CLOSED)
    logger.info("Demande de sang %s annulée", blood_request.pk)
    return blood_request


# =============================================================
# RÉPONSES DES DONNEURS
# =============================================================


@transaction.atomic
def on_my_way(donor, blood_request, point):
    """Le donneur engagé part : heure d'arrivée estimée transmise à l'établissement."""
    from geo.routing import travel_time

    response = (
        DonorResponse.objects.select_for_update()
        .filter(blood_request=blood_request, donor=donor, status=ResponseStatus.ACCEPTED)
        .first()
    )
    if response is None:
        raise Conflict("Acceptez d'abord la demande.")
    facility = blood_request.facility
    travel = travel_time(point, facility.latitude, facility.longitude)
    now = timezone.now()
    response.on_the_way_at = response.on_the_way_at or now
    response.eta_at = now + timedelta(minutes=travel.minutes)
    response.save(update_fields=['on_the_way_at', 'eta_at', 'updated_at'])
    notifications.notify_response(response)
    return response


@transaction.atomic
def mark_arrived(blood_request, response_id):
    """Accueil du donneur au centre (carte présentée) ; le don se confirme ensuite."""
    response = _locked_response(blood_request, response_id)
    if response is None:
        return None
    if response.status != ResponseStatus.ACCEPTED:
        raise Conflict("Seul un donneur engagé peut être accueilli.")
    response.arrived_at = response.arrived_at or timezone.now()
    response.save(update_fields=['arrived_at', 'updated_at'])
    notifications.notify_response(response)
    return response


@transaction.atomic
def respond(donor, blood_request, status, *, today=None):
    """Enregistre la réponse d'un donneur (accepter, décliner, se désister)."""
    if status not in DonorResponse.DONOR_STATUSES:
        raise ValueError(f"Statut de réponse invalide : {status!r}.")
    blood_request = _locked_request(blood_request)
    if not blood_request.is_open:
        raise Conflict("Cette demande est clôturée.")
    if not can_donate(donor.blood_group, blood_request.blood_group):
        raise Conflict("Votre groupe sanguin n'est pas compatible avec cette demande.")

    response = (
        DonorResponse.objects.select_for_update()
        .filter(blood_request=blood_request, donor=donor)
        .first()
    )
    if response is not None and response.status in DonorResponse.FINAL_STATUSES:
        raise Conflict("Votre participation à cette demande est déjà clôturée.")
    if status == ResponseStatus.CANCELLED and (
        response is None or response.status != ResponseStatus.ACCEPTED
    ):
        raise Conflict("Seul un engagement accepté peut être annulé.")
    if status == ResponseStatus.ACCEPTED:
        reasons = donor.ineligibility_reasons(today)
        if reasons:
            raise Conflict(" ".join(reasons))
        # Un seul don possible par période d'espacement : un seul engagement à la fois.
        engaged = (
            DonorResponse.objects.filter(
                donor=donor,
                status=ResponseStatus.ACCEPTED,
                blood_request__status=BloodRequest.Status.OPEN,
            )
            .exclude(blood_request=blood_request)
            .select_related('blood_request__facility')
            .first()
        )
        if engaged is not None:
            raise Conflict(
                f"Vous êtes déjà attendu à {engaged.blood_request.facility.name}. "
                "Les dons doivent être espacés (règle CNTS) : annulez cet engagement "
                "pour en accepter un autre."
            )

    if response is None:
        response = DonorResponse.objects.create(
            blood_request=blood_request, donor=donor, status=status
        )
    else:
        response.status = status
        response.save(update_fields=['status', 'updated_at'])
    response.blood_request = blood_request
    notifications.notify_response(response)
    return response


def _locked_response(blood_request, response_id):
    try:
        return (
            DonorResponse.objects.select_for_update()
            .select_related('donor')
            .get(pk=response_id, blood_request=blood_request)
        )
    except DonorResponse.DoesNotExist:
        return None


def _check_donation_rules(donor, donated_on):
    """Refuse un don qui enfreint l'espacement ou le plafond annuel du CNTS."""
    window = timedelta(days=eligibility.YEAR_DAYS)
    dates = list(
        donor.donations.filter(
            donated_on__gt=donated_on - window, donated_on__lt=donated_on + window
        ).values_list('donated_on', flat=True)
    )
    reason = eligibility.donation_conflict(donor.sex, donated_on, dates)
    if reason:
        raise Conflict(reason)


def _release_other_engagements(donor, keep=None):
    """Don enregistré : les autres engagements du donneur tombent (il ne peut plus donner)."""
    others = DonorResponse.objects.select_related('blood_request').filter(
        donor=donor, status=ResponseStatus.ACCEPTED
    )
    if keep is not None:
        others = others.exclude(pk=keep.pk)
    for other in others:
        other.status = ResponseStatus.CANCELLED
        other.save(update_fields=['status', 'updated_at'])
        notifications.notify_response(other)
        logger.info(
            "Engagement libéré après un don : demande=%s donneur=%s",
            other.blood_request_id,
            donor.pk,
        )


@transaction.atomic
def confirm_donation(blood_request, response_id, *, recorded_by, donated_on=None):
    """Confirme le don d'un donneur engagé : historique, stock collecté, clôture."""
    blood_request = _locked_request(blood_request)
    response = _locked_response(blood_request, response_id)
    if response is None:
        return None
    if not blood_request.is_open:
        raise Conflict("Cette demande est clôturée.")
    if response.status != ResponseStatus.ACCEPTED:
        raise Conflict("Seul un donneur ayant accepté peut voir son don confirmé.")

    donated_on = donated_on or timezone.localdate()
    _check_donation_rules(response.donor, donated_on)
    donation = Donation.objects.create(
        donor=response.donor,
        facility=blood_request.facility,
        donated_on=donated_on,
        blood_request=blood_request,
        response=response,
        recorded_by=recorded_by,
    )
    response.status = ResponseStatus.DONATED
    response.save(update_fields=['status', 'updated_at'])
    response.donor.record_donation_date(donated_on)
    _release_other_engagements(response.donor, keep=response)

    blood_request.units_collected += 1
    event = notifications.REQUEST_UPDATED
    if blood_request.units_remaining == 0:
        _close(blood_request, Status.FULFILLED)
        event = notifications.REQUEST_CLOSED
    blood_request.save()

    response.blood_request = blood_request
    notifications.notify_response(response)
    notifications.notify_request(blood_request, event)
    # « Votre don a servi » : le donneur sait où est allé son sang.
    from push.services import notify_donation_used

    transaction.on_commit(lambda: notify_donation_used(response.donor.user_id, blood_request.facility.name))

    # Gamification : évaluation et attribution des badges mérités
    try:
        from . import gamification
        gamification.evaluate_and_award_badges(response.donor)
    except Exception as exc:  # noqa: BLE001 — un badge manqué ne bloque pas le don
        logger.warning("Échec évaluation gamification donneur %s : %s", response.donor_id, exc)

    logger.info(
        "Don confirmé : demande=%s donneur=%s (%d/%d)",
        blood_request.pk,
        response.donor_id,
        blood_request.units_collected,
        blood_request.units_needed,
    )
    return donation


@transaction.atomic
def mark_no_show(blood_request, response_id):
    """Signale qu'un donneur engagé ne s'est pas présenté."""
    blood_request = _locked_request(blood_request)
    response = _locked_response(blood_request, response_id)
    if response is None:
        return None
    if response.status != ResponseStatus.ACCEPTED:
        raise Conflict("Seul un donneur ayant accepté peut être signalé absent.")
    response.status = ResponseStatus.NO_SHOW
    response.save(update_fields=['status', 'updated_at'])
    response.blood_request = blood_request
    notifications.notify_response(response)
    return response


# =============================================================
# DONS SPONTANÉS
# =============================================================


@transaction.atomic
def record_donation(*, donor, facility, donated_on=None, recorded_by=None):
    """Enregistre un don hors demande (don spontané au centre de transfusion)."""
    donated_on = donated_on or timezone.localdate()
    donor = Donor.objects.select_for_update().get(pk=donor.pk)
    _check_donation_rules(donor, donated_on)
    donation = Donation.objects.create(
        donor=donor,
        facility=facility,
        donated_on=donated_on,
        recorded_by=recorded_by,
    )
    donor.record_donation_date(donated_on)
    _release_other_engagements(donor)

    # Gamification : évaluation et attribution des badges mérités
    try:
        from . import gamification
        gamification.evaluate_and_award_badges(donor)
    except Exception as exc:  # noqa: BLE001 — un badge manqué ne bloque pas le don
        logger.warning("Échec évaluation gamification donneur %s : %s", donor.pk, exc)

    logger.info("Don enregistré : donneur=%s établissement=%s", donor.pk, facility.pk)
    return donation
