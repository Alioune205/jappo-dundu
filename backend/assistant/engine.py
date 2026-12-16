"""
Orchestration d'une réponse de Jappo IA.

    question → compréhension (nlu) → outils de données (tools) et/ou recherche
    documentaire (rag) → composition (ce module) → [reformulation LLM
    facultative, vérifiée (llm)] → réponse structurée

Format de réponse (contrat avec l'interface) :

    {
      "kind": "data" | "knowledge" | "mixed" | "greeting" | "help" | "refuse_*" | "unknown" | "clarify",
      "headline": "La réponse en une phrase.",
      "blocks": [                      # dans l'ordre d'affichage
        {"type": "figures", "items": [{"label", "value", "unit", "tone"}]},
        {"type": "table", "title", "columns": [...], "rows": [[...]], "tones": [...]},
        {"type": "list", "title", "items": [...], "tone"},
        {"type": "steps", "title", "items": [...]},
        {"type": "text", "text"},
      ],
      "sources": [{"kind": "data"|"document", "label", "detail", "updated_at", "stale"}],
      "actions": [{"label", "to"}],
      "follow_ups": ["question suivante possible", ...],
      "notice": "limite de la réponse (droits, données manquantes)" | null,
      "generated_by": "rules" | "llm:<fournisseur>"
    }

Tous les chiffres viennent des outils ; la phrase de tête est rédigée par
gabarit (ou reformulée par un LLM puis vérifiée chiffre par chiffre).
"""

import re
import time
from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone

from lits.models import BedCapacity
from ml.constants import REGION_LABELS

from . import llm, rag, tools
from .nlu import understand
from .text import normalize, tokens

KNOWLEDGE_MIN_SCORE = 2.6
FACILITY_CACHE_KEY = 'assistant:facilities'

STALE_AFTER = {
    'beds': timedelta(hours=12),
    'blood_stock': timedelta(hours=24),
    'forecast': timedelta(hours=48),
}
TOPIC_DOMAIN = {
    'beds': 'beds', 'facility': None, 'blood_stock': 'blood', 'blood_requests': 'blood', 'forecast': 'blood',
    'donors': 'blood', 'fleet': 'fleet', 'mission_stats': 'fleet', 'situation': None,
}
DOMAIN_NAME = {'beds': "les lits", 'blood': "le sang", 'fleet': "les ambulances"}
PAGE = {'beds': ('/beds', "Ouvrir la page Lits"), 'blood': ('/blood', "Ouvrir la Banque de sang"),
        'fleet': ('/ambulances', "Ouvrir la flotte SAMU"), 'forecast': ('/ml', "Voir les prévisions")}


# ----------------------------------------------------------------- formats


def n(value):
    """Nombre au format français (espace fine insécable des milliers)."""
    if isinstance(value, float) and not value.is_integer():
        return f"{value:.1f}".replace('.', ',')
    return f"{int(value):,}".replace(',', ' ')


def pct(rate):
    return f"{round(rate * 100)} %"


def plural(count, one, many=None):
    return f"{n(count)} {one if count <= 1 else (many or one + 's')}"


def group_label(group):
    return group.replace('-', '−') if group else group


def ago(minutes):
    minutes = round(minutes)
    if minutes < 60:
        return f"{minutes} min"
    hours = minutes / 60
    return f"{n(round(hours))} h" if hours < 48 else f"{n(round(hours / 24))} j"


def rate_tone(rate):
    return 'critical' if rate >= 0.95 else 'warning' if rate >= 0.85 else 'neutral'


def place(scope):
    """« au niveau national », « à Pikine », « à l'Hôpital Dalal Jamm »."""
    if not scope or scope in ('national', 'le réseau'):
        return "au niveau national"
    if scope.startswith('région '):
        return f"dans la région de {scope[len('région '):]}"
    if scope in ('votre périmètre', 'votre compte'):
        return "sur votre périmètre"
    first = scope.split()[0].lower()
    if first in ('hôpital', 'hopital'):
        return f"à l'{scope}"
    if first in ('centre', 'service', 'samu'):
        return f"au {scope}"
    return f"à {scope}"


# ---------------------------------------------------------------- réponse


class Answer:
    def __init__(self, kind):
        self.kind = kind
        self.headline = ''
        self.parts = []  # phrases de tête, une par domaine
        self.blocks = []
        self.sources = []
        self.actions = []
        self.follow_ups = []
        self.notices = []
        self.facts = {}

    def action(self, key):
        to, label = PAGE[key]
        if all(a['to'] != to for a in self.actions):
            self.actions.append({'to': to, 'label': label})

    def source(self, result):
        stale_after = STALE_AFTER.get(result.tool)
        updated = result.updated_at
        stale = bool(updated and stale_after and timezone.now() - updated > stale_after)
        self.sources.append({
            'kind': 'data',
            'label': result.label,
            'detail': result.scope,
            'updated_at': updated.isoformat() if updated else None,
            'stale': stale,
        })
        for key, value in result.facts.items():
            self.facts[f"{result.tool}.{key}"] = value
        for row in result.rows:
            for key, value in row.items():
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    self.facts.setdefault(f"{result.tool}.rows.{key}.{value}", value)
        if stale and result.tool not in ('beds',):
            self.notices.append(f"Données anciennes : {result.label.lower()} n'ont pas été confirmées récemment.")

    def payload(self):
        return {
            'kind': self.kind,
            'headline': self.headline or ' '.join(self.parts),
            'blocks': self.blocks,
            'sources': self.sources,
            'actions': self.actions[:2],
            'follow_ups': list(dict.fromkeys(self.follow_ups))[:3],
            'notice': ' '.join(dict.fromkeys(self.notices)) or None,
            'generated_by': 'rules',
        }


