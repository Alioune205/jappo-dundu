"""
Réponses en wolof de Jappo IA (site) : l'IA comprend la question, le serveur y répond.

Un modèle de langage comprend bien une question en wolof, même mal transcrite,
mais il écrit un wolof maladroit et choisit mal les chiffres à citer. Il rend
donc seulement une *demande* (sujet, établissements, services, groupes : voir
providers.py) et ``compose`` en fait la réponse, avec les données de snapshot.py
et les phrases de ``PHRASES``. Toute question sur les lits ou le sang reçoit
ainsi une réponse complète, exacte et toujours dite de la même façon.

Pour corriger le wolof, il suffit de modifier ``PHRASES`` : chaque phrase y est
avec son sens en français, qui sert aussi de traduction sous la réponse.
Les tournures viennent des textes de l'équipe
(mobile/assets/audio/wo/TEXTES_A_ENREGISTRER.md) et des mots des utilisateurs
(« manke na », « mankewul »).
"""

import re
import unicodedata

# clé : (wolof, français). {h} : « hôpital Fann » ; {n} : un nombre ; {g} : groupe(s) ; {s} : service.
PHRASES = {
    # Lits
    'lits_hopital': ('{H}, {n} lit ñoo fa des ci {t}.', '{Hf} : {n} lits libres sur {t}.'),
    'lit_hopital': ('{H}, {n} lit rekk moo fa des ci {t}.', '{Hf} : un seul lit libre sur {t}.'),
    'lits_hopital_plein': ('{H} fees na : amatul benn lit.', "{Hf} : complet, il n'y a plus aucun lit."),
    'lits_service': ('Ci {s}, {n} lit ñoo des ci {h}, ci {t}.', '{Hf}, {s} : {n} lits libres sur {t}.'),
    'lit_service': ('Ci {s}, {n} lit rekk moo des ci {h}, ci {t}.', '{Hf}, {s} : un seul lit libre sur {t}.'),
    'lits_service_plein': ('Ci {s}, amatul benn lit ci {h}.', "{Hf}, {s} : il n'y a plus aucun lit."),
    'sans_service': ('{H} amul {s}.', "{Hf} n'a pas de service « {s} »."),
    'lits_tous': ('Léegi, {n} lit ñoo des ci {t}, ci hôpital yi yépp.', '{n} lits libres sur {t}, dans tous les hôpitaux.'),
    'lit_tous': ('Léegi, {n} lit rekk moo des ci {t}, ci hôpital yi yépp.', 'Un seul lit libre sur {t}, dans tous les hôpitaux.'),
    'lits_tous_plein': ('Hôpital yi yépp fees nañu : amatul benn lit.', "Tous les hôpitaux sont complets : il n'y a plus aucun lit."),
    'lits_tous_service': ('Ci {s}, {n} lit ñoo des ci {t}, ci hôpital yi yépp.', '{S} : {n} lits libres sur {t}, dans tous les hôpitaux.'),
    'lit_tous_service': ('Ci {s}, {n} lit rekk moo des ci {t}, ci hôpital yi yépp.', '{S} : un seul lit libre sur {t}, dans tous les hôpitaux.'),
    'lits_tous_service_plein': ('Ci {s}, amatul benn lit ci hôpital yi yépp.', "{S} : il n'y a plus aucun lit, dans aucun hôpital."),
    'plus_plein': ('{H} moo gëna fees : {n} lit rekk ñoo fa des ci {t}.', '{Hf} est le plus plein : {n} lits libres sur {t}.'),
    'plus_plein_un': ('{H} moo gëna fees : {n} lit rekk moo fa des ci {t}.', '{Hf} est le plus plein : un seul lit libre sur {t}.'),
    'plus_plein_zero': ('{H} moo gëna fees : amatul benn lit.', "{Hf} est le plus plein : il n'y a plus aucun lit."),
    'plus_de_lits': ('{H} moo ëpp lit yu des : {reste}.', '{Hf} a le plus de lits libres : {n}.'),
    'plus_de_lits_eux': ('{H} ñoo ëpp lit yu des : {reste}.', '{Hf} ont le plus de lits libres : {n} chacun.'),
    'moins_de_lits': ('{H} moo gëna néew lit yu des : {reste}.', '{Hf} a le moins de lits libres : {n}.'),
    'moins_de_lits_eux': ('{H} ñoo gëna néew lit yu des : {reste}.', '{Hf} ont le moins de lits libres : {n} chacun.'),
    'en_service': ('Ci {s}, {phrase}', '{S} : {phrase}'),
    # Poches en réserve
    'stock': ('{H}, {poches} ñoo fa des.', '{Hf} : il reste {poches}.'),
    'stock_tous': ('Ci hôpital yi yépp, {poches} ñoo des.', 'Dans tous les hôpitaux, il reste {poches}.'),
    'stock_complet': ('Groupe yépp am nañu ci {ou}. Lii mooy poche yi fa des :', 'Tous les groupes sont là, {ouf}. Poches restantes :'),
    'stock_partiel': ('{g} {manke} ci {ou} : amul benn poche. Lii mooy poche yi fa des :', '{g} : aucune poche, {ouf}. Poches restantes :'),
    'stock_vide': ('Ci {ou}, amul benn poche deret.', "{Ouf}, il n'y a aucune poche de sang."),
    'manque': ('{g} {manke} ci {ou} : amul benn poche.', '{g} : il en manque, aucune poche {ouf}.'),
    'manque_pas': ('{g} {mankewul} ci {ou} : {poches} ñoo fa des.', '{g} : il n’en manque pas {ouf}, il reste {poches}.'),
    'rien_ne_manque': ('Benn groupe mankewul ci {ou}.', "Aucun groupe ne manque {ouf}."),
    'groupe_le_moins': ('{g} moo fa gëna néew : {reste}.', '{g} est le plus bas : {n} poches.'),
    'groupes_les_moins': ('{g} ñoo fa gëna néew : {reste}.', '{g} sont les plus bas : {n} poches chacun.'),
    'groupe_le_plus': ('{g} moo fa ëpp : {reste}.', '{g} est le plus haut : {n} poches.'),
    'groupes_les_plus': ('{g} ñoo fa ëpp : {reste}.', '{g} sont les plus hauts : {n} poches chacun.'),
    'ou': ('Ci {ou}, {phrase}', '{Ouf} : {phrase}'),
    'plus_de_poches': ('{H} moo ëpp poche {g} : {reste}.', '{Hf} a le plus de poches {g} : {n}.'),
    'plus_de_poches_eux': ('{H} ñoo ëpp poche {g} : {reste}.', '{Hf} ont le plus de poches {g} : {n} chacun.'),
    'moins_de_poches': ('{H} moo gëna néew poche {g} : {reste}.', '{Hf} a le moins de poches {g} : {n}.'),
    'moins_de_poches_eux': ('{H} ñoo gëna néew poche {g} : {reste}.', '{Hf} ont le moins de poches {g} : {n} chacun.'),
    'perime': ('Ci {ou}, {poches} ñooy périmer balaa 3 fan.', '{Ouf}, {poches} périment avant 3 jours.'),
    'perime_rien': ('Ci {ou}, amul benn poche buy périmer balaa 3 fan.', '{Ouf}, aucune poche ne périme avant 3 jours.'),
    # Demandes de sang
    'besoin': ('{H} moo soxla deret : ñu ngi wut {poches}.', '{Hf} a besoin de sang : on cherche {poches}.'),
    'besoin_plusieurs': ('{n} hôpital ñoo soxla deret.', '{n} hôpitaux ont besoin de sang.'),
    'besoin_ligne': ('{H}, ñu ngi wut {poches}.', '{Hf} : on cherche {poches}.'),
    'besoin_aussi': ('Waaye ñu ngi wut {poches} ci {ou}.', 'Mais on cherche {poches}, {ouf}.'),
    'urgent': ('Dafa jamp.', "C'est urgent."),
    'critique': ('Dafa jamp lool.', "C'est très urgent."),
    'besoin_personne': ('Léegi, kenn soxlawul deret.', "En ce moment, personne n'a besoin de sang."),
    'besoin_pas_ici': ('Léegi, {h} soxlawul deret.', "En ce moment, {hf} n'a pas besoin de sang."),
    'besoin_pas_groupe': ('Léegi, kenn wutul deret {g}.', 'En ce moment, personne ne cherche de sang {g}.'),
    # Quand il n'y a pas de chiffre à donner
    'incomprise': ('Baal ma, dégguma la bu baax. Waxaatal sa laaj.', "Pardon, je ne vous ai pas bien compris. Répétez votre question."),
    'hors_sujet': (
        'Baal ma, loolu bokkul ci sama mbir. Man, ci mbirum deret ak lit yi ci hôpital yi kesse laay wax.',
        "Pardon, cela ne fait pas partie de mon travail. Je parle seulement du sang et des lits dans les hôpitaux.",
    ),
    'inconnu': ('Baal ma, amuma xibaar ci loolu.', "Pardon, je n'ai pas cette information."),
    'conversation': ('Maa ngi fi ngir wax la ñaata lit ñoo des, ak ñaata poche deret ñoo am. Lan nga bëgg xam ?', "Je suis là pour vous dire combien de lits restent et combien de poches de sang il y a. Que voulez-vous savoir ?"),
    'reproche': ('Baal ma. Waxaatal sa laaj, ma tontu la.', 'Pardon. Répétez votre question, je vous réponds.'),
    'pas_acces': ('Baal ma, gisuma loolu ci sa compte.', "Pardon, votre compte ne donne pas accès à cette information."),
}

