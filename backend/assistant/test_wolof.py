"""Réponses en wolof de Jappo IA : la demande comprise par le modèle, la réponse calculée par le serveur."""

import json

from django.test import SimpleTestCase

from .providers import parse_supervision_answer
from .wolof import PHRASES, QUESTIONS, clear_demand, compose, is_wolof, ready_demand

FANN, PRINCIPAL, CNTS = (
    'Centre Hospitalier Universitaire de Fann', 'Hôpital Principal de Dakar', 'Centre National de Transfusion Sanguine (CNTS)',
)
REA, MEDECINE = 'Réanimation / soins intensifs', 'Médecine'
CGR = 'Globules rouges (CGR)'


def beds(total, free):
    return {'lits_total': total, 'lits_occupes': total - free, 'lits_reserves': 0, 'lits_libres': free}


def facility(name, services=None, stock=None, requests=(), expiring=None):
    services = services or {}
    entry = {'nom': name, 'services': [{'service': s, **beds(*b)} for s, b in services.items()]}
    entry['total_lits'] = beds(sum(b[0] for b in services.values()), sum(b[1] for b in services.values()))
    entry['demandes_de_sang_ouvertes'] = [
        {'groupe': g, 'urgence': u, 'poches_demandees': n, 'poches_manquantes': n} for g, u, n in requests
    ]
    entry['stock_de_sang'] = [{'produit': CGR, 'poches_disponibles': stock, 'dont_perimant_sous_72h': expiring or {}}] if stock else []
    return entry


def network():
    """Le réseau de la conversation qui a montré le problème : Fann a du A+, et en cherche pourtant."""
    return {
        'totaux': {
            'lits': beds(100, 20),
            'lits_par_service': {REA: beds(20, 1), MEDECINE: beds(80, 19)},
            'demandes_de_sang_ouvertes': 2,
            'stock_de_sang_par_produit': {CGR: {}},
        },
        'etablissements': [
            facility(FANN, {REA: (10, 0), MEDECINE: (40, 4)}, {'A+': 37, 'A-': 3, 'O-': 13, 'AB-': 0}, [('A+', 'Urgente', 3)], {'A+': 3, 'O-': 0}),
            facility(PRINCIPAL, {REA: (10, 1), MEDECINE: (40, 15)}, {'A+': 5, 'A-': 9, 'O-': 2, 'AB-': 1}, [('O-', 'Critique (pronostic vital engagé)', 4)]),
            facility(CNTS, None, {'A+': 50, 'A-': 9, 'O-': 10, 'AB-': 2}),
        ],
    }