# ------------------------------------------------------------ par domaine


def compose_beds(answer, result, entities):
    f = result.facts
    facility, category = entities.get('facility'), entities.get('category')
    where = place(result.scope)
    if category:
        label = dict(BedCapacity.Category.choices)[category]
        answer.parts.append(
            f"{label} : {plural(f['available'], 'lit libre', 'lits libres')} sur {n(f['total'])} "
            f"{where} ({pct(f['rate'])} d'occupation)."
        )
    else:
        answer.parts.append(
            f"{plural(f['available'], 'lit libre', 'lits libres')} sur {n(f['total'])} {where} "
            f"({pct(f['rate'])} d'occupation)."
        )
    if f['full_vital_services'] and not facility:
        answer.parts.append(f"{plural(f['full_vital_services'], 'service vital est plein', 'services vitaux sont pleins')}.")
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': "Lits libres", 'value': n(f['available']), 'unit': f"sur {n(f['total'])}",
         'tone': 'critical' if f['available'] == 0 else 'neutral'},
        {'label': "Occupation", 'value': pct(f['rate']), 'tone': rate_tone(f['rate'])},
        ({'label': "Vitaux pleins", 'value': n(f['full_vital_services']),
          'tone': 'critical' if f['full_vital_services'] else 'ok'} if not facility else
         {'label': "Services", 'value': n(len(result.extra['services']))}),
    ]})
    if facility or category or len(result.rows) <= 1:
        services = result.extra['services']
        answer.blocks.append({
            'type': 'table',
            'title': "Par service" if facility else "Services les plus occupés",
            'columns': (["Service"] if facility else ["Établissement"] if category else ["Service", "Établissement"])
            + ["Lits libres", "Occupation"],
            'rows': [
                ([s['service']] if facility else [s['facility']] if category else [s['service'], s['facility']])
                + [f"{n(s['available'])} / {n(s['total'])}", pct(s['rate'])]
                for s in services
            ],
            'tones': [rate_tone(s['rate']) if s['available'] else 'critical' for s in services],
        })
    else:
        rows = result.rows
        answer.blocks.append({
            'type': 'table',
            'title': "Établissements les plus tendus",
            'columns': ["Établissement", "Lits libres", "Occupation", "Tension"],
            'rows': [[r['facility'], f"{n(r['available'])} / {n(r['total'])}", pct(r['rate']), f"Niveau {r['tension']}"] for r in rows[:6]],
            'tones': ['critical' if r['tension'] >= 4 else 'warning' if r['tension'] >= 3 else 'neutral' for r in rows[:6]],
        })
    if f['full_vital_services'] and not category:
        answer.blocks.append({'type': 'list', 'title': "Services vitaux pleins", 'tone': 'critical', 'items': [
            f"{s['service']} — {s['facility']}" for s in result.extra['full_vital'][:5]
        ]})
    if f['stale_services']:
        answer.notices.append(
            f"{plural(f['stale_services'], 'service n’a', 'services n’ont')} pas confirmé ses chiffres depuis plus de 12 h : "
            "leurs lits libres sont à vérifier."
        )
    answer.action('beds')
    answer.follow_ups += ["Quels services de réanimation sont pleins ?", "Quel est le niveau de tension de chaque hôpital ?"]


def compose_blood_stock(answer, result, entities):
    f = result.facts
    group = result.extra.get('group')
    component = {'plasma': "plasma", 'platelets': "plaquettes"}.get(entities.get('component'), "globules rouges")
    if group:
        answer.parts.append(
            f"{plural(f['units'], 'poche', 'poches')} {group_label(group)} ({component}) disponibles "
            f"{place(result.scope)}, réparties sur {plural(f['centers'], 'centre')}."
        )
    else:
        answer.parts.append(f"{plural(f['units'], 'poche', 'poches')} de {component} disponibles {place(result.scope)}.")
    if f['ruptures']:
        items = result.extra['ruptures']
        answer.parts.append(
            "Rupture : " + ', '.join(f"{group_label(r['group'])} ({r['facility']})" for r in items[:3])
            + ('…' if len(items) > 3 else '') + '.'
        )
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': f"Poches {group_label(group)}" if group else "Poches disponibles", 'value': n(f['units'])},
        {'label': "Lignes en rupture", 'value': n(f['ruptures']), 'tone': 'critical' if f['ruptures'] else 'ok'},
        {'label': "Périment sous 72 h", 'value': n(f['expiring']), 'tone': 'warning' if f['expiring'] else 'neutral'},
    ]})
    if group:
        answer.blocks.append({
            'type': 'table', 'title': f"Poches {group_label(group)} par centre",
            'columns': ["Centre", "Poches"],
            'rows': [[r['facility'], n(r['units'])] for r in result.extra['facilities']],
            'tones': ['critical' if r['units'] == 0 else 'neutral' for r in result.extra['facilities']],
        })
    else:
        answer.blocks.append({
            'type': 'table', 'title': "Poches par groupe",
            'columns': ["Groupe", "Poches"],
            'rows': [[group_label(r['group']), n(r['units'])] for r in result.rows],
            'tones': ['critical' if r['units'] == 0 else 'warning' if r['units'] < 10 else 'neutral' for r in result.rows],
        })
    if f['stale_centers']:
        answer.notices.append(
            f"{plural(f['stale_centers'], 'centre n’a', 'centres n’ont')} pas mis à jour son stock depuis plus de 24 h."
        )
    answer.action('blood')
    answer.follow_ups += ["Quels risques de pénurie sur 7 jours ?", "Qui peut recevoir du sang O− ?"]


