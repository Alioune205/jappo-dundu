// Génère deux audits .docx : (1) comparatif A/B, (2) audit du seul document de l'ami.
const { createRequire } = require('node:module')
const fs = require('fs')
const req = createRequire('C:/Users/DELL/AppData/Local/Temp/claude/c--dev-jappo-dundu/ac3a15b6-8d29-4cd9-a540-f9bbd38f44f7/scratchpad/gen/package.json')
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, HeadingLevel, LevelFormat, BorderStyle, Footer, PageNumber, Header,
} = req('docx')

const FONT = 'Times New Roman'
const BROWN = '4A2E1B'
const HEAD_FILL = 'DCE6F2'
const OK = 'E7F4EC', WARN = 'FFF4DE', KO = 'FBE7E7'

const runs = (t, extra = {}) =>
  String(t).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((s) =>
    s.startsWith('**') ? new TextRun({ text: s.slice(2, -2), bold: true, font: FONT, ...extra }) : new TextRun({ text: s, font: FONT, ...extra }))
const P = (t, opts = {}) => new Paragraph({ children: runs(t), spacing: { after: 120, line: 320 }, alignment: AlignmentType.JUSTIFIED, ...opts })
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, font: FONT })] })
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t, font: FONT })] })
const B = (t) => new Paragraph({ numbering: { reference: 'puces', level: 0 }, children: runs(t), spacing: { after: 60, line: 300 } })
const N = (t, ref) => new Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(t), spacing: { after: 60, line: 300 } })
const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9D3E1' }
const borders = { top: border, bottom: border, left: border, right: border }
function cell(content, width, { fill, head = false, center = false } = {}) {
  const paras = (Array.isArray(content) ? content : [content]).map((t) =>
    new Paragraph({ alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { after: 40, line: 260 },
      children: runs(t, { size: head ? 19 : 18, bold: head, color: head ? BROWN : '000000' }) }))
  return new TableCell({ width: { size: width, type: WidthType.DXA }, borders, children: paras,
    margins: { top: 60, bottom: 60, left: 90, right: 90 },
    shading: head ? { type: ShadingType.CLEAR, fill: HEAD_FILL, color: 'auto' } : fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined })
}
const fillOf = (s) => (typeof s === 'string' ? (s.startsWith('✅') ? OK : s.startsWith('⚠️') ? WARN : s.startsWith('❌') ? KO : undefined) : undefined)
function table(cols, header, rows, colorCols = []) {
  const total = cols.reduce((a, b) => a + b, 0)
  return new Table({
    width: { size: total, type: WidthType.DXA }, columnWidths: cols,
    rows: [
      new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, cols[i], { head: true })) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, cols[i], { fill: colorCols.includes(i) ? fillOf(Array.isArray(c) ? c[0] : c) : undefined, center: cols[i] < 800 })) })),
    ],
  })
}
const caption = (t) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 }, children: [new TextRun({ text: t, italics: true, size: 20, color: '595959', font: FONT })] })
const title = (t, sub) => [
  new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: t, bold: true, size: 36, color: BROWN, font: FONT })] }),
  new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: sub, size: 22, color: '595959', font: FONT })] }),
]
function build(children, out) {
  const doc = new Document({
    creator: 'Audit', title: 'Audit du rapport PPP Jappo Dundu',
    styles: {
      default: { document: { run: { font: FONT, size: 22 } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 32, bold: true, color: BROWN, font: FONT }, paragraph: { spacing: { before: 320, after: 140 }, outlineLevel: 0 } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 26, bold: true, color: '995932', font: FONT }, paragraph: { spacing: { before: 220, after: 100 }, outlineLevel: 1 } },
      ],
    },
    numbering: { config: [
      { reference: 'puces', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
      ...['n1', 'n2', 'n3', 'n4', 'n5', 'n6'].map((r) => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 320 } } } }] })),
    ] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Page ', size: 18, font: FONT }), new TextRun({ children: [PageNumber.CURRENT], size: 18, font: FONT }), new TextRun({ text: ' sur ', size: 18, font: FONT }), new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, font: FONT })] })] }) },
      children,
    }],
  })
  return Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log('écrit', out, b.length) })
}

