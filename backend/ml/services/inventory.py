"""
Historique ML alimenté par l'inventaire réel de la banque de sang.

Le stock opérationnel (``sang.BloodStock`` : page Banque de sang, commandes
de poches, SIH) est la source de vérité. Chaque mouvement écrit le relevé du
jour dans ``BloodStockRecord``, sous le nom de l'établissement : tableaux de
bord et prévisions lisent ainsi les mêmes chiffres que la banque de sang, et
le modèle apprend peu à peu sur des données réelles au lieu de la simulation.

Le modèle suit les globules rouges (CGR), unité de référence de la
transfusion ; plasma et plaquettes restent hors de l'historique.

Auteur : El Hadji Massogui Diop
"""

from django.db.models import Sum
from django.utils import timezone

from ml.models import BloodStockRecord

TRACKED_COMPONENT = 'red_cells'


def record_inventory(facility, blood_group, *, date=None):
    """Relevé du jour (ou de ``date``) d'un groupe, tiré du stock réel.

    Un relevé simulé du même jour est remplacé ; un relevé du SIH ou d'un
    import garde sa source (seul le stock disponible est recalé).
    """
    from sang.models import BloodStock

    date = date or timezone.localdate()
    units = (
        BloodStock.objects.filter(facility=facility, blood_group=blood_group, component=TRACKED_COMPONENT)
        .aggregate(total=Sum('units_available'))['total']
        or 0
    )
    record, created = BloodStockRecord.objects.get_or_create(
        center_name=facility.name,
        blood_group=blood_group,
        date=date,
        defaults={
            'region': facility.region,
            'units_available': units,
            'source': BloodStockRecord.Source.INVENTORY,
        },
    )
    if not created:
        record.units_available = units
        record.region = facility.region
        if record.source == BloodStockRecord.Source.SYNTHETIC:
            record.source = BloodStockRecord.Source.INVENTORY
        record.save(update_fields=['units_available', 'region', 'source'])
    return record


def snapshot_inventory(date=None):
    """Relevé du jour de chaque groupe tenu en stock (globules rouges).

    Lancé avant les prévisions quotidiennes (``predict_shortages``) : les
    séries restent continues même les jours sans mouvement de stock.
    Renvoie le nombre de relevés écrits.
    """
    from sang.models import BloodStock

    lines = (
        BloodStock.objects.filter(component=TRACKED_COMPONENT, facility__is_active=True)
        .select_related('facility')
        .order_by('facility_id', 'blood_group')
    )
    seen = set()
    for line in lines:
        key = (line.facility_id, line.blood_group)
        if key not in seen:
            seen.add(key)
            record_inventory(line.facility, line.blood_group, date=date)
    return len(seen)