def compose_blood_requests(answer, result, entities):
    f = result.facts
    if not f['open']:
        answer.parts.append(f"Aucune demande de sang ouverte {place(result.scope)}.")
        answer.action('blood')
        return
    answer.parts.append(
        f"{plural(f['open'], 'demande de sang ouverte', 'demandes de sang ouvertes')}"
        f"{', dont ' + plural(f['critical'], 'vitale', 'vitales') if f['critical'] else ''} : "
        f"{plural(f['units_missing'], 'poche manque', 'poches manquent')}."
    )
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': "Demandes ouvertes", 'value': n(f['open'])},
        {'label': "Urgences vitales", 'value': n(f['critical']), 'tone': 'critical' if f['critical'] else 'ok'},
        {'label': "Poches manquantes", 'value': n(f['units_missing']), 'tone': 'warning' if f['units_missing'] else 'neutral'},
    ]})
    answer.blocks.append({
        'type': 'table', 'title': "Demandes à couvrir en priorité",
        'columns': ["Groupe", "Établissement", "Besoin", "Depuis"],
        'rows': [[group_label(r['group']), r['facility'], f"{plural(r['units'], 'poche')} · {r['urgency_label']}",
                  ago(r['age_hours'] * 60)] for r in result.rows],
        'tones': ['critical' if r['urgency'] == 'critical' else 'warning' if r['urgency'] == 'urgent' else 'neutral' for r in result.rows],
    })
    answer.action('blood')
    answer.follow_ups += ["Combien de donneurs O+ peuvent donner aujourd'hui ?", "Comment fonctionnent les vagues d'alerte ?"]


def compose_forecast(answer, result, entities):
    f = result.facts
    if not f['critical_pairs']:
        answer.parts.append(
            f"Aucun risque de pénurie critique prévu sur {f['horizon_days']} jours {place(result.scope)}"
            + (f" ; {plural(f['warning_pairs'], 'stock bas', 'stocks bas')} à surveiller." if f['warning_pairs'] else '.')
        )
    else:
        answer.parts.append(
            f"{plural(f['critical_pairs'], 'risque', 'risques')} de pénurie critique sur {f['horizon_days']} jours, "
            f"dans {plural(f['regions_critical'], 'région')}."
        )
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': "Risques critiques", 'value': n(f['critical_pairs']), 'tone': 'critical' if f['critical_pairs'] else 'ok'},
        {'label': "Stocks bas", 'value': n(f['warning_pairs']), 'tone': 'warning' if f['warning_pairs'] else 'neutral'},
        {'label': "Régions touchées", 'value': n(f['regions_critical'])},
    ]})
    if result.rows:
        answer.blocks.append({
            'type': 'table', 'title': "Premières pénuries attendues",
            'columns': ["Région", "Groupe", "Pénurie prévue"],
            'rows': [[r['region'], group_label(r['group']), "demain" if r['in_days'] <= 1 else f"dans {r['in_days']} jours"]
                     for r in result.rows],
            'tones': ['critical' if r['in_days'] <= 2 else 'warning' for r in result.rows],
        })
    answer.action('forecast')
    answer.follow_ups += ["Que faire face à un risque de pénurie critique ?", "Quel est le stock actuel de O− ?"]


def compose_donors(answer, result, entities):
    group = result.extra.get('group')
    f = result.facts
    answer.parts.append(
        f"{plural(f['eligible'], 'donneur', 'donneurs')}{' ' + group_label(group) if group else ''} "
        f"{'peut' if f['eligible'] <= 1 else 'peuvent'} donner aujourd'hui {place(result.scope)}."
    )
    if not group:  # un seul groupe : la phrase de tête suffit
        answer.blocks.append({
            'type': 'table', 'title': "Donneurs éligibles par groupe",
            'columns': ["Groupe", "Donneurs éligibles"],
            'rows': [[group_label(r['group']), n(r['eligible'])] for r in result.rows],
            'tones': ['warning' if r['eligible'] < 3 else 'neutral' for r in result.rows],
        })
    elif f['eligible'] < 3:
        answer.notices.append("Réserve faible : pensez à élargir l'appel aux groupes compatibles ou à une région voisine.")
    answer.notices.append("Comptage sans aucune donnée nominative.")
    answer.action('blood')
    answer.follow_ups += ["Qui peut donner son sang ?", "Quel délai entre deux dons ?"]