# Noms dits en wolof et en français, sans le nom officiel complet.
NAMES = (
    (re.compile(r'transfusion|cnts', re.I), 'CNTS bi', 'le CNTS'),
    (re.compile(r'\bfann\b', re.I), 'hôpital Fann', "l'hôpital Fann"),
    (re.compile(r'\bpikine\b', re.I), 'hôpital Pikine', "l'hôpital de Pikine"),
    (re.compile(r'dalal', re.I), 'hôpital Dalal Jamm', "l'hôpital Dalal Jamm"),
    (re.compile(r'idrissa', re.I), 'hôpital Idrissa Pouye', "l'hôpital Idrissa Pouye"),
    (re.compile(r'principal', re.I), 'hôpital Principal', "l'hôpital Principal"),
)
SERVICES = {'Réanimation / soins intensifs': 'réanimation'}
GROUPS = ('O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-')
ALL = 'tous'
# Mots annoncés à la transcription : sans eux, « hôpital Fann » devenait « Oktital fan » et « lit », « ligg ».
HEARD_WORDS = (
    'deret', 'hôpital Fann', 'hôpital Principal', 'Dalal Jamm', 'Idrissa Pouye', 'Pikine', 'CNTS',
    'O négatif', 'O positif', 'A positif', 'A négatif', 'B positif', 'B négatif', 'AB positif', 'AB négatif',
    'groupe', 'poche', 'lit', 'réanimation', 'manke na', 'mankewul', 'soxla', 'ñaata', 'ñoo des', 'amul',
)
SUBJECTS = (
    'lits', 'hopital_plein', 'classement_lits', 'stock', 'manque', 'classement_stock', 'perime', 'besoin', 'situation',
    'incomprise', 'hors_sujet', 'inconnu', 'conversation', 'reproche',
)
WITHOUT_FIGURES = SUBJECTS[-5:]