// ============================================================ DOCUMENT 1 : comparatif
const W = 9638
const c1 = [
  ...title('Audit comparatif des deux versions du rapport PPP', 'Jappo Dundu · ISEP Amadou Trawaré · 11 novembre 2026'),
  H1('Note préalable'),
  P('**Document A** : JAPPO_DUNDU_PPP_v4 (1).pdf, la version la plus récente de ton ami (cover + 74 pages numérotées, soit 75 pages PDF). Elle diffère de la v4 envoyée le 9 novembre : le texte a été modifié sur 21 pages (nom de l’encadreur, mot de passe oublié, CT05, écran Prévisions, tableau du modèle).'),
  P('**Document B** : Rapport_PPP_Jappo_Dundu_v4.pdf, ta version de 119 pages.'),
  P('**Conflit d’intérêt à connaître.** B a été rédigé par l’assistant qui mène cet audit, à partir du même guide et de la même grille que celles utilisées ici. La grille favorise donc mécaniquement B sur les critères que B a été construit pour satisfaire. J’ai compensé en cherchant explicitement les défauts de B (section 4 et 6) et en citant pour chaque constat une page, une mesure ou une ligne de code. Si un constat te paraît faux, tu peux le vérifier : rien n’est avancé sans preuve.'),
  P('Références : le guide de rédaction de la partie Réalisation (« Document sans titre.docx »), le canevas, la charte graphique, et le code de la branche integration-presentation, celle que les deux rapports disent présenter. Les numéros « p. » sont ceux du pied de page « Page X sur N » (page PDF = p. + 1).'),

  H1('1. Verdict'),
  B('**Note sur la grille commune : A 13,75 / 20, B 16,9 / 20.** B l’emporte sur la lisibilité, la complétude des diagrammes, les captures et les tests. A n’est pas en retard sur le fond : il a corrigé trois des quatre blocages de l’audit précédent (écran Prévisions, mot de passe oublié, nom de l’encadreur ; la date reste vide), et c’est lui qui présente la vraie réponse de l’assistant Gemini.'),
  B('**Les deux ont des fautes factuelles vérifiées contre le code ou les captures.** A en a six en propre (dont un code HTTP faux sur un diagramme, un tableau qui contredit une capture, un cas d’utilisation absent de la version présentée). B en a quatre, dont une phrase fausse sur l’écran de connexion du site web, que A a déjà corrigée. Une septième, commune aux deux, est décrite plus bas.'),
  B('**Le point faible commun est le chapitre 1.** Les deux documents contiennent « Recherche de donneurs : 2 à 5 heures » dans le Tableau 2, sans source, alors que la page 10 dit que le projet ne quantifie pas ce délai. Un jury qui lit les deux pages verra la contradiction.'),
  B('**Aucune des deux versions ne doit partir sans corrections.** A : cinq corrections avant envoi, dont la lisibilité des diagrammes (≈ 4,7 pt à l’impression), que le professeur a déjà reprochée. B : six corrections, toutes rapides, dont la phrase fausse de la page 63 et la date de soutenance.'),
  B('**Si une seule version doit partir, ce serait B après ses six corrections.** La décision appartient à l’équipe : le guide prévoit d’ailleurs un relecteur désigné, et c’est à lui de trancher aussi le format (pages paysage et A3 de B).'),

  H1('2. Les deux documents en chiffres'),
  table([2500, 3569, 3569], ['Mesure', 'A (ami, v4 révisée)', 'B (119 pages)'], [
    ['Pages PDF', '75 (toutes A4 portrait)', '119 : 98 A4 portrait, 20 A4 paysage, 1 A3 (p. 53)'],
    ['Figures / tableaux', '49 figures, 8 tableaux', '87 figures, 13 tableaux'],
    ['Mots (document entier, sommaire et bibliographie compris)', '≈ 14 900', '≈ 18 900'],
    ['Captures d’écran de l’application', '28 (Fig. 20 à 47)', '51 (Fig. 27 à 77)'],
    ['Captures Swagger / API', '2 (Fig. 48-49)', '5 (Fig. 78 à 82), jeton masqué'],
    ['Séquences UML', '8 figures (Fig. 11 à 18)', '15 figures (Fig. 11 à 25), longues séquences en 2-3 parties'],
    ['Diagramme de classes', '12 classes, sans classes techniques', '36 classes (les 35 modèles Django plus User), annexe pour les 14 classes techniques'],
    ['Taille imprimée du texte des diagrammes UML', '≈ 3,5 à 5,8 pt (image de 1 259 px sur 16 cm)', '≈ 10 à 12 pt (séquences, cas d’utilisation) ; ≈ 10 pt sur l’A3, ≈ 7 pt si imprimé en A4'],
    ['Taille imprimée du texte des captures', '≈ 4,7 pt pour une interface en 13 px', '≈ 4,7 pt, identique'],
    ['Tests annoncés', 'Backend seulement : 611 tests, 608 réussis, 3 ignorés (p. 65)', 'Backend 611 réussis, web 116, mobile 73, colonne « Résultat observé » (p. 103-104)'],
    ['Polices et couleurs', 'Times New Roman ; en-têtes de tableaux #DCE6F2 ; Consolas en annexe', 'Identique ; Consolas en annexe'],
  ]),
  caption('Tableau 1 : Mesures faites sur les deux PDF (pdf.js, placement réel des images)'),
  P('Réserve sur les tailles de texte des diagrammes : elles sont déduites de la largeur de l’image et de la police source. Pour B je lis la police dans les fichiers .iuml (taille 15, 220 dpi). Pour A je suppose la police PlantUML par défaut (13 à 14 px, 96 dpi), comme dans l’audit précédent ; la lecture à l’écran des pages p. 33 à 36 confirme que le texte y est à peu près moitié moins grand que le corps.'),

  H1('3. Conformité aux consignes du professeur'),
  P('Même grille que les audits précédents (✅ = 1, ⚠️ = 0,5, ❌ = 0 ; consignes 1, 6, 8 et 9 comptées double). **Un changement** : j’ai scindé la consigne 7 (séquences et classes, double) en deux demi-consignes d’un point chacune, car les deux documents diffèrent beaucoup sur chacune. Total : 16 points, ramenés sur 20.'),
  table([420, 1500, 3859, 3859], ['N°', 'Consigne', 'A (ami)', 'B (119 p.)'], [
    ['1 (×2)', 'Canevas', '⚠️ Titres, ordre et Perspectives en Titre 1 conformes (p. 7-8, 69). Écarts : paragraphe de conclusion du chapitre 1 « Ce premier chapitre a posé… » (p. 20) absent du canevas, qui laisse la p. 21 vide à 93 % ; date de soutenance vide (p. 1). Le nom de l’encadreur est complet (« M. Serigne Diagne »).', '⚠️ Titres, ordre et Perspectives conformes. Écarts : date de soutenance vide et « M. Diagne » seul sur la couverture ; la p. 21 est presque vide (deux lignes d’« Accessibilité »).'],
    ['2', 'Charte', '⚠️ Times New Roman, tailles et couleurs conformes. Blancs : p. 21 (7 %), p. 35 (48 %).', '⚠️ Times New Roman, tailles et couleurs conformes. Blancs : p. 21 (7 %), p. 110 (25 %). Les pages de séquence en paysage laissent le bas de page vide (p. 39 par exemple). Pied de page « sur 119 » alors que la dernière page porte le numéro 118.'],
    ['3', 'En-têtes de tableaux', '✅ #DCE6F2 (mesuré).', '✅ #DCE6F2 (mesuré). Un mot coupé « établissement s » dans le Tableau 13 (p. 115).'],
    ['4', 'UML exporté, lisible', '⚠️ Export PNG PlantUML, mais texte à ≈ 4,7 pt (séquences) et 3,5 à 5,8 pt (autres figures).', '✅ Export PNG à 220 dpi, texte à ≈ 10 à 12 pt.'],
    ['5', 'Architecture en couleurs', '⚠️ Une couleur par composant, parcours complet avec retour JSON en pointillés (Fig. 2, p. 23), mais libellés à ≈ 4 pt.', '⚠️ Une couleur par couche, chemin numéroté, lisible (Fig. 1, p. 24). Le retour de la réponse n’est pas dessiné ; le guide demande « le retour d’information vers l’utilisateur » (§ 3.2).'],
    ['6 (×2)', 'Cas d’utilisation', '✅ Six diagrammes par acteur avec include, extend et généralisation, plus un global avec héritage entre acteurs (Fig. 4 à 10).', '✅ Même structure, lisible (Fig. 4 à 10).'],
    ['7a', 'Séquences', '⚠️ Une par acteur, l’authentification, un global, cadres « ref », mais à ≈ 4,7 pt.', '✅ Une par acteur, découpées en 2-3 parties lisibles, plus un global (Fig. 11 à 25).'],
    ['7b', 'Classes', '⚠️ Un diagramme propre, mais 12 classes présentées comme « les principales entités » (p. 36) ; le guide exige « l’ensemble des entités métiers, leurs attributs, leurs méthodes et leurs associations ».', '⚠️ Un diagramme unique avec 36 classes, attributs et méthodes. Mais il tient sur une page A3, avec des lignes d’association emmêlées et des étiquettes qui se chevauchent (p. 53).'],
    ['8 (×2)', 'Outils et technologies', '✅ 8 pages (p. 38-45), environ 25 logos, 5 à 7 lignes chacun, sans tableau.', '✅ 8 pages (p. 54-61), environ 24 logos, 5 à 7 lignes chacun, sans tableau.'],
    ['9 (×2)', 'Réalisation : captures', '⚠️ 28 captures. Sans capture : stocks, sortie d’un patient, réservation et arrivée, inscription du donneur, SOS côté régulateur, annulation d’une demande, gestion des établissements. Fig. 33 et 36 coupées.', '✅ 51 captures dans l’ordre du plan de tests. Réserve : trois actions sans capture dédiée (sortie d’un patient, SOS côté régulateur, annulation d’une demande de sang).'],
    ['10', 'Pas de texte creux', '⚠️ La formule « ne représentent pas des résultats déjà obtenus » reste p. 2, 11 et 21 (6 occurrences). 20 verbes au conditionnel ou au futur dans le corps.', '✅ La formule a disparu ; 8 verbes au conditionnel ou au futur. Le texte hérité du chapitre 1 reste défensif par endroits (p. 10).'],
    ['11', 'Conclusion', '✅ Tableau 7 compare chaque objectif, Tableau 8 donne 5 difficultés, 6 perspectives concrètes (p. 67-69).', '✅ Tableau 11 compare chaque objectif avec une colonne « Preuve », Tableau 12 donne 6 difficultés, 5 perspectives (p. 108-111).'],
  ], [2, 3]),
  caption('Tableau 2 : Conformité (✅ conforme, ⚠️ partiel, ❌ non conforme)'),
  table([1900, 1900, 1900, 1900, 2038], ['Document', 'Consignes 1, 6, 8, 9 (×2)', 'Consignes 2 à 5, 7a, 7b, 10, 11 (×1)', 'Total / 16', 'Note / 20'], [
    ['A (ami)', '1 + 2 + 2 + 1 = 6', '0,5 + 1 + 0,5 + 0,5 + 0,5 + 0,5 + 0,5 + 1 = 5', '11', '13,75'],
    ['B (119 p.)', '1 + 2 + 2 + 2 = 7', '0,5 + 1 + 1 + 0,5 + 1 + 0,5 + 1 + 1 = 6,5', '13,5', '16,9'],
  ]),
  caption('Tableau 3 : Calcul des notes'),
  P('**Limite de la note.** A obtient la même note que la v4 précédente (13,75), alors qu’il a corrigé six points : la grille ne mesure pas l’exactitude factuelle, et A avait été pénalisé surtout sur la lisibilité, qui n’a pas bougé. La section 4 sert à rattraper cela. Cette note n’est pas une prédiction de la note du jury.'),

  H1('4. Exactitude : ce que le code et les captures contredisent'),
  P('Chaque ligne a été vérifiée soit dans le code de la branche integration-presentation, soit en lisant la page citée.'),
  H2('4.1 Document A'),
  table([420, 1000, 4200, 4018], ['#', 'Page', 'Constat', 'Preuve'], [
    ['A1', 'p. 33', 'Fig. 14 : un service complet renvoie « 400 ».', 'lits/services.py : « 409 si tous les lits sont occupés ou réservés » (admit, ligne 221).'],
    ['A2', 'p. 17', 'Tableau 3 : « Tableau de bord décisionnel national ✗ (phase pilote) ».', 'La Fig. 22 (p. 48) montre la « Supervision nationale » et le texte p. 47 la décrit : le tableau se contredit.'],
    ['A3', 'p. 24-25', 'L’administrateur « valide les demandes d’adhésion » (Fig. 4, Fig. 10).', 'Le panneau est derrière FULL_FEATURES (FacilitiesManagement.tsx, ligne 115), désactivé dans la version présentée : le cas n’est pas montrable en démonstration.'],
    ['A4', 'p. 2', 'Résumé : le module ML anticipe les pénuries « à partir des données historiques de consommation ».', 'Tout l’historique est simulé (p. 62) ; le résumé ne le dit pas.'],
    ['A5', 'p. 51-52, 65', 'CT05 « Recherche géographique : résultats triés selon la distance » renvoie à la Fig. 29.', 'La Fig. 29 montre « Donneurs à proximité 0 » et un rayon de 200 km : aucun résultat trié.'],
    ['A6', 'p. 65', '« 611 tests : 608 réussis, 3 ignorés » sans dire lesquels.', 'geo/tests.py (ligne 197) : @skipUnless(ON_POSTGRESQL), 4 tests PostGIS. Les 3 ignorés sont donc très probablement les tests géographiques, exécutés sur SQLite, alors que CT05 invoque un « test automatisé ». Inférence à confirmer par l’auteur.'],
    ['A7', 'p. 10, 13', '« Recherche de donneurs : 2 à 5 heures » (Tableau 2) sans source, alors que p. 10 « ne quantifie pas ce délai ».', 'Texte des deux pages (commun avec B).'],
  ], []),
  caption('Tableau 4 : Défauts d’exactitude de A'),
  H2('4.2 Document B'),
  table([420, 1000, 4200, 4018], ['#', 'Page', 'Constat', 'Preuve'], [
    ['B1', 'p. 63', '« Un lien permet de recevoir un code de réinitialisation » (écran de connexion du site web).', 'Login.tsx (ligne 309) : « Mot de passe oublié ? Contactez l’administrateur général ». Le flux par code n’existe que sur mobile. A a corrigé cette phrase ; B non.'],
    ['B2', 'p. 97-98', 'Tableau 7 : la ligne « Niveau de risque exact » est absente.', 'Sortie d’entraînement : 64,6 % pour le modèle contre 64,8 % pour la référence, qui fait légèrement mieux. A publie cette ligne. L’omission se lit comme un tri favorable.'],
    ['B3', 'p. 99-100', 'Le texte décrit Gemini puis Grok ; la capture (Fig. 77) ne montre que le calcul local, « sans clé de fournisseur ».', 'Le rapport le dit lui-même (p. 100), donc ce n’est pas une dissimulation, mais la fonction de langage n’est pas démontrée. La Fig. 26 de A montre une vraie réponse « via Gemini ».'],
    ['B4', 'p. 62', '« Chaque action décrite est illustrée par l’écran correspondant ».', 'Faux pour trois actions : sortie d’un patient, SOS côté régulateur, annulation d’une demande de sang.'],
    ['B5', 'p. 10, 13', 'Même « 2 à 5 heures » sans source que A7.', 'Texte des deux pages.'],
  ], []),
  caption('Tableau 5 : Défauts d’exactitude de B'),
  P('Points de B vérifiés exacts : 78 commits et leur répartition par itération (5 + 30 + 10 + 26 + 7), 36 classes (35 modèles Django plus User), 116 tests web et 73 tests mobile (comptés dans le code : 116 et 73), erreur 409 à l’admission, seuils critique à 2 jours et vigilance à 5 jours (ML_SHORTAGE_*_DAYS), numéro 1515, Gemini puis Grok présents dans le code.'),

  H1('5. Ce que chaque version fait mieux'),
  H2('5.1 A mieux que B'),
  B('Réponse réelle de l’assistant (Fig. 26, « via Gemini »), là où B n’a que le calcul local.'),
  B('Tableau 5 complet sur le modèle : A publie la ligne défavorable (risque exact 64,6 % contre 64,8 %), ce que B omet.'),
  B('Deux corrections que B n’a pas faites : le « Mot de passe oublié » du site web, et le nom complet de l’encadreur.'),
  B('Format unique (A4 portrait), 75 pages : plus simple à imprimer, à relier et à relire que B.'),
  B('Architecture fonctionnelle avec le retour JSON dessiné (Fig. 2), que B n’a pas.'),
  H2('5.2 B mieux que A'),
  B('Lisibilité : séquences, cas d’utilisation et classes à 7-12 pt contre 3,5-5,8 pt.'),
  B('Diagramme de classes complet (36 classes) contre 12.'),
  B('51 captures dans l’ordre du plan de tests, contre 28 ; trois suites de tests avec résultats, contre le backend seul.'),
  B('Honnêteté sur le périmètre : B dit que les fonctions avancées sont désactivées dans la version présentée (p. 62) ; A documente une fonction non montrable (A3).'),
  B('Cohérence interne : Tableau 3 de B cohérent avec sa capture du tableau de bord national, Tableau 5 d’itérations tiré de l’historique Git, vocabulaire des rôles expliqué (p. 27).'),

  H1('6. Risques face au jury'),
  H2('6.1 Document A, du plus grave au moins grave'),
  N('**Lisibilité des diagrammes** (≈ 4,7 pt, p. 33 à 36 et 37). Le professeur s’en est déjà plaint.', 'n1'),
  N('**Fautes visibles** : « 400 » p. 33 (A1), Tableau 3 contre Fig. 22 (A2), adhésion non montrable (A3). Un jury qui lance la démonstration les voit.', 'n1'),
  N('**CT05 non démontré** : la capture montre zéro donneur (A5) et le test associé est peut-être ignoré (A6).', 'n1'),
  N('**Diagramme de classes incomplet** face à la consigne « l’ensemble des entités métiers ».', 'n1'),
  N('**Mot de passe de démonstration lisible** (« Password123! », Fig. 20-21, p. 47) dans un projet qui revendique la sécurité.', 'n1'),
  N('**Champs vides** : date de soutenance ; chapitre 1 avec une page presque vide (p. 21).', 'n1'),
  H2('6.2 Document B, du plus grave au moins grave'),
  N('**Phrase fausse sur la connexion web** (p. 63) : un jury qui clique sur « Mot de passe oublié » voit le contraire.', 'n2'),
  N('**Format** : 20 pages paysage et une page A3 dans un document A4. À l’écran, rien à dire ; à l’impression et à la reliure, c’est un risque matériel.', 'n2'),
  N('**Volume** : 119 pages, dont une soixantaine de moins de 110 mots, presque toutes des pages de figures. Rien dans le canevas ne limite la longueur, mais le jury peut y voir du remplissage.', 'n2'),
  N('**Tableau 7 sélectif** (B2) et **assistant non démontré** (B3).', 'n2'),
  N('**Champs vides** : date de soutenance, nom de l’encadreur incomplet ; « Page 118 sur 119 ».', 'n2'),
  N('**Classes** : A3 avec lignes emmêlées (p. 53) ; Fig. 1 sans retour de réponse.', 'n2'),

  H1('7. Corrections à faire'),
  H2('7.1 A, avant envoi'),
  N('Fig. 14 : « 400 » devient « 409 » dans le .puml de la séquence d’admission, puis ré-exporter.', 'n3'),
  N('Tableau 3 (p. 17) : « Tableau de bord décisionnel national » passe de « ✗ (phase pilote) » à « Partiel (pilote Dakar) ».', 'n3'),
  N('Fig. 4, Fig. 10 et § 3.1.1 : retirer « valider une demande d’adhésion », ou lancer la démonstration avec VITE_FULL_FEATURES=true et le dire.', 'n3'),
  N('Ré-exporter tous les diagrammes UML avec « skinparam dpi 220 » et une police source de 15 : c’est ce qui sépare 4,7 pt de 10 pt.', 'n3'),
  N('Renseigner la date de soutenance.', 'n3'),
  H2('7.2 A, recommandé'),
  B('Reprendre la Fig. 29 avec un donneur dans le rayon, ou rattacher CT05 à la recherche de lits triée par distance.'),
  B('Remplacer « données historiques » par « données historiques simulées » dans le Résumé (p. 2).'),
  B('Étendre le diagramme de classes aux 36 classes, ou retirer le mot « principales » et déclarer le choix.'),
  B('Recadrer Fig. 20-21 pour masquer le mot de passe, supprimer le paragraphe p. 20 (libère la p. 21), couper moins les Fig. 33 et 36.'),
  B('Dire sur quelle base les 611 tests ont été exécutés et pourquoi 3 sont ignorés.'),
  H2('7.3 B, avant envoi'),
  N('p. 63 : remplacer la phrase par « Sur le site web, le lien « Mot de passe oublié » invite à contacter l’administrateur général ; le code de réinitialisation existe sur l’application mobile. »', 'n4'),
  N('Couverture : date de soutenance, nom complet de l’encadreur (à fournir par l’équipe).', 'n4'),
  N('Tableau 7 : ajouter la ligne « Niveau de risque exact : 64,6 % contre 64,8 % » avec une phrase honnête.', 'n4'),
  N('p. 62 : remplacer « Chaque action décrite est illustrée » par « Les actions principales sont illustrées », ou ajouter trois captures.', 'n4'),
  N('Pied de page : numéroter « sur 118 » (le total moins la couverture).', 'n4'),
  N('Format : décider avec l’équipe entre garder les pages paysage et l’A3, ou ramener l’A3 en A4 (le texte passe de 10 à 7 pt).', 'n4'),
  H2('7.4 B, recommandé'),
  B('Fig. 1 : ajouter la flèche de retour de la réponse HTTP.'),
  B('Fig. 77 : refaire la capture avec une clé Gemini pour montrer la vraie réponse.'),
  B('Alléger p. 53 : dégager les étiquettes d’association qui se chevauchent.'),
  B('Corriger la césure « établissement s » du Tableau 13.'),
  H2('7.5 Les deux, à reprendre ensemble'),
  B('« Recherche de donneurs : 2 à 5 heures » (Tableau 2, p. 13) : donner la source ou reformuler en « durée non mesurée à ce jour ».'),
  B('Harmoniser le résultat des tests : 611 réussis sur PostgreSQL, 3 ignorés sur SQLite. Les deux versions ne peuvent pas circuler avec deux chiffres différents.'),

  H1('8. Méthode et limites'),
  B('Texte extrait avec pdftotext, comparé page par page ; tailles imprimées mesurées en lisant le placement des images avec pdf.js (taille en pixels, taille en centimètres) ; pages rendues en image et regardées à l’écran.'),
  B('Faits contrôlés dans le code de la branche integration-presentation (git show, git grep) ; comptes de tests web et mobile par git grep des blocs it() et test().'),
  B('Non vérifié : je n’ai pas relancé les 611 tests de cette session ; l’IDE Antigravity et les logos officiels ne sont pas vérifiables ; la lecture finale de la mise en page en Word (renvois, justification) n’a pas été faite.'),
  B('Une erreur de lecture a été évitée : la page 64 de B paraissait avoir une ligne effacée en basse résolution ; rendue en haute résolution, elle est correcte. Ce n’est donc pas un défaut de B.'),
]