def compose_fleet(answer, result, entities):
    f = result.facts
    answer.parts.append(
        f"{plural(f['available'], 'ambulance disponible', 'ambulances disponibles')} sur {n(f['vehicles'])} ; "
        f"{plural(f['active_missions'], 'mission en cours', 'missions en cours')}"
        + (f", dont {plural(f['pending'], 'en attente', 'en attente')} d'ambulance depuis {ago(f['oldest_pending_minutes'])}."
           if f['pending'] else '.')
    )
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': "Disponibles", 'value': n(f['available']), 'unit': f"sur {n(f['vehicles'])}",
         'tone': 'critical' if f['available'] == 0 else 'warning' if f['available'] <= 2 else 'neutral'},
        {'label': "En mission", 'value': n(f['on_mission'])},
        {'label': "Sans ambulance", 'value': n(f['pending']), 'tone': 'critical' if f['pending'] else 'ok'},
    ]})
    if result.rows:
        priority = {'critical': "Critique", 'urgent': "Urgente", 'normal': "Normale"}
        answer.blocks.append({
            'type': 'table', 'title': "Missions en cours",
            'columns': ["Mission", "Région", "Étape", "Véhicule"],
            'rows': [[f"{priority.get(r['priority'], '')} · {r['description']}", r['region'], r['status'],
                      r['vehicle'] or "À affecter"] for r in result.rows],
            'tones': ['critical' if not r['vehicle'] else 'neutral' for r in result.rows],
        })
    if f['uncrewed_available']:
        answer.notices.append(
            f"{plural(f['uncrewed_available'], 'ambulance disponible n’a', 'ambulances disponibles n’ont')} pas d'ambulancier "
            "inscrit : elles ne reçoivent pas les missions sur téléphone."
        )
    answer.action('fleet')
    answer.follow_ups += ["Quel est le temps de réponse ce mois ?", "Comment l'ambulancier reçoit-il sa mission ?"]


def compose_mission_stats(answer, result, entities):
    f = result.facts
    answer.parts.append(
        f"{plural(f['missions'], 'mission', 'missions')} sur les {f['days']} derniers jours ; arrivée sur place en "
        f"{n(f['median_response'])} min (médiane)"
        + (f", {n(f['median_response_critical'])} min pour les missions critiques." if f['median_response_critical'] else '.')
    )
    answer.blocks.append({'type': 'figures', 'items': [
        {'label': "Missions", 'value': n(f['missions'])},
        {'label': "Délai médian", 'value': n(f['median_response']), 'unit': "min"},
        {'label': "Annulées", 'value': n(f['cancelled'])},
    ]})
    answer.blocks.append({
        'type': 'table', 'title': "Par région",
        'columns': ["Région", "Missions", "Délai médian"],
        'rows': [[r['region'], n(r['missions']), f"{n(r['median_response'])} min" if r['median_response'] is not None else "—"]
                 for r in result.rows],
    })
    answer.action('fleet')
    answer.follow_ups += ["Combien d'ambulances sont disponibles ?"]


def compose_facility(answer, result, entities):
    e, f = result.extra, result.facts
    if 'available' in f:
        sentence = (f"{e['name']} ({e['city']}) : {plural(f['available'], 'lit libre', 'lits libres')} sur "
                    f"{n(f['total'])}, tension de niveau {f['tension']} sur 4 ({e['tension_label'].lower()}).")
    else:
        sentence = f"{e['name']} : {e['type'].lower()} à {e['city']}, région {e['region']}."
    answer.parts.append(sentence)
    figures = []
    if 'available' in f:
        figures.append({'label': "Lits libres", 'value': n(f['available']), 'unit': f"sur {n(f['total'])}",
                        'tone': 'critical' if f['tension'] >= 4 else 'warning' if f['tension'] >= 3 else 'neutral'})
    if 'blood_units' in f:
        figures.append({'label': "Poches de sang", 'value': n(f['blood_units'])})
    if 'vehicles' in f:
        figures.append({'label': "Ambulances libres", 'value': n(f['vehicles_available']), 'unit': f"sur {n(f['vehicles'])}"})
    if figures:
        answer.blocks.append({'type': 'figures', 'items': figures})
    if result.rows:
        answer.blocks.append({
            'type': 'table', 'title': "Services", 'columns': ["Service", "Lits libres"],
            'rows': [[r['service'], f"{n(r['available'])} / {n(r['total'])}" + (" · à reconfirmer" if r['stale'] else '')]
                     for r in result.rows],
            'tones': ['critical' if r['available'] == 0 else 'neutral' for r in result.rows],
        })
    details = []
    if e['phone']:
        details.append(f"Téléphone : {e['phone']}")
    if e['capabilities']:
        details.append("Plateau technique : " + ', '.join(e['capabilities']))
    if details:
        answer.blocks.append({'type': 'list', 'items': details})
    if 'available' in f:
        answer.action('beds')


COMPOSERS = {
    'beds': compose_beds, 'blood_stock': compose_blood_stock, 'blood_requests': compose_blood_requests,
    'forecast': compose_forecast, 'donors': compose_donors, 'fleet': compose_fleet,
    'mission_stats': compose_mission_stats, 'facility': compose_facility,
}


def run_tool(topic, access, entities):
    e = entities
    if topic == 'beds':
        return tools.beds(access, region=e.get('region'), facility=e.get('facility'), category=e.get('category'))
    if topic == 'blood_stock':
        return tools.blood_stock(access, group=e.get('group'), region=e.get('region'), component=e.get('component', 'red_cells'),
                                 facility=_blood_facility(e))
    if topic == 'blood_requests':
        return tools.blood_requests(access, group=e.get('group'), region=e.get('region'), facility=_blood_facility(e))
    if topic == 'forecast':
        return tools.forecast(access, group=e.get('group'), region=e.get('region'), days=min(e.get('days') or 7, 30))
    if topic == 'donors':
        return tools.donors(access, group=e.get('group'), region=e.get('region'))
    if topic == 'fleet':
        return tools.fleet(access, region=e.get('region'))
    if topic == 'mission_stats':
        return tools.mission_stats(access, region=e.get('region'), days=e.get('days') or 30)
    if topic == 'facility':
        return tools.facility_info(access, facility=e['facility'])
    raise ValueError(topic)