# Questions proposées, avec leur demande : touchées, elles n'ont pas besoin de l'IA.
QUESTIONS = {
    'Lan mooy xew léegi ?': {'sujet': 'situation'},
    'Ñaata lit ñoo des ?': {'sujet': 'lits'},
    'Ñaata lit ñoo des ci réanimation ?': {'sujet': 'lits', 'services': ['Réanimation / soins intensifs']},
    'Ban hôpital moo gëna fees ?': {'sujet': 'hopital_plein'},
    'Ban hôpital moo ëpp lit yu des ?': {'sujet': 'classement_lits', 'ordre': 'plus'},
    'Ndax am na ku soxla deret ?': {'sujet': 'besoin'},
    'Ban groupe moo manke ?': {'sujet': 'manque'},
    'Ñaata poche ñoo des ?': {'sujet': 'stock'},
}
BED_QUESTIONS = ('Ban hôpital moo gëna fees ?', 'Ban hôpital moo ëpp lit yu des ?', 'Ñaata lit ñoo des ci réanimation ?')
BLOOD_QUESTIONS = ('Ndax am na ku soxla deret ?', 'Ban groupe moo manke ?', 'Ñaata poche ñoo des ?')


def _plain(text):
    text = ''.join(c for c in unicodedata.normalize('NFD', text.lower()) if not unicodedata.combining(c))
    return ' '.join(re.sub(r'[^\w]+', ' ', text).split())


def _capital(text):
    return text[:1].upper() + text[1:]


def _names(facility):
    """(wolof, français) d'un établissement, comme on le dit."""
    for pattern, wolof, french in NAMES:
        if pattern.search(facility):
            return wolof, french
    return facility, facility


def _joined(items, word):
    items = list(items)
    return items[0] if len(items) == 1 else f'{", ".join(items[:-1])} {word} {items[-1]}'


class _Said:
    """Une réponse en construction, dans les deux langues à la fois."""

    def __init__(self):
        self.lines = []

    @staticmethod
    def phrase(key, wo=None, fr=None, **both):
        wolof, french = PHRASES[key]
        return wolof.format(**both, **(wo or {})), french.format(**both, **(fr or {}))

    def add(self, *args, **kwargs):
        self.lines.append(('text', *self.phrase(*args, **kwargs)))

    def item(self, wolof, french):
        self.lines.append(('item', wolof, french))

    def text(self, index):
        parts = []
        for kind, *texts in self.lines:
            if kind == 'item':
                parts.append(f'\n- {texts[index]}')
            else:
                parts.append(f' {texts[index]}' if parts and not parts[-1].startswith('\n') else ('\n' if parts else '') + texts[index])
        return ''.join(parts)


def _facility_words(names):
    """Champs {h} {H} (wolof) et {hf} {Hf} (français) d'un ou de plusieurs établissements."""
    wolof = _joined([_names(n)[0] for n in names], 'ak')
    french = _joined([_names(n)[1] for n in names], 'et')
    return {'wo': {'h': wolof, 'H': _capital(wolof)}, 'fr': {'hf': french, 'Hf': _capital(french)}}


def _place(entry):
    """Champs {ou} (wolof) et {ouf} (français) d'un établissement, ou de l'ensemble (None)."""
    if entry is None:
        return {'wo': {'ou': 'hôpital yi yépp'}, 'fr': {'ouf': 'dans tous les hôpitaux', 'Ouf': 'Dans tous les hôpitaux'}}
    wolof, french = _names(entry['nom'])
    place = f'au {french[3:]}' if french.startswith('le ') else f'à {french}'
    return {'wo': {'ou': wolof}, 'fr': {'ouf': place, 'Ouf': _capital(place)}}