class ComposeTests(SimpleTestCase):
    def said(self, sujet, *facilities, snapshot=None, **demand):
        return compose({'sujet': sujet, 'etablissements': list(facilities), **demand}, snapshot or network())['reponse']

    def test_ce_qui_manque_dit_la_reserve_et_la_demande_en_cours(self):
        # L'IA répondait « kenn soxlawul deret » alors que Fann cherchait 3 poches A+.
        self.assertEqual(
            self.said('manque', FANN, groupes=['O-', 'A+']),
            'O- ak A+ mankewuñu ci hôpital Fann : **13** poche O- ak **37** poche A+ ñoo fa des. '
            'Waaye ñu ngi wut **3** poche A+ ci hôpital Fann. Dafa jamp.',
        )
        self.assertEqual(self.said('manque', FANN, groupes=['O-']), 'O- mankewul ci hôpital Fann : **13** poche O- ñoo fa des.')
        self.assertTrue(self.said('manque', FANN).startswith('AB- manke na ci hôpital Fann : amul benn poche.'))
        self.assertTrue(self.said('manque', CNTS).startswith('Benn groupe mankewul ci CNTS bi. AB- moo fa gëna néew : **2** poche rekk ñoo fa nekk.'))

    def test_tous_les_groupes_sont_cites(self):
        self.assertEqual(
            self.said('stock', FANN),
            'AB- manke na ci hôpital Fann : amul benn poche. Lii mooy poche yi fa des :\n- A+ : **37**\n- O- : **13**\n- A- : **3**',
        )
        self.assertTrue(self.said('stock', CNTS).startswith('Groupe yépp am nañu ci CNTS bi.'))
        self.assertEqual(self.said('stock', groupes=['A−']), 'Ci hôpital yi yépp, **21** poche A- ñoo des.')

    def test_lits(self):
        self.assertEqual(self.said('lits', FANN), 'Hôpital Fann, **4** lit ñoo fa des ci 50.')
        self.assertEqual(self.said('lits', FANN, services=[REA]), 'Ci réanimation, amatul benn lit ci hôpital Fann.')
        self.assertEqual(self.said('lits', PRINCIPAL, services=['réanimation']), 'Ci réanimation, **1** lit rekk moo des ci hôpital Principal, ci 10.')
        self.assertEqual(self.said('lits'), 'Léegi, **20** lit ñoo des ci 100, ci hôpital yi yépp.')
        self.assertEqual(self.said('hopital_plein'), 'Hôpital Fann moo gëna fees : **4** lit rekk ñoo fa des ci 50.')
        self.assertEqual(
            self.said('classement_lits', services=[REA], ordre='plus'), 'Ci réanimation, hôpital Principal moo ëpp lit yu des : **1** lit moo fa des.'
        )

    def test_classements_du_sang(self):
        self.assertEqual(self.said('classement_stock', groupes=['O-'], ordre='plus'), 'Hôpital Fann moo ëpp poche O- : **13** poche ñoo fa nekk.')
        self.assertEqual(self.said('classement_stock', groupes=['AB-'], ordre='moins'), 'Hôpital Fann moo gëna néew poche AB- : amul benn poche.')
        self.assertEqual(self.said('classement_stock', CNTS, ordre='moins'), 'Ci CNTS bi, AB- moo fa gëna néew : **2** poche rekk ñoo fa nekk.')
        self.assertEqual(self.said('classement_stock', FANN, ordre='plus'), 'Ci hôpital Fann, A+ moo fa ëpp : **37** poche ñoo fa nekk.')
        self.assertEqual(
            self.said('classement_stock', groupes=['A-'], ordre='plus'),
            'Hôpital Principal ak CNTS bi ñoo ëpp poche A- : hôpital bu nekk, **9** poche ñoo fa nekk.',
        )
        self.assertEqual(self.said('perime', FANN), 'Ci hôpital Fann, **3** poche A+ ñooy périmer balaa 3 fan.')

    def test_qui_a_besoin_de_sang_le_plus_urgent_d_abord(self):
        self.assertEqual(
            self.said('besoin'),
            '**2** hôpital ñoo soxla deret.\n- Hôpital Principal, ñu ngi wut **4** poche O-. Dafa jamp lool.'
            '\n- Hôpital Fann, ñu ngi wut **3** poche A+. Dafa jamp.',
        )
        self.assertEqual(self.said('besoin', CNTS), 'Léegi, CNTS bi soxlawul deret.')
        self.assertEqual(self.said('besoin', groupes=['B-']), 'Léegi, kenn wutul deret B-.')

    def test_un_gestionnaire_parle_de_son_etablissement(self):
        snapshot = network()
        snapshot['etablissements'][0]['etablissement_de_l_utilisateur'] = True
        self.assertIn('Hôpital Fann, **4** lit', self.said('lits', snapshot=snapshot))
        self.assertIn('hôpital yi yépp', self.said('lits', 'tous', snapshot=snapshot))

    def test_jamais_un_chiffre_hors_acces_ou_pour_un_autre(self):
        snapshot = network()
        del snapshot['totaux']['demandes_de_sang_ouvertes']
        for subject in ('stock', 'manque', 'besoin', 'perime', 'classement_stock'):
            self.assertEqual(self.said(subject, snapshot=snapshot), PHRASES['pas_acces'][0])
        self.assertEqual(self.said('lits', 'Hôpital de Thiès'), PHRASES['inconnu'][0])
        self.assertEqual(self.said('lits', services=['Cardiologie']), PHRASES['inconnu'][0])
        self.assertEqual(self.said('stock', produit='Plaquettes'), PHRASES['inconnu'][0])

    def test_aucun_etablissement_ni_donnee(self):
        empty = {'totaux': {'lits': beds(0, 0), 'lits_par_service': {}, 'demandes_de_sang_ouvertes': 0}, 'etablissements': []}
        for demand in [{'sujet': 'classement_lits'}, {'sujet': 'classement_stock'}, *QUESTIONS.values()]:
            self.assertTrue(compose(demand, empty)['reponse'], demand)

    def test_questions_proposees_sans_ia_et_dans_les_droits(self):
        for question, demand in QUESTIONS.items():
            self.assertIs(ready_demand(question.upper()), demand)
            self.assertNotIn(compose(demand, network())['reponse'], {p[0] for p in PHRASES.values()})
        self.assertIsNone(ready_demand('Ñaata lit ñoo des ci Fann ?'))
        snapshot = network()
        del snapshot['totaux']['lits']
        for question in compose({'sujet': 'besoin'}, snapshot)['suggestions']:
            self.assertNotIn('lit', question)

    def test_le_wolof_du_modele_n_est_jamais_montre(self):
        self.assertIsNone(parse_supervision_answer(json.dumps({'langue': 'wo', 'reponse': 'Ba mu leer.'}), network()))
        answer = parse_supervision_answer(json.dumps({'langue': 'wo', 'sujet': 'reproche', 'reponse': 'Ba mu leer.'}), network())
        self.assertEqual(answer['reponse'], PHRASES['reproche'][0])

    def test_question_en_wolof_reconnue(self):
        for question in (*QUESTIONS, 'Ak Principal nak ?', 'Ma li ma la laaj dafa leer, bam opitaal faan?', 'Yenn groupe bu deret.', 'O négatif mankewul ?'):
            self.assertTrue(is_wolof(question), question)
        for question in ('Combien de lits libres à Fan ?', 'Et à Principal ?', 'Le O négatif manque-t-il à Fann ?', 'Où en est la réanimation ?', 'Dis-le en français, wax ko ci français'):
            self.assertFalse(is_wolof(question), question)

    def test_question_claire_comprise_sans_ia(self):
        for question, expected in {
            'Ñaata lit ñoo des ci hôpital Fann ?': ('lits', ['Fann'], []),
            'Ñaata lit ñoo des ci Fan ?': ('lits', ['Fann'], []),
            'Ndax O négatif manke na ci Fann ?': ('manque', ['Fann'], ['O-']),
            'Hôpital Fann, O négatif manke na walla mankewul, walla A+ manke na ?': ('manque', ['Fann'], ['O-', 'A+']),
            'Ñaata poche AB- ñoo nekk ci CNTS bi ?': ('stock', ['CNTS'], ['AB-']),
            'Kan moo soxla deret léegi ?': ('besoin', [], []),
            'Ban hôpital moo gëna fees ?': ('hopital_plein', [], []),
            'Ban hôpital moo ëpp poche O- ?': ('classement_stock', [], ['O-']),
            'Ñaata lit ñoo des ci hôpital yi yépp ?': ('lits', ['tous'], []),
        }.items():
            demand = clear_demand(question)
            self.assertEqual((demand['sujet'], demand['etablissements'], demand['groupes']), expected, question)
            self.assertIn('reponse', compose(demand, network()))
        self.assertEqual(clear_demand('Ban groupe moo gëna néew ci Fann ?')['compare'], 'groupes')

    def test_au_moindre_doute_l_ia_decide(self):
        for question in (
            'Ñaata lit ñoo des ci Fann démb ?',  # hier : absent des données
            'Ak Principal nak ?',
            'Ñaata poche ñoo demoon ci Fann ?',
            'Fan laa mën a yónnee malaad ?',
            'Hôpital Fann fees na ?',
            'Ñaata lit ak ñaata poche ñoo des ci Fann ?',
            'Ndax hôpital Fann soxla na lit ?',
            'Combien de lits libres à Fann ?',
            'Fann',
        ):
            self.assertIsNone(clear_demand(question), question)
        # Au milieu d'une conversation, « ñaata lit » peut parler de l'hôpital d'avant.
        self.assertIsNone(clear_demand('Ñaata lit ñoo des ?', follows=True))
        self.assertIsNone(clear_demand('Ban groupe moo gëna néew ?', follows=True))
        for question in ('Ñaata lit ñoo des ci Pikine ?', 'Ban hôpital moo ëpp poche O- ?', 'Kan moo soxla deret léegi ?'):
            self.assertIsNotNone(clear_demand(question, follows=True), question)

    def test_produit_seulement_s_il_est_nomme(self):
        # Le modèle ajoutait « sang total » : la réponse devenait « je ne sais pas ».
        said = json.dumps({'langue': 'wo', 'sujet': 'classement_stock', 'groupes': ['O-'], 'ordre': 'plus', 'produit': 'sang total'})
        answer = parse_supervision_answer(said, network(), 'Ban hôpital moo ëpp poche O- ?')
        self.assertEqual(answer['reponse'], 'Hôpital Fann moo ëpp poche O- : **13** poche ñoo fa nekk.')
        answer = parse_supervision_answer(said, network(), 'Ban hôpital moo ëpp plaquettes O- ?')
        self.assertEqual(answer['reponse'], PHRASES['inconnu'][0])

    def test_chaque_phrase_a_ses_deux_langues(self):
        for key, texts in PHRASES.items():
            self.assertEqual(len([t for t in texts if t.strip()]), 2, key)