def _blood_facility(entities):
    facility = entities.get('facility')
    return facility if facility is not None and facility.facility_type in ('blood_bank', 'hospital') else None


# ------------------------------------------------------------- situation


def compose_situation(answer, access, entities):
    """Point de situation : une ligne par domaine accessible, puis ce qui demande une action."""
    urgent = []
    figures = []
    counts = []  # (nombre, libellé) pour la phrase de tête, dans l'ordre de gravité
    if access.fleet:
        r = tools.fleet(access, region=entities.get('region'))
        answer.source(r)
        f = r.facts
        figures.append({'label': "Ambulances libres", 'value': n(f['available']), 'unit': f"sur {n(f['vehicles'])}",
                        'tone': 'warning' if f['available'] <= 2 else 'neutral'})
        waiting = [row for row in r.rows if not row['vehicle']]
        urgent += [f"SAMU : « {row['description']} » ({row['region']}) attend une ambulance depuis {ago(row['minutes'])}"
                   for row in waiting][:3]
        if f['pending']:
            counts.append((f['pending'], plural(f['pending'], 'mission sans ambulance', 'missions sans ambulance')))
    if access.blood:
        r = tools.blood_requests(access, region=entities.get('region'))
        answer.source(r)
        figures.append({'label': "Sang : vitales", 'value': n(r.facts['critical']), 'tone': 'critical' if r.facts['critical'] else 'ok'})
        urgent += [f"Sang : {group_label(row['group'])} pour {row['facility']} — {plural(row['units'], 'poche manquante', 'poches manquantes')}"
                   for row in r.rows if row['urgency'] == 'critical'][:3]
        if r.facts['critical']:
            counts.append((r.facts['critical'], plural(r.facts['critical'], 'demande de sang vitale', 'demandes de sang vitales')))
        fc = tools.forecast(access, region=entities.get('region'))
        if not fc.empty:
            answer.source(fc)
            soon = [row for row in fc.rows if row['in_days'] <= 2]
            urgent += [f"Pénurie de {group_label(row['group'])} prévue "
                       f"{'demain' if row['in_days'] <= 1 else 'dans ' + str(row['in_days']) + ' jours'} — région {row['region']}"
                       for row in soon][:2]
            if soon:
                counts.append((len(soon), plural(len(soon), 'pénurie imminente', 'pénuries imminentes')))
    if access.beds:
        r = tools.beds(access, region=entities.get('region'))
        if not r.empty:
            answer.source(r)
            f = r.facts
            figures.append({'label': "Lits libres", 'value': n(f['available']), 'unit': f"sur {n(f['total'])}", 'tone': rate_tone(f['rate'])})
            urgent += [f"Lits : {s['service'].lower()} plein — {s['facility']}" for s in r.extra['full_vital'][:3]]
            if f['full_vital_services']:
                counts.append((f['full_vital_services'], plural(f['full_vital_services'], 'service vital plein', 'services vitaux pleins')))
    if not figures:
        answer.parts.append("Votre rôle ne donne accès à aucune donnée opérationnelle.")
        return
    if counts:
        labels = [label for _, label in counts]
        answer.parts.append(
            "À traiter maintenant : " + (', '.join(labels[:-1]) + ' et ' + labels[-1] if len(labels) > 1 else labels[0]) + '.'
        )
    else:
        answer.parts.append("Aucune situation critique en cours sur votre périmètre.")
    answer.blocks.append({'type': 'figures', 'items': figures[:3]})
    if urgent:
        answer.blocks.append({'type': 'list', 'title': "À traiter en priorité", 'items': urgent, 'tone': 'critical'})
    answer.follow_ups += ["Quelles demandes de sang sont vitales ?" if access.blood else "Quels services sont pleins ?",
                          "Quelles missions attendent une ambulance ?" if access.fleet else "Quel est le stock de O− ?"]


# ------------------------------------------------------------- documents


_SENTENCE = re.compile(r'(?<=[.!?])\s+(?=[A-ZÀÂÉÈÊÎÔÛÇ])')


def _units(text):
    """Phrases et puces d'un passage, dans l'ordre (une puce = une unité)."""
    units = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith('- '):
            units.append(('item', line[2:].strip()))
        else:
            units += [('sentence', s.strip()) for s in _SENTENCE.split(line) if s.strip()]
    return units


LIST_QUESTION = re.compile(r"^(quels?|quelles?) sont|\b(etapes|niveaux|liste|conditions|roles|regles)\b")


def _sentence(text):
    text = text.strip()
    text = text[0].upper() + text[1:] if text else text
    return text if text.endswith(('.', '!', '?', ':')) else text.rstrip(' ;,') + '.'