def _bags(units, bold=True):
    """« 37 poche A+ ak 13 poche O- » : ({'poches': wolof}, {'poches': français})."""
    mark = '**' if bold else ''
    wolof = [f'{mark}{n}{mark} poche {g}' for g, n in units.items()]
    french = [f"{mark}{n}{mark} poche{'s' if n > 1 else ''} {g}" for g, n in units.items()]
    return {'poches': _joined(wolof, 'ak')}, {'poches': _joined(french, 'et')}


def _left(count, noun, verb, fewest, each=''):
    """Fin d'un classement, en phrase entière : « 3 poche rekk ñoo fa nekk » (``each`` : « groupe bu nekk, … »)."""
    if count <= 0:
        return f'{"amatul" if verb == "des" else "amul"} benn {noun}'
    start = f'{each} bu nekk, ' if each else ''
    return f"{start}**{count}** {noun}{' rekk' if fewest else ''} {'moo' if count == 1 else 'ñoo'} fa {verb}"


def _with(place, bags):
    return {'wo': {**place['wo'], **bags[0]}, 'fr': {**place['fr'], **bags[1]}}


class _Composer:
    def __init__(self, demand, snapshot):
        self.snapshot = snapshot
        self.entries = snapshot['etablissements']
        self.said = _Said()
        self.display = None
        self.sees_beds = 'lits' in snapshot['totaux']
        self.sees_blood = 'demandes_de_sang_ouvertes' in snapshot['totaux']
        asked = [a for a in _strings(demand.get('etablissements'))]
        self.everywhere = any(_plain(a) == ALL for a in asked)
        self.cited, self.unknown = [], False
        for name in asked:
            entry = self._entry(name)
            if entry is None and _plain(name) != ALL:
                self.unknown = True
            elif entry is not None and entry not in self.cited:
                self.cited.append(entry)
        self.services = [s for s in (self._service(a) for a in _strings(demand.get('services'))) if s]
        self.unknown = self.unknown or len(self.services) < len(_strings(demand.get('services')))
        groups = {g.replace('−', '-').replace(' ', '').upper() for g in _strings(demand.get('groupes'))}
        self.groups = [g for g in GROUPS if g in groups]
        self.fewest = demand.get('ordre') == 'moins'
        self.by_group = demand.get('compare') == 'groupes'
        self.product = self._product(demand.get('produit'))

    def _entry(self, name):
        wanted = _plain(name)
        for entry in self.entries:
            if wanted and (wanted == _plain(entry['nom']) or _names(entry['nom'])[0] == _names(name)[0]):
                return entry
        return None

    def _service(self, name):
        wanted = _plain(name)
        for service in self.snapshot['totaux'].get('lits_par_service', {}):
            if wanted and (wanted in _plain(service) or _plain(service).startswith(wanted[:6])):
                return service
        return None

    def _product(self, name):
        """Produit demandé, sinon les globules rouges ; None s'il n'est suivi nulle part."""
        products = list(self.snapshot['totaux'].get('stock_de_sang_par_produit', {}))
        if isinstance(name, str) and name.strip():
            return next((p for p in products if _plain(name)[:6] in _plain(p)), None)
        return next((p for p in products if 'rouges' in p), products[0] if products else None)

    def _scope(self):
        """Établissements visés ; [None] : l'ensemble. Sans précision, un gestionnaire parle du sien."""
        if self.cited or self.everywhere:
            return self.cited or [None]
        return [next((e for e in self.entries if e.get('etablissement_de_l_utilisateur')), None)]

    # --- Lits ---

    def _beds(self, entry, service):
        totals = self.snapshot['totaux']
        if entry is None:
            return totals['lits_par_service'].get(service) if service else totals['lits']
        if service:
            return next((s for s in entry['services'] if s['service'] == service), None)
        return entry['total_lits']

    def lits(self):
        scope = self._scope()
        for entry in scope:
            for service in self.services or [None]:
                beds = self._beds(entry, service)
                words = _facility_words([entry['nom']]) if entry else {'wo': {}, 'fr': {}}
                label = _service_name(service)
                both = {'s': label, 'S': _capital(label)}
                if not beds or not beds['lits_total']:
                    if entry is None or service is None:
                        return self.nothing('inconnu')
                    self.said.add('sans_service', **words, **both)
                    continue
                free = beds['lits_libres']
                key = 'lits_' + ('tous' if entry is None else 'service' if service else 'hopital')
                if entry is None and service:
                    key += '_service'
                if free <= 0:
                    key += '_plein'
                elif free == 1:
                    key = key.replace('lits_', 'lit_', 1)
                self.said.add(key, **words, **both, n=f'**{free}**', t=beds['lits_total'])
        if scope == [None] and not self.services:
            self.display = 'lits'

    def hopital_plein(self):
        if self.services:
            self.fewest = True
            return self.classement_lits()
        entries = [e for e in self.cited or self.entries if e['total_lits']['lits_total']]
        if not entries:
            return self.nothing('inconnu')
        fullest = max(entries, key=lambda e: e['total_lits']['lits_occupes'] / e['total_lits']['lits_total'])
        beds = fullest['total_lits']
        free = beds['lits_libres']
        key = 'plus_plein_zero' if free <= 0 else 'plus_plein_un' if free == 1 else 'plus_plein'
        self.said.add(key, **_facility_words([fullest['nom']]), n=f'**{free}**', t=beds['lits_total'])

    def classement_lits(self):
        for service in self.services or [None]:
            free = {}
            for entry in self.cited if len(self.cited) > 1 else self.entries:
                beds = self._beds(entry, service)
                if beds and beds['lits_total']:
                    free[entry['nom']] = beds['lits_libres']
            if not free:
                return self.nothing('inconnu')
            names, value = _extreme(free, self.fewest)
            if value <= 0 and not self.fewest:
                label = _service_name(service)
                self.said.add('lits_tous_service_plein' if service else 'lits_tous_plein', s=label, S=_capital(label))
                continue
            key = ('moins' if self.fewest else 'plus') + '_de_lits' + ('_eux' if len(names) > 1 else '')
            words = _facility_words(names)
            words['wo']['reste'] = _left(value, 'lit', 'des', self.fewest, each='hôpital' if len(names) > 1 else '')
            words['fr']['n'] = f'**{value}**' if value > 0 else 'aucun'
            wolof, french = self.said.phrase(key, **words)
            if service:
                label = _service_name(service)
                # Le nom de l'hôpital n'ouvre plus la phrase : il perd sa majuscule.
                wolof, french = self.said.phrase(
                    'en_service', wo={'phrase': _small(wolof)}, fr={'phrase': _small(french)}, s=label, S=_capital(label)
                )
            self.said.lines.append(('text', wolof, french))

    # --- Poches en réserve ---

    def _units(self, entry, field='poches_disponibles'):
        """Poches de chaque groupe suivi, pour un établissement ou pour l'ensemble."""
        units = {}
        for e in self.entries if entry is None else [entry]:
            for line in e.get('stock_de_sang', []):
                if line['produit'] == self.product:
                    for group, count in line[field].items():
                        units[group] = units.get(group, 0) + count
        return {g: units[g] for g in GROUPS if g in units}

    def stock(self):
        for entry in self._scope():
            units, place = self._units(entry), _place(entry)
            if self.groups:
                self._groups_there(entry, units, place, lacking=False)
                continue
            there = {g: n for g, n in units.items() if n > 0}
            if not units:
                return self.nothing('inconnu')
            if not there:
                self.said.add('stock_vide', **place)
                continue
            absent = [g for g in units if g not in there]
            self._lacking('stock_partiel' if absent else 'stock_complet', absent, place)
            for group, count in sorted(there.items(), key=lambda item: -item[1]):
                self.said.item(*[f'{group} : **{count}**'] * 2)

    def _lacking(self, key, groups, place):
        plural = len(groups) > 1
        self.said.add(
            key,
            wo={**place['wo'], 'g': _joined(groups, 'ak') if groups else '', 'manke': 'manke nañu' if plural else 'manke na'},
            fr={**place['fr'], 'g': _joined(groups, 'et') if groups else ''},
        )

    def _groups_there(self, entry, units, place, lacking):
        there = {g: units[g] for g in self.groups if units.get(g, 0) > 0}
        absent = [g for g in self.groups if g not in there]
        if absent:
            self._lacking('manque', absent, place)
        if there and (lacking or absent):
            words = _with(place, _bags(there))
            words['wo'] |= {'g': _joined(there, 'ak'), 'mankewul': 'mankewuñu' if len(there) > 1 else 'mankewul'}
            words['fr'] |= {'g': _joined(there, 'et')}
            self.said.add('manque_pas', **words)
        elif there and entry is None:
            bags = _bags(there)
            self.said.add('stock_tous', wo=bags[0], fr=bags[1])
        elif there:
            self.said.add('stock', **_with(_facility_words([entry['nom']]), _bags(there)))

    def manque(self):
        """« Est-ce que ça manque ? » : la réserve, puis les demandes en cours, que l'on confond facilement."""
        for entry in self._scope():
            units, place = self._units(entry), _place(entry)
            if not units:
                return self.nothing('inconnu')
            if self.groups:
                self._groups_there(entry, units, place, lacking=True)
            else:
                absent = [g for g, n in units.items() if n <= 0]
                if absent:
                    self._lacking('manque', absent, place)
                else:
                    self.said.add('rien_ne_manque', **place)
                    self._group_extreme(units, True, place)
            wanted, urgency = _wanted([entry] if entry else self.entries, self.groups)
            if wanted:
                self.said.add('besoin_aussi', **_with(place, _bags(wanted)))
                self._urgency(urgency)

    def _group_extreme(self, units, fewest, place):
        groups, value = _extreme(units, fewest)
        if value <= 0:
            return self._lacking('manque', groups, place)
        key = ('groupes_les_' if len(groups) > 1 else 'groupe_le_') + ('moins' if fewest else 'plus')
        left = _left(value, 'poche', 'nekk', fewest, each='groupe' if len(groups) > 1 else '')
        self.said.add(key, wo={'g': _joined(groups, 'ak'), 'reste': left}, fr={'g': _joined(groups, 'et'), 'n': f'**{value}**'})

    def classement_stock(self):
        if self.by_group or (self.cited and not self.groups):
            for entry in self._scope():
                units = self._units(entry)
                if not units:
                    return self.nothing('inconnu')
                place = _place(entry)
                self._group_extreme(units, self.fewest, place)
                if _extreme(units, self.fewest)[1] <= 0:
                    continue  # « AB- manke na ci… » dit déjà où
                _, wolof, french = self.said.lines.pop()
                self.said.add('ou', wo={**place['wo'], 'phrase': wolof}, fr={**place['fr'], 'phrase': french})
            return None
        for group in self.groups or ['']:
            units = {}
            for entry in self.cited if len(self.cited) > 1 else self.entries:
                stock = self._units(entry)
                if stock:
                    units[entry['nom']] = stock.get(group, 0) if group else sum(stock.values())
            if not units:
                return self.nothing('inconnu')
            names, value = _extreme(units, self.fewest)
            key = ('moins' if self.fewest else 'plus') + '_de_poches' + ('_eux' if len(names) > 1 else '')
            if value <= 0 and not self.fewest:
                self._lacking('manque', [group], _place(None)) if group else self.said.add('stock_vide', **_place(None))
                continue
            words = _facility_words(names)
            left = _left(value, 'poche', 'nekk', self.fewest, each='hôpital' if len(names) > 1 else '')
            words['wo'] |= {'g': group or 'deret', 'reste': left}
            words['fr'] |= {'g': group or 'de sang', 'n': f'**{value}**' if value else 'aucune'}
            self.said.add(key, **words)
        return None

    def perime(self):
        for entry in self._scope():
            units = {g: n for g, n in self._units(entry, 'dont_perimant_sous_72h').items() if n > 0}
            if self.groups:
                units = {g: n for g, n in units.items() if g in self.groups}
            place = _place(entry)
            if units:
                self.said.add('perime', **_with(place, _bags(units)))
            else:
                self.said.add('perime_rien', **place)

    # --- Demandes de sang ---

    def _urgency(self, level):
        if level:
            self.said.add(URGENCIES[level])

    def besoin(self):
        entries = self.cited or self.entries
        needs = [(e, *_wanted([e], self.groups)) for e in entries]
        needs = sorted((need for need in needs if need[1]), key=lambda need: -need[2])
        if not needs:
            if self.groups:
                groups = _joined(self.groups, 'walla')
                self.said.add('besoin_pas_groupe', wo={'g': groups}, fr={'g': _joined(self.groups, 'ou')})
            elif self.cited:
                for entry in self.cited:
                    self.said.add('besoin_pas_ici', **_facility_words([entry['nom']]))
            else:
                self.said.add('besoin_personne')
            return
        several = len(needs) > 1
        if several:
            self.said.add('besoin_plusieurs', n=f'**{len(needs)}**')
        for entry, wanted, urgency in needs:
            words = _with(_facility_words([entry['nom']]), _bags(wanted))
            if several:
                texts = self.said.phrase('besoin_ligne', **words)
                if urgency:
                    texts = [' '.join(pair) for pair in zip(texts, PHRASES[URGENCIES[urgency]])]
                self.said.item(*texts)
            else:
                self.said.add('besoin', **words)
                self._urgency(urgency)

    def situation(self):
        if self.cited:
            # « Naka hôpital Fann ? » : ses lits, puis ce qui lui manque.
            if self.sees_beds:
                self.lits()
            if self.sees_blood:
                self.besoin()
            return
        self.everywhere = True
        if self.sees_beds:
            self.lits()
            self.hopital_plein()
        if self.sees_blood:
            self.besoin()
        self.display = 'situation'

    # --- Sans chiffre ---

    def nothing(self, key):
        self.said.lines = []
        self.display = None
        self.said.add(key)

    def questions(self, subject):
        beds = BED_QUESTIONS if self.sees_beds else ()
        blood = BLOOD_QUESTIONS if self.sees_blood else ()
        first = blood if subject in BLOOD_SUBJECTS and blood else beds or blood
        other = beds if first is blood else blood
        asked = {'besoin': 0, 'manque': 1, 'stock': 2, 'hopital_plein': 0, 'classement_lits': 1}.get(subject)
        kept = [q for i, q in enumerate(first) if i != asked]
        # Une question de la même famille, une de l'autre : la conversation avance.
        return (kept[:1] + list(other[:1]) + kept[1:])[:2]


