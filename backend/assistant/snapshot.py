"""
Photographie du réseau envoyée au modèle de langage avec la question.

Uniquement des données agrégées ou institutionnelles : établissements, lits
par service, demandes de sang (groupe, urgence, poches) et stocks de poches.
Jamais de nom, de téléphone ni d'adresse de patient, de donneur ou d'appelant :
ces données partent chez un fournisseur externe (Gemini, Grok).

Chacun n'y trouve que ce qu'il consulte déjà sur le site : l'administrateur
général voit tout ; les gestionnaires de lits, les lits de tout le réseau ; les
gestionnaires du sang, leur établissement (CNTS : sa région). Une rubrique hors
périmètre est absente, et non vide : le modèle ne la prend pas pour un zéro.
Les totaux et les classements sont calculés ici : un modèle de langage additionne
et compare mal.
"""

from collections import Counter, defaultdict

from lits.models import BedCapacity
from sang.models import BloodRequest, BloodStock
from security.roles import Domain, can_view
from users.models import HealthFacility
from users.permissions import facilities_in_scope
from users.services import user_facility_id


def network_snapshot(user):
    """Situation actuelle des établissements que ``user`` consulte, sous forme de dictionnaire JSON."""
    see_beds = can_view(user, Domain.BEDS)
    blood_ids = set(facilities_in_scope(user, Domain.BLOOD).values_list('pk', flat=True))
    own_id = user_facility_id(user)

    facilities = HealthFacility.objects.filter(is_active=True).order_by('name')
    if not see_beds:
        facilities = facilities.filter(pk__in=blood_ids)
    services = _services() if see_beds else {}
    requests, stocks = _requests(blood_ids), _stocks(blood_ids)

    def describe(facility):
        entry = {
            'nom': facility.name,
            'type': facility.get_facility_type_display(),
            'ville': facility.city,
            'region': facility.get_region_display(),
        }
        if facility.pk == own_id:
            entry['etablissement_de_l_utilisateur'] = True
        if see_beds:
            entry['services'] = services.get(facility.pk, [])
            entry['total_lits'] = _bed_total(entry['services'])
        if facility.pk in blood_ids:
            entry['demandes_de_sang_ouvertes'] = requests.get(facility.pk, [])
            entry['stock_de_sang'] = list(stocks.get(facility.pk, {}).values())
        return entry

    entries = [describe(facility) for facility in facilities]
    return {
        'totaux': _totals(entries, see_beds, bool(blood_ids)),
        'classements': _rankings(entries, see_beds, bool(blood_ids)),
        'etablissements': entries,
    }


BED_COUNTS = ('lits_total', 'lits_occupes', 'lits_reserves', 'lits_libres')


def _bed_total(services):
    return {count: sum(service[count] for service in services) for count in BED_COUNTS}


def _ranked(values):
    """{nom: valeur}, de la plus grande à la plus petite."""
    return dict(sorted(values.items(), key=lambda item: (-item[1], item[0])))


def _rankings(entries, see_beds, see_blood):
    """Établissements comparés entre eux, toujours du plus grand au plus petit."""
    rankings = {}
    if see_beds:
        with_beds = [entry for entry in entries if entry['total_lits']['lits_total']]
        rankings['lits_libres'] = _ranked({e['nom']: e['total_lits']['lits_libres'] for e in with_beds})
        rankings['taux_d_occupation_en_pourcent'] = _ranked(
            {e['nom']: round(100 * e['total_lits']['lits_occupes'] / e['total_lits']['lits_total']) for e in with_beds}
        )
        by_service = defaultdict(dict)
        for entry in with_beds:
            for service in entry['services']:
                by_service[service['service']][entry['nom']] = service['lits_libres']
        rankings['lits_libres_par_service'] = {name: _ranked(free) for name, free in by_service.items()}
    if see_blood:
        stock = defaultdict(lambda: defaultdict(dict))
        for entry in entries:
            for line in entry.get('stock_de_sang', []):
                for group, units in line['poches_disponibles'].items():
                    stock[line['produit']][group][entry['nom']] = units
        rankings['stock_de_sang_par_groupe'] = {
            product: {group: _ranked(units) for group, units in groups.items()} for product, groups in stock.items()
        }
    return rankings


def _totals(entries, see_beds, see_blood):
    """Totaux de tous les établissements de la photographie."""
    totals = {'nombre_d_etablissements': len(entries)}
    if see_beds:
        by_service = defaultdict(list)
        for entry in entries:
            for service in entry['services']:
                by_service[service['service']].append(service)
        totals['lits'] = _bed_total([service for services in by_service.values() for service in services])
        totals['lits_par_service'] = {name: _bed_total(services) for name, services in by_service.items()}
    if see_blood:
        requests = [r for entry in entries for r in entry.get('demandes_de_sang_ouvertes', [])]
        missing = Counter()
        for r in requests:
            missing[r['groupe']] += r['poches_manquantes']
        stock = defaultdict(Counter)
        for entry in entries:
            for line in entry.get('stock_de_sang', []):
                stock[line['produit']].update(line['poches_disponibles'])
        totals['demandes_de_sang_ouvertes'] = len(requests)
        totals['poches_manquantes_par_groupe'] = dict(missing)
        totals['stock_de_sang_par_produit'] = {product: dict(groups) for product, groups in stock.items()}
    return totals


def _services():
    services = defaultdict(list)
    for c in BedCapacity.objects.filter(facility__is_active=True):
        services[c.facility_id].append(
            {
                'service': c.get_category_display(),
                'lits_total': c.total_beds,
                'lits_occupes': c.occupied_beds,
                'lits_reserves': c.reserved_beds,
                'lits_libres': c.available_beds,
            }
        )
    return services


def _requests(facility_ids):
    requests = defaultdict(list)
    for r in BloodRequest.objects.filter(status=BloodRequest.Status.OPEN, facility_id__in=facility_ids):
        requests[r.facility_id].append(
            {
                'groupe': r.blood_group,
                'urgence': r.get_urgency_display(),
                'poches_demandees': r.units_needed,
                'poches_manquantes': r.units_remaining,
            }
        )
    return requests


def _stocks(facility_ids):
    """Par établissement puis par produit : poches disponibles de chaque groupe."""
    stocks = defaultdict(dict)
    for s in BloodStock.objects.filter(facility_id__in=facility_ids):
        line = stocks[s.facility_id].setdefault(
            s.component,
            {'produit': s.get_component_display(), 'poches_disponibles': {}, 'dont_perimant_sous_72h': {}},
        )
        line['poches_disponibles'][s.blood_group] = s.units_available
        if s.units_expiring_soon:
            line['dont_perimant_sous_72h'][s.blood_group] = s.units_expiring_soon
    return stocks