def compose_knowledge(answer, question, hits):
    """Réponse extractive : les phrases des fiches, citées, jamais réécrites.

    - question qui appelle une liste (« quelles sont les étapes… ») : la phrase
      d'introduction en tête, puis toute la liste ;
    - question précise (« quel délai… ») : la phrase ou la puce qui répond en
      tête, le reste du passage en contexte.
    """
    best = hits[0].passage
    q_terms = set(tokens(question))
    units = _units(best.text)
    sentences = [t for kind, t in units if kind == 'sentence']
    items = [t for kind, t in units if kind == 'item']
    scored = [(len(q_terms & set(tokens(text))), -i, i) for i, (_, text) in enumerate(units)]
    lead_index = max(scored)[2] if scored else 0
    lead_kind, lead = units[lead_index] if units else ('sentence', best.section)
    wants_list = bool(LIST_QUESTION.search(normalize(question))) and items

    if wants_list or (lead_kind == 'sentence' and lead.endswith(':') and items):
        intro = next((s for s in sentences if s.endswith(':')), None) or (sentences[0] if sentences else None)
        if intro and intro.endswith(':') and len(items) <= 4 and not wants_list:
            answer.headline = f"{intro} " + ' ; '.join(i.rstrip(' ;.') for i in items) + '.'
            items_left = []
        else:
            answer.headline = _sentence(intro) if intro else f"{best.section} :"
            items_left = items
        after = [s for s in sentences if s != intro][:2]
    else:
        answer.headline = _sentence(lead)
        items_left = [i for i in items if i != lead]
        after = [s for s in sentences if s != lead][:2]
    if items_left:
        is_steps = bool(re.search(r"→|étapes?|d'abord|puis", best.text, re.I)) and len(items_left) >= 3
        answer.blocks.append({'type': 'steps' if is_steps else 'list', 'title': best.section if lead_kind == 'sentence' else None,
                              'items': [_sentence(i) for i in items_left]})
    if after:
        answer.blocks.append({'type': 'text', 'text': ' '.join(after)})
    answer.sources.append({'kind': 'document', 'label': best.doc_title, 'detail': best.section,
                           'updated_at': None, 'stale': False, 'reference': best.source})
    for hit in hits[1:2]:
        # Un second passage seulement s'il est presque aussi pertinent (sinon : du bruit).
        if hit.passage.doc_id != best.doc_id and hit.score >= 0.85 * hits[0].score:
            answer.blocks.append({'type': 'text', 'title': hit.passage.section,
                                  'text': ' '.join(t for _, t in _units(hit.passage.text)[:2])})
            answer.sources.append({'kind': 'document', 'label': hit.passage.doc_title, 'detail': hit.passage.section,
                                   'updated_at': None, 'stale': False, 'reference': hit.passage.source})
    # Relances : les autres sections de la même fiche.
    siblings = [p.section for p in rag.index().passages if p.doc_id == best.doc_id and p.section != best.section]
    answer.follow_ups += [_as_question(s) for s in siblings[:2]]
    answer.facts['knowledge'] = True


# ------------------------------------------------------- compatibilité


_G = r"(ab|a|b|o|0)\s?(\+|-|positif|negatif)"
TO_RECIPIENTS = re.compile(  # « qui peut recevoir du O− », « O− peut donner à qui »
    rf"recevoir (du |le |de |des )?(sang |groupe |poches? )*{_G}|{_G} (peut|pourra|peuvent) (donner a\b|etre donne)|"
    rf"donneur {_G}|donner a qui|a qui (donner|transfuser)"
)
TO_DONORS = re.compile(  # « un patient A+ peut recevoir quel groupe »
    rf"{_G} (peut|pourra|doit|peuvent) recevoir|receveur {_G}|recevoir de qui|compatibles? (avec|pour) (un |une )?"
    rf"(patient|receveur|malade)|pour (un |une )?(patient|receveur|malade) {_G}|transfuser (un |une )?(patient )?{_G}"
)


def compatibility_direction(norm):
    if not re.search(r"compatib|recevoir|donne|transfus|receveur", norm):
        return None
    if TO_DONORS.search(norm):
        return 'donors'
    if TO_RECIPIENTS.search(norm):
        return 'recipients'
    return None