URGENCIES = {1: 'urgent', 2: 'critique'}
BED_SUBJECTS = ('lits', 'hopital_plein', 'classement_lits')
BLOOD_SUBJECTS = ('stock', 'manque', 'classement_stock', 'perime', 'besoin')


def _strings(value):
    return [v for v in value if isinstance(v, str) and v.strip()] if isinstance(value, list) else []


def _service_name(service):
    return SERVICES.get(service, service.lower()) if service else ''


def _small(text):
    """« Hôpital… » redevient « hôpital… » au milieu d'une phrase (pas CNTS)."""
    return text[:1].lower() + text[1:] if text[:2] != text[:2].upper() or text[1:2] == "'" else text


def _extreme(values, fewest):
    """(noms à égalité, valeur) du plus grand ou du plus petit."""
    value = min(values.values()) if fewest else max(values.values())
    return [name for name, v in values.items() if v == value], value


def _wanted(entries, groups):
    """({groupe: poches recherchées}, urgence) : 0 normale, 1 urgente, 2 critique."""
    wanted, urgency = {}, 0
    for entry in entries:
        for request in entry.get('demandes_de_sang_ouvertes', []):
            if request['poches_manquantes'] > 0 and (not groups or request['groupe'] in groups):
                wanted[request['groupe']] = wanted.get(request['groupe'], 0) + request['poches_manquantes']
                level = 2 if request['urgence'].startswith('Critique') else 1 if request['urgence'].startswith('Urgent') else 0
                urgency = max(urgency, level)
    return wanted, urgency