// ============================================================ DOCUMENT 2 : audit du document A seul
const c2 = [
  ...title('Audit de JAPPO_DUNDU_PPP_v4 (1).pdf', 'Rapport PPP de l’équipe · version révisée · 11 novembre 2026'),
  P('**Note : 13,75 / 20.** La même note que la v4 précédente, alors que six défauts signalés ont été corrigés : la grille ne mesure pas l’exactitude, et la lisibilité des diagrammes, qui pèse le plus, n’a pas bougé. **Le document ne devrait pas partir en l’état : cinq corrections sont listées en section 5.** Quatre se font en quelques minutes ; le ré-export des diagrammes demande les sources PlantUML et un peu de temps.'),
  P('Les numéros « p. » sont ceux du pied de page « Page X sur 74 » (page PDF = p. + 1). J’ai mesuré tailles, polices et couleurs en lisant le PDF (pdf.js), rendu et regardé les pages clés à l’écran, et vérifié les affirmations du rapport dans le code de la branche integration-presentation, celle qu’il dit présenter (p. 38).'),

  H1('1. Ce qui a été corrigé depuis la v4 précédente'),
  table([3000, 1300, 5338], ['Défaut de l’audit précédent', 'État', 'Preuve'], [
    ['Écran Prévisions vide (« Aucune prévision »)', '✅ Corrigé', 'Fig. 31-32 (p. 53) montrent les indicateurs du modèle, le bandeau « Modèle de démonstration : données simulées » et des prévisions par banque.'],
    ['Mot de passe oublié : « code par SMS » sur le web', '✅ Corrigé', 'p. 46 : le site invite à contacter l’administrateur ; le code existe sur mobile. Conforme à Login.tsx (ligne 309).'],
    ['Orange « activée en production »', '✅ Corrigé', 'Tableau 8 (p. 68) : « disponible en option et sera activée lors du déploiement » ; le code propose SMS_BACKEND = console ou orange.'],
    ['« 14 régions × 8 groupes = 128 séries » (arithmétique fausse)', '✅ Corrigé', 'p. 62 : « 16 centres répartis dans les 14 régions et les 8 groupes sanguins (128 séries) » ; 16 × 8 = 128, cohérent.'],
    ['Tableau des performances du modèle', '✅ Corrigé', 'Tableau 5 (p. 63) : 2,68 / 3,73 ; 85,1 % / 84,8 % ; 98,9 % ; 80,0 % ; 64,6 % / 64,8 %. Tous conformes à la sortie d’entraînement du 9 novembre. La ligne défavorable (risque exact) est publiée.'],
    ['CT05 « sans écran propre »', '⚠️ Partiel', 'CT05 a maintenant une figure (Fig. 29), mais elle ne montre aucun résultat trié (voir 3).'],
    ['Nom complet de l’encadreur', '✅ Corrigé', 'p. 1 : « M. Serigne Diagne ».'],
    ['Date de soutenance', '❌ Non corrigé', 'p. 1 : « Le …………………… ».'],
    ['Conclusion de fin de chapitre 1', '❌ Non corrigé', 'p. 20 « Ce premier chapitre a posé… » ; p. 21 presque vide.'],
    ['Séquences et captures à ≈ 4,7 pt', '❌ Non corrigé', 'Images de 1 259 px placées sur 16 cm : 0,36 pt par pixel, police 13 px → 4,7 pt.'],
    ['Diagramme de classes à 12 classes', '❌ Non corrigé', 'Fig. 19 (p. 37) : 12 classes, alors que le code en compte 36.'],
    ['Tableau 3 « tableau de bord national ✗ »', '❌ Non corrigé', 'p. 17 inchangé ; la Fig. 22 le contredit.'],
    ['Fig. 14 « 400 »', '❌ Non corrigé', 'p. 33 : « 12 - 400 » ; le code renvoie 409.'],
  ], [1]),
  caption('Tableau 1 : Suivi des corrections'),

  H1('2. Conformité aux consignes'),
  table([420, 1500, 700, 7018], ['N°', 'Consigne', 'Statut', 'Justification'], [
    ['1 (×2)', 'Canevas', '⚠️', 'Titres et ordre conformes (p. 7-8). Perspectives en Titre 1 conforme (p. 69). Écarts : paragraphe de conclusion du chapitre 1 (p. 20), qui laisse la p. 21 vide à 93 % ; date de soutenance vide.'],
    ['2', 'Charte', '⚠️', 'Times New Roman partout (12 pt corps, 10 pt en-têtes, légendes en italique), titres 18 / 16 / 14 pt en #4A2E1B et #995932. Consolas pour le code en annexe. Pages creuses : p. 21 (7 %), p. 35 (48 %).'],
    ['3', 'En-têtes de tableaux', '✅', '#DCE6F2 sur les 8 tableaux (p. 10, 13, 17, 19-20, 63, 65, 67, 68).'],
    ['4', 'UML en image, lisible', '⚠️', 'PlantUML, export PNG. Texte à ≈ 4,7 pt pour les séquences (Fig. 11-18), 3,5 à 5,8 pt pour les autres figures. La consigne est « haute résolution » (§ 3.1).'],
    ['5', 'Architecture en couleurs', '⚠️', 'Une couleur par composant, parcours client → front → back → services → base et retour JSON (Fig. 2, p. 23). Libellés à ≈ 4 pt.'],
    ['6 (×2)', 'Cas d’utilisation', '✅', 'Six diagrammes par acteur avec include, extend, généralisation, puis un global avec héritage entre acteurs (Fig. 4 à 10).'],
    ['7a', 'Séquences', '⚠️', 'Une par acteur, authentification, global, cadres « ref » (Fig. 11 à 18), mais à ≈ 4,7 pt.'],
    ['7b', 'Classes', '⚠️', '12 classes présentées comme « principales » (p. 36). Le guide demande « l’ensemble des entités métiers, leurs attributs, leurs méthodes et leurs associations » (§ 3.3).'],
    ['8 (×2)', 'Outils et technologies', '✅', 'p. 38-45, huit pages, environ 25 logos, 5 à 7 lignes chacun. Le logo de Django REST Framework (p. 43) est un symbole peu reconnaissable (deux points rouges).'],
    ['9 (×2)', 'Réalisation : captures', '⚠️', '28 captures d’interface et 2 Swagger. Actions décrites sans capture : stocks (p. 50), sortie d’un patient, réservation et arrivée (p. 54-55), inscription du donneur, SOS côté régulateur, annulation d’une demande, gestion des établissements. Fig. 33 (p. 54) et Fig. 36 (p. 56) coupées : les boutons « accepter » et « refuser » décrits p. 56 n’y sont pas visibles. Swagger : Fig. 48 liste les tags repliés, Fig. 49 une route dépliée ; aucune ne montre la liste des endpoints avec les quatre verbes.'],
    ['10', 'Pas de texte creux', '⚠️', 'Chapitre 3 à l’indicatif. Mais « ne représentent pas des résultats déjà obtenus » revient p. 2, 11 et 21 (6 occurrences) ; 20 verbes au conditionnel ou au futur dans le corps.'],
    ['11', 'Conclusion', '✅', 'Tableau 7 compare chaque objectif (p. 67), Tableau 8 donne 5 difficultés (p. 68), 6 perspectives concrètes (p. 69).'],
  ], [2]),
  caption('Tableau 2 : Conformité (✅ conforme, ⚠️ partiel, ❌ non conforme)'),
  P('Barème : ✅ = 1, ⚠️ = 0,5, ❌ = 0 ; consignes 1, 6, 8 et 9 comptées double ; la consigne 7 (séquences et classes) est comptée pour deux points, soit 1 + 1 en 7a et 7b. Total : 1 + 0,5 + 1 + 0,5 + 0,5 + 2 + 0,5 + 0,5 + 2 + 1 + 0,5 + 1 = 11 sur 16, soit 13,75 sur 20.'),

  H1('3. Défauts constatés, page par page'),
  table([420, 900, 5200, 3118], ['#', 'Page', 'Constat', 'Gravité'], [
    ['1', 'p. 33', 'Fig. 14 : un service complet renvoie « 400 ». Le code renvoie 409 (lits/services.py, admit).', 'Moyenne : fausse, visible'],
    ['2', 'p. 17', 'Tableau 3 : « Tableau de bord décisionnel national ✗ (phase pilote) ». La Fig. 22 (p. 48) et le texte p. 47 décrivent la « Supervision nationale ».', 'Moyenne : se contredit'],
    ['3', 'p. 24-25', 'L’administrateur « valide les demandes d’adhésion » (Fig. 4 et 10). Le panneau est désactivé dans la version présentée (FULL_FEATURES).', 'Moyenne : non montrable en démonstration'],
    ['4', 'p. 51-52, 65', 'CT05 « résultats triés selon la distance » renvoie à la Fig. 29, qui montre « Donneurs à proximité 0 », rayon 200 km alors que la Fig. 28 saisit 25 km (le rayon double tant qu’aucun donneur n’est trouvé).', 'Moyenne : le cas de test n’est pas démontré'],
    ['5', 'p. 65', '« 611 tests : 608 réussis, 3 ignorés ». Les 3 ignorés sont très probablement les tests PostGIS (geo/tests.py, @skipUnless PostgreSQL), donc exécutés sur SQLite. Inférence à confirmer.', 'Moyenne : fragilise CT05'],
    ['6', 'p. 2', 'Résumé : « à partir des données historiques de consommation » ; tout l’historique est simulé (p. 62).', 'Faible, mais le Résumé est la page lue en premier'],
    ['7', 'p. 47', 'Fig. 20-21 : « Mot de passe : Password123! » lisible dans l’encart « Comptes de démonstration ».', 'Faible : sécurité affichée sur la page de connexion'],
    ['8', 'p. 10, 13', '« Recherche de donneurs : 2 à 5 heures » sans source, contre « le projet ne quantifie pas ce délai » (p. 10).', 'Moyenne : contradiction interne'],
    ['9', 'p. 33 à 37', 'Séquences et classes à 3,5 à 5,8 pt.', 'Grave : reproché par le professeur'],
    ['10', 'p. 22', 'Méthodologie en deux paragraphes : « Agile Scrum » sans élément de preuve (pas de calendrier, de tâches, d’historique). Les 78 commits du dépôt le permettraient.', 'Faible'],
    ['11', 'p. 36-37', 'Rôles : les diagrammes parlent de « responsable des lits / du sang », l’interface d’« administrateur des lits / du sang / des ambulances » (Fig. 23, 24, 33). Rien n’explique l’écart.', 'Faible'],
    ['12', 'p. 1, 20-21', 'Date de soutenance vide ; paragraphe de fin de chapitre 1 ; p. 21 presque vide.', 'Faible'],
  ], []),
  caption('Tableau 3 : Défauts constatés'),

  H1('4. Ce qui est solide'),
  B('**Tous les chiffres du modèle sont exacts** et la ligne défavorable est publiée (Tableau 5, p. 63) : c’est la page la plus honnête du dossier.'),
  B('**La Fig. 26 montre une vraie réponse de Gemini** (« via Gemini »), avec la mention « Jappo peut se tromper ». Peu de projets de ce niveau montrent cela.'),
  B('**Structure du canevas respectée**, outils sur 8 pages avec logos, cas d’utilisation par acteur puis global avec héritage, tableaux d’en-tête conformes.'),
  B('**Format simple** : A4 portrait partout, 75 pages. Facile à relire et à imprimer.'),
  B('**Corrections de fond faites vite et bien** (voir section 1) : le document réagit aux audits.'),

  H1('5. Corrections'),
  H2('5.1 Bloquantes'),
  N('Ré-exporter les diagrammes UML à haute résolution (dpi 220, police source 15) : c’est le défaut que le professeur a déjà signalé, et le plus visible à l’impression.', 'n5'),
  N('Fig. 14 (p. 33) : « 400 » devient « 409 ».', 'n5'),
  N('Tableau 3 (p. 17) : « Tableau de bord décisionnel national » : « Partiel (pilote Dakar) ».', 'n5'),
  N('Fig. 4, Fig. 10 et § 3.1.1 : retirer « valider une demande d’adhésion », ou faire la démonstration avec VITE_FULL_FEATURES=true.', 'n5'),
  N('Renseigner la date de soutenance (p. 1).', 'n5'),
  H2('5.2 Recommandées'),
  B('CT05 : refaire la Fig. 29 avec un donneur dans le rayon, ou prendre comme preuve la recherche de lits triée par distance.'),
  B('Résumé : « données historiques simulées ».'),
  B('Diagramme de classes : passer à 36 classes (ou retirer « principales » et justifier).'),
  B('Recadrer Fig. 20-21 pour masquer le mot de passe ; supprimer le paragraphe de la p. 20 ; ne pas couper Fig. 33 et Fig. 36.'),
  B('Dire sur quelle base de données les 611 tests ont été exécutés et pourquoi 3 sont ignorés.'),
  B('Tableau 2 : sourcer « 2 à 5 heures » ou le remplacer par « durée non mesurée à ce jour ».'),
  B('Méthodologie : ajouter un tableau des itérations tiré de l’historique Git (78 commits sur la branche présentée).'),

  H1('6. Méthode et limites'),
  B('Texte extrait page par page (pdftotext) et comparé à la v4 précédente : 21 pages de texte modifiées.'),
  B('Tailles imprimées : placement réel des images lu avec pdf.js ; la police source des diagrammes de A est supposée par défaut (13 à 14 px), comme dans l’audit précédent, et recoupée par la lecture à l’écran.'),
  B('Faits contrôlés dans le code de integration-presentation (git show et git grep). Non vérifié : l’exécution des 611 tests, l’IDE Antigravity, les logos officiels.'),
  B('Cet audit est fait par l’assistant qui a rédigé l’autre version du rapport : les constats de la section 3 sont tous rattachés à une page ou à une ligne de code pour pouvoir être contestés.'),
]

;(async () => {
  const out1 = process.argv[2], out2 = process.argv[3]
  await build(c1, out1)
  await build(c2, out2)
})()