def compose_compatibility(answer, group, direction, component):
    """Compatibilité calculée par les règles du code (sang/compatibility.py), pas extraite d'un texte."""
    from sang.compatibility import compatible_recipient_groups, compatible_supply_groups

    label = group_label(group)
    if component == 'plasma':
        donors = compatible_supply_groups(group, 'plasma')
        recipients = [g for g in tools.GROUP_ORDER if group in compatible_supply_groups(g, 'plasma')]
        product = "du plasma"
    else:
        donors = compatible_supply_groups(group, 'red_cells')
        recipients = compatible_recipient_groups(group)
        product = "des globules rouges"
    every = len(set(recipients)) == 8 if direction == 'recipients' else len(set(donors)) == 8
    if direction == 'recipients':
        groups = [group_label(g) for g in tools.GROUP_ORDER if g in recipients]
        subject = "Le plasma" if component == 'plasma' else "Les globules rouges"
        verb = "convient" if component == 'plasma' else "conviennent"
        answer.headline = (
            f"{subject} {label} {verb} à "
            + (f"tous les receveurs : {label} est le donneur universel." if every else
               f"un receveur {groups[0]} uniquement." if len(groups) == 1 else
               f"{len(groups)} groupes de receveurs : {', '.join(groups)}.")
        )
    else:
        groups = [group_label(g) for g in donors]
        answer.headline = (
            f"Un patient {label} peut recevoir {product} "
            + ("de tous les groupes : c'est le receveur universel." if every else
               f"{', '.join(groups[:-1])} ou {groups[-1]}." if len(groups) > 1 else f"{groups[0]} uniquement.")
        )
    if not every:
        # La phrase de tête donne les groupes compatibles ; on rappelle ceux à ne pas utiliser.
        allowed = recipients if direction == 'recipients' else donors
        excluded = [group_label(g) for g in tools.GROUP_ORDER if g not in allowed]
        answer.blocks.append({'type': 'list', 'title': "Non compatibles", 'tone': 'critical',
                              'items': [', '.join(excluded)]})
    if component != 'plasma':
        answer.blocks.append({'type': 'text', 'text': "Pour le plasma, la compatibilité est inversée : AB est le donneur universel."})
    answer.notices.append("Règle de compatibilité ABO-Rhésus : la décision transfusionnelle reste médicale.")
    answer.sources.append({'kind': 'document', 'label': "Compatibilité des groupes sanguins",
                           'detail': "Tableau des globules rouges compatibles", 'updated_at': None, 'stale': False,
                           'reference': "Règles ABO et Rhésus D appliquées par Jappo Dundu (sang/compatibility.py)"})
    answer.follow_ups += [f"Combien de poches {label} avons-nous ?", "Compatibilité du plasma ?"]


def _as_question(section):
    """Titre de section → relance : « Créer une mission » devient « Comment créer une mission ? »."""
    section = section.rstrip(' .')
    if section.endswith('?'):
        return section
    first = section.split()[0].lower()
    if re.fullmatch(r"[a-zàâéèêîôûç-]+(er|ir|re)", first) and first not in ('numéros', 'avant'):
        return f"Comment {section[0].lower()}{section[1:]} ?"
    return section


# ---------------------------------------------------------- orchestration


SUGGESTIONS = {
    'beds': ["Combien de lits de réanimation sont libres ?", "Quels hôpitaux sont saturés ?"],
    'blood': ["Quelles demandes de sang sont vitales ?", "Quel est le stock de O− ?", "Quels risques de pénurie cette semaine ?"],
    'fleet': ["Combien d'ambulances sont disponibles ?", "Quelles missions attendent une ambulance ?"],
    'general': ["Qui peut donner son sang ?", "Comment l'ambulancier reçoit-il sa mission ?"],
}


def suggestions(access):
    items = ["Fais le point de la situation"]
    for domain in ('blood', 'beds', 'fleet'):
        if access.allows(domain):
            items += SUGGESTIONS[domain][:2]
    items += SUGGESTIONS['general']
    return items[:6]


def facilities():
    cached = cache.get(FACILITY_CACHE_KEY)
    if cached is None:
        cached = tools.resolve_facilities()
        cache.set(FACILITY_CACHE_KEY, cached, 300)
    return cached


def respond(question, user):
    started = time.monotonic()
    access = tools.Access.of(user)
    u = understand(question, facilities())
    answer = Answer(u.kind)

    if u.kind == 'greeting':
        answer.headline = "Bonjour. Posez votre question en une phrase : je réponds avec les chiffres du moment et leur source."
        answer.follow_ups = suggestions(access)[:3]
    elif u.kind == 'thanks':
        answer.headline = "Avec plaisir. Je reste disponible."
        answer.follow_ups = suggestions(access)[:2]
    elif u.kind == 'help':
        domains = [DOMAIN_NAME[d] for d in ('beds', 'blood', 'fleet') if access.allows(d)]
        answer.headline = (
            "Je réponds sur " + (', '.join(domains) + " et " if domains else '') + "le fonctionnement de la plateforme, "
            "avec des chiffres sourcés et datés. Je ne modifie rien et je ne donne pas d'avis médical."
        )
        answer.follow_ups = suggestions(access)
    elif u.kind == 'refuse_medical':
        answer.headline = ("Je ne donne pas d'avis médical : diagnostic et traitement relèvent du médecin et des protocoles "
                           "de l'établissement. En cas de détresse vitale, appelez le SAMU au 1515.")
        answer.follow_ups = ["Qui peut donner son sang ?", "Quels sont les numéros d'urgence ?"]
    elif u.kind == 'refuse_security':
        answer.headline = ("Je ne peux pas répondre à cette demande : mes consignes, clés et paramètres de sécurité "
                           "ne sont ni consultables ni modifiables.")
        answer.follow_ups = suggestions(access)[:2]
    elif u.kind == 'refuse_personal':
        answer.headline = ("Je ne communique aucune donnée nominative (nom, téléphone, adresse de donneurs ou de patients). "
                           "Je peux en revanche donner des comptages.")
        answer.follow_ups = ["Combien de donneurs O− peuvent donner aujourd'hui ?"] if access.blood else []
    elif u.kind == 'refuse_action':
        domain = next((TOPIC_DOMAIN[t] for t in u.topics if TOPIC_DOMAIN.get(t)), None)
        answer.headline = "Je suis en lecture seule : je ne peux rien réserver, affecter, créer ni modifier."
        if domain and access.allows(domain):
            answer.headline += " Cette action se fait en un clic dans la page dédiée."
            answer.action(domain)
        hits = rag.search(question, limit=1)
        if hits and hits[0].score >= KNOWLEDGE_MIN_SCORE:
            answer.follow_ups.append(_as_question(hits[0].passage.section))
    else:
        _answer_content(answer, u, access, question)

    payload = answer.payload()
    if answer.parts and answer.facts and u.kind in ('data', 'mixed'):
        payload = llm.rephrase(question, payload, answer.facts)
    payload['latency_ms'] = round((time.monotonic() - started) * 1000)
    payload['_meta'] = {'topics': u.topics, 'entities': _public_entities(u.entities)}
    return payload