# Mots wolofs qui ne se confondent avec aucun mot français (texte sans accents : « ñoo » → « noo »).
# « fan », « ban », « kan » n'y sont pas : « Fan » est souvent Fann, mal transcrit.
WOLOF_WORDS = re.compile(
    r'\b(?:deret|leegi|legui|naata|ndax|naka|nakk?|soxla\w*|am ?na|amul|amatul|noo|moo|mooy|(?:mu|nu|maa) ngi|dafa|dama|danga|danu|'
    r'nekk\w*|laaj\w*|wax(?:ma|al|aat\w*|ul)?|gena?|fees\w*|kesse|rekk|yepp|yenn|yenee?n|wala|walla|manke\w*|maanke\w*|xam\w*|xew|'
    r'begg\w*|men naa|jamp\w*|yi|loolu|lii|yow|nga|lopitaan|opitaal)\b'
)


def named_product(question):
    """Produit sanguin que la question nomme. (Laissé au modèle, « sang total » apparaissait sans avoir été dit.)"""
    found = re.search(r'\b(plaquette|plasma|sang total|globules)', _plain(question))
    return found[1] if found else None


def is_wolof(question):
    """Question sûrement en wolof ; « … ci français » demande du français : au modèle d'en juger."""
    text = _plain(question)
    return bool(WOLOF_WORDS.search(text)) and not re.search(r'\bfrancais\b', text)


def ready_demand(question):
    """Demande d'une question proposée (bouton touché, ou dite mot pour mot) ; None sinon."""
    asked = _plain(question)
    return next((demand for text, demand in QUESTIONS.items() if _plain(text) == asked), None)


# --- Question claire, comprise sans l'IA : réponse immédiate, même quand Gemini est lent ou épuisé ---

_HOSPITAL = r'(?:(?:h?opital|h?opitaal|lopitaan) (?:bu |de |bi )?)'
FACILITY_WORDS = (
    # « fan » seul veut dire « où » : c'est Fann seulement après « hôpital » ou « ci ».
    (re.compile(rf'\b(?:{_HOSPITAL}(?:fann?|faan)|(?<=ci )(?:fann?|faan)|fann|faan)\b'), 'Fann'),
    (re.compile(rf'\b{_HOSPITAL}?principal\b'), 'Principal'),
    (re.compile(rf'\b{_HOSPITAL}?pikine\b'), 'Pikine'),
    (re.compile(rf'\b{_HOSPITAL}?dalal jamm?\b'), 'Dalal Jamm'),
    (re.compile(rf'\b{_HOSPITAL}?idrissa pouye\b'), 'Idrissa Pouye'),
    (re.compile(r'\bcnts(?: bi)?\b'), 'CNTS'),
)
SERVICE_WORDS = (
    (re.compile(r'\brea(?:nimation)?\b'), 'Réanimation'), (re.compile(r'\burgences?\b'), 'Urgences'),
    (re.compile(r'\bmedecine\b'), 'Médecine'), (re.compile(r'\bchirurgie\b'), 'Chirurgie'),
    (re.compile(r'\bmaternite\b'), 'Maternité'), (re.compile(r'\bpediatrie\b'), 'Pédiatrie'),
)
GROUP_WORDS = re.compile(r'(?<!\w)(ab|a|b|o) ?(\+|-|−|positifs?|positive|negatifs?|negative)(?!\w)')
CUES = {
    'lit': r'lits?|lal|palaas',
    'sang': r'deret|poches?|groupes?',
    'manque': r'manke|mankena|mankewul|maankena|maankewul',
    'besoin': r'soxla|wut',
    'plein': r'fees',
    'combien': r'naata',
    'plus': r'epp|bare',
    'moins': r'neew|neewe',
    'compare': r'gen|gena',
    'partout': r'yepp',
}
CUE_WORDS = {name: re.compile(rf'(?:{pattern})') for name, pattern in CUES.items()}
# Mots sans effet sur le sens. Tout autre mot (« démb », « nak », « waaye »…) laisse la question à l'IA.
SMALL_WORDS = frozenset(
    'noo moo mooy am amna na ci bi yi yu bu fa fi ndax ban kan ku a des nekk nu ngi leegi hopital opital walla wala wul ak ana lan ne'.split()
)