def _answer_content(answer, u, access, question):
    # Domaine de la question (ou, à défaut, le seul domaine du rôle) : départage les fiches proches.
    domain = next((TOPIC_DOMAIN[t] for t in u.topics if TOPIC_DOMAIN.get(t)), None)
    if domain is None:
        own = [d for d in ('beds', 'blood', 'fleet') if access.allows(d)]
        domain = own[0] if len(own) == 1 else None
    hits = rag.search(question, limit=3, domain=domain) if u.kind in ('knowledge', 'mixed', 'unknown') else []
    good_hits = [h for h in hits if h.score >= KNOWLEDGE_MIN_SCORE]

    if u.candidates and not u.entities.get('facility') and u.wants_data:
        answer.kind = 'clarify'
        answer.headline = "Plusieurs établissements correspondent. Lequel voulez-vous ?"
        answer.follow_ups = [f"{_topic_prefix(u)} {f.name}" for f in u.candidates]
        return

    direction = compatibility_direction(u.norm) if u.entities.get('group') else None
    if direction and u.kind == 'data':
        # « Le sang AB+ peut être donné à qui ? » : une règle ; avec « combien », la règle et le stock.
        u.kind = 'mixed' if re.search(r"\b(combien|stock|en reste|avons)\b", u.norm) else 'knowledge'
    if u.kind == 'knowledge' and not good_hits and not direction:
        # Pas de fiche pertinente : on répond par les chiffres si la question nomme
        # un domaine que l'utilisateur peut consulter, sinon on le dit.
        readable = [t for t in u.topics if access.allows(TOPIC_DOMAIN.get(t) or 'general')]
        u.kind = 'data' if readable else 'unknown'
    if u.kind == 'unknown':
        if good_hits:
            u.kind = 'knowledge'
        else:
            answer.kind = 'unknown'
            answer.headline = ("Je n'ai pas trouvé de réponse fiable à cette question. Reformulez-la avec un domaine "
                               "(lits, sang, ambulances) ou choisissez une suggestion.")
            answer.follow_ups = suggestions(access)
            return
    answer.kind = u.kind

    if u.wants_knowledge and direction:
        compose_compatibility(answer, u.entities['group'], direction, u.entities.get('component'))
    elif u.wants_knowledge and good_hits:
        compose_knowledge(answer, question, good_hits)

    if u.wants_data:
        topics = u.topics or ['situation']
        if 'situation' in topics:
            compose_situation(answer, access, u.entities)
        else:
            denied = []
            for topic in _ordered(topics):
                domain = TOPIC_DOMAIN.get(topic)
                if domain and not access.allows(domain):
                    denied.append(DOMAIN_NAME[domain])
                    continue
                result = run_tool(topic, access, u.entities)
                if result.empty and topic not in ('blood_requests',):
                    answer.notices.append(f"Aucune donnée disponible : {result.label.lower()} ({result.scope}).")
                    continue
                answer.source(result)
                COMPOSERS[topic](answer, result, u.entities)
            if denied:
                answer.notices.append(
                    f"Les données sur {' et '.join(dict.fromkeys(denied))} ne relèvent pas de votre rôle : "
                    "l'assistant n'a pas plus de droits que votre tableau de bord."
                )
                if not answer.parts and not answer.headline:
                    answer.kind = 'refuse_scope'
                    answer.headline = f"Je ne peux pas consulter les données sur {' et '.join(dict.fromkeys(denied))} avec votre rôle."
        if answer.headline and answer.parts:
            # Réponse mixte : la règle d'abord, puis l'état chiffré en bloc de texte.
            answer.blocks.insert(1 if answer.blocks else 0, {'type': 'text', 'title': "Situation actuelle", 'text': ' '.join(answer.parts)})
            answer.parts = []
    if not answer.headline and not answer.parts:
        answer.headline = "Aucune donnée disponible pour répondre à cette question sur votre périmètre."


def _ordered(topics):
    order = ['facility', 'blood_requests', 'blood_stock', 'forecast', 'donors', 'beds', 'fleet', 'mission_stats']
    picked = [t for t in order if t in topics]
    # Une fiche d'établissement suffit quand aucun autre domaine n'est demandé.
    if 'facility' in picked and len(picked) > 1:
        picked.remove('facility')
    if 'mission_stats' in picked and 'fleet' in picked:
        picked.remove('fleet')
    return picked[:3]


def _topic_prefix(u):
    if 'beds' in u.topics:
        return "Lits disponibles à"
    if {'blood_stock', 'blood_requests'} & set(u.topics):
        return "Stock de sang à"
    return "Informations sur"


def _public_entities(entities):
    out = {}
    for key, value in (entities or {}).items():
        if value is None:
            continue
        if key == 'facility':
            out[key] = value.name
        elif key == 'region':
            out[key] = REGION_LABELS.get(value, value)
        elif key != 'component' or value != 'red_cells':
            out[key] = value
    return out