def clear_demand(question, follows=False):
    """Demande d'une question en wolof dont tous les mots sont connus ; None au moindre doute.

    ``follows`` : la question suit un échange. Sans établissement nommé, elle peut
    parler de celui d'avant : l'IA, qui lit la conversation, en décide.
    """
    text = ''.join(c for c in unicodedata.normalize('NFD', question.lower()) if not unicodedata.combining(c))
    groups = [f"{m[1].upper()}{'+' if m[2][0] in '+p' else '-'}" for m in GROUP_WORDS.finditer(text)]
    text = _plain(GROUP_WORDS.sub(' ', text))
    if not is_wolof(text):
        return None
    found = {}
    for kind, words in (('etablissements', FACILITY_WORDS), ('services', SERVICE_WORDS)):
        found[kind] = []
        for pattern, name in words:
            text, count = pattern.subn(' ', text)
            if count:
                found[kind].append(name)
    cues = set()
    for word in text.split():
        cue = next((name for name, pattern in CUE_WORDS.items() if pattern.fullmatch(word)), None)
        if cue:
            cues.add(cue)
        elif word not in SMALL_WORDS:
            return None
    subject = _clear_subject(cues, bool(found['services']), bool(groups), 'groupe' in text)
    if subject is None:
        return None
    if 'partout' in cues:
        # « hôpital yi yépp », et non « groupe yépp » ou « Fann yépp ».
        if found['etablissements'] or not re.search(r'\bhopital yi yepp\b', text):
            return None
        found['etablissements'] = [ALL]
    # « Ban hôpital… », « kan moo… » : tous les hôpitaux, quel que soit l'échange d'avant.
    everyone = subject['sujet'] != 'lits' and re.search(r'\b(?:ban hopital|kan|ku)\b', text)
    if follows and not found['etablissements'] and not everyone:
        return None
    if follows and subject['sujet'] == 'manque' and not groups:
        return None
    return {**subject, **found, 'groupes': groups}


def _clear_subject(cues, service, group, names_group):
    """Sujet (et ordre) que ces indices désignent sans ambiguïté."""
    cues = cues - {'partout'}
    bed, blood = 'lit' in cues or service, 'sang' in cues or group
    if bed and blood:
        return None
    asked = cues - {'lit', 'sang', 'combien'}
    if not asked:
        # « Ñaata lit… », « Am na lit… », « Ñaata poche… », « Am na O négatif… »
        return {'sujet': 'lits'} if 'lit' in cues else {'sujet': 'stock'} if blood else None
    if asked == {'manque'} and not bed:
        return {'sujet': 'manque'}
    if asked == {'besoin'} and blood:
        return {'sujet': 'besoin'}
    if asked == {'plein', 'compare'} and not (bed or blood):
        return {'sujet': 'hopital_plein'}
    if asked in ({'plus'}, {'plus', 'compare'}, {'moins', 'compare'}):
        order = 'moins' if 'moins' in asked else 'plus'
        if 'lit' in cues:
            return {'sujet': 'classement_lits', 'ordre': order}
        if blood:
            by_group = names_group and not group
            return {'sujet': 'classement_stock', 'ordre': order, 'compare': 'groupes' if by_group else 'hopitaux'}
    return None


def compose(demand, snapshot):
    """Réponse en wolof à une demande, au format de providers.ask ; None si la demande n'est pas valable."""
    subject = demand.get('sujet')
    if subject not in SUBJECTS:
        return None
    composer = _Composer(demand, snapshot)
    if subject in WITHOUT_FIGURES:
        composer.nothing(subject)
    elif (subject in BED_SUBJECTS and not composer.sees_beds) or (subject in BLOOD_SUBJECTS and not composer.sees_blood):
        composer.nothing('pas_acces')
    elif composer.unknown or (composer.product is None and subject in BLOOD_SUBJECTS and subject != 'besoin'):
        # Établissement, service ou produit absent des données : jamais le chiffre d'un autre.
        composer.nothing('inconnu')
    else:
        getattr(composer, subject)()
    return {
        'langue': 'wo',
        'reponse': composer.said.text(0),
        'francais': composer.said.text(1),
        'affichage': composer.display,
        'suggestions': composer.questions(subject),
    }
