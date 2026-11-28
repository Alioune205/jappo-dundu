/**
 * Contenu de la page d'accueil publique.
 *
 * Les fonctionnalités décrites sont celles du code (modules sang et lits,
 * prévisions, temps réel, rôles). La coordination des ambulances est une
 * perspective du projet : elle n'est pas présentée comme disponible. Les informations sur le don de
 * sang viennent du Centre National de Transfusion Sanguine (cnts.gouv.sn,
 * consulté le 6 octobre 2026) : à tenir à jour avec lui.
 */

export const SOURCE = {
  name: 'Centre National de Transfusion Sanguine (CNTS)',
  url: 'https://cnts.gouv.sn',
  consulted: '6 octobre 2026',
}

export type ModuleKey = 'blood' | 'beds'

/** Les deux modules, au même niveau. */
export const MODULES: {
  key: ModuleKey
  name: string
  tagline: string
  features: string[]
}[] = [
  {
    key: 'blood',
    name: 'Jappo Sang',
    tagline: 'Le bon donneur, au bon moment.',
    features: [
      'Les hôpitaux publient leurs besoins : groupe, nombre de poches, urgence, rayon de recherche.',
      'Les donneurs compatibles les plus proches reçoivent une alerte sur leur téléphone.',
      'Réponse en un geste ; l’hôpital voit qui vient et confirme le don.',
      'Délais entre deux dons respectés automatiquement.',
    ],
  },
  {
    key: 'beds',
    name: 'Jappo Lits',
    tagline: 'Chaque lit libre, visible en temps réel.',
    features: [
      'Capacités par service : réanimation, urgences, maternité, pédiatrie…',
      'Entrées et sorties en un clic, taux d’occupation à jour.',
      'Alerte dès qu’un service vital est saturé, ou à nouveau disponible.',
      'Recherche des établissements les plus proches ayant des lits libres.',
    ],
  },
]

/** Une urgence de bout en bout : les deux modules travaillent ensemble. */
export const SCENARIO = [
  {
    module: 'beds' as ModuleKey,
    time: '00:00',
    title: 'Un hôpital cherche un lit',
    text: 'Le service est plein : le personnel voit les hôpitaux proches qui ont un lit libre dans le bon service.',
  },
  {
    module: 'beds' as ModuleKey,
    time: '00:05',
    title: 'Le lit est réservé',
    text: 'L’hôpital d’accueil bloque le lit pour le patient attendu, puis enregistre son admission en un clic.',
  },
  {
    module: 'blood' as ModuleKey,
    time: '00:20',
    title: 'Il faut du sang O−',
    text: 'L’hôpital publie une demande urgente : les donneurs compatibles les plus proches sont alertés.',
  },
]

/**
 * Groupes en tension relevés sur le site du CNTS à la date indiquée. Valeurs
 * figées (pas de flux automatique) : la page les présente comme un exemple.
 */
export const BLOOD_NEEDS = {
  updated: '30 septembre 2026',
  groups: [
    { group: 'O−', level: 'critical' as const },
    { group: 'B−', level: 'critical' as const },
    { group: 'A+', level: 'low' as const },
    { group: 'A−', level: 'low' as const },
  ],
}

/** Prévisions de pénurie : ce que le module calcule (voir backend/ml). */
export const FORECAST_POINTS = [
  {
    title: 'Stock prévu de 1 à 30 jours',
    text: 'Par centre de transfusion et par groupe sanguin, avec une fourchette basse et haute.',
  },
  {
    title: 'Un niveau de risque clair',
    text: 'Critique sous 2 jours de réserve, alerte sous 5 jours : on sait où agir en premier.',
  },
  {
    title: 'Une aide, pas une décision',
    text: 'Le modèle est entraîné sur deux ans de données simulées ; il sera ré-entraîné sur l’historique réel du CNTS.',
  },
]

/** Prochaines étapes du projet (perspectives du rapport). */
export const ROADMAP = [
  {
    title: 'Pilote à Dakar',
    text: 'Un hôpital et un centre de transfusion, pour mesurer les délais réels.',
  },
  {
    title: 'Données réelles du CNTS',
    text: 'Ré-entraîner et réévaluer le modèle de prévision sur l’historique réel.',
  },
  {
    title: 'Application sur les stores',
    text: 'Publication de l’application donneurs sur Google Play et l’App Store.',
  },
  {
    title: 'Coordination des ambulances',
    text: 'Flotte, affectation du véhicule le plus proche, suivi des missions et réservation du lit pour le patient transporté.',
  },
]

/** Équipe du projet (projet de fin d'études, ISEP Amadou Trawaré). */
export const TEAM = {
  school: 'ISEP Amadou Trawaré',
  supervisor: 'M. Serigne Diagne',
  members: [
    { name: 'Pape Alioune Sene', role: 'Chef de projet, application mobile' },
    { name: 'Ibrahima Khalilou Diallo', role: 'Backend et base de données' },
    { name: 'Serigne Mbacké Faye', role: 'Interface web' },
    {
      name: 'El Hadji Massogui Diop',
      role: 'Machine Learning, sécurité, DevOps',
    },
  ],
}

/** Chiffres du contexte, avec leur source (rapport, chapitre 1). */
export const KEY_FACTS = [
  {
    value: '136 347',
    label: 'dons de sang enregistrés en 2024',
    source: 'MSAS, 2025',
  },
  {
    value: '25 %',
    label: 'de déficit estimé par rapport aux besoins',
    source: 'MSAS, 2025',
  },
]

/** Conditions du don (CNTS) : le titre dit la règle, le détail la précise. */
export const DONOR_CONDITIONS = [
  {
    key: 'age',
    title: 'Avoir entre 18 et 60 ans',
    detail: 'Âge requis pour donner',
  },
  { key: 'weight', title: 'Peser au moins 50 kg', detail: 'Poids minimum' },
  {
    key: 'men',
    title: 'Hommes : tous les 3 mois',
    detail: '4 dons par an au plus',
  },
  {
    key: 'women',
    title: 'Femmes : tous les 4 mois',
    detail: '3 dons par an au plus',
  },
  {
    key: 'health',
    title: 'Être en bonne santé le jour du don',
    detail: 'Un entretien médical confidentiel confirme l’aptitude.',
  },
] as const

export const FAQ = [
  {
    q: 'Qu’est-ce que Jappo Dundu ?',
    a: 'Une plateforme qui relie en temps réel les donneurs de sang et les lits hospitaliers au Sénégal. « Jappo Dundu » signifie « Soigner ensemble » en wolof. C’est un prototype, développé comme projet de fin d’études à l’ISEP Amadou Trawaré.',
  },
  {
    q: 'Qui peut utiliser la plateforme ?',
    a: 'Les donneurs, avec l’application mobile ; les hôpitaux, les centres de transfusion et la supervision nationale, avec l’interface web. Chaque professionnel a un rôle qui limite ce qu’il voit à son domaine et à son établissement.',
  },
  {
    q: 'Comment mon hôpital peut-il rejoindre Jappo Dundu ?',
    a: 'L’administrateur général crée l’établissement, puis les comptes de ses administrateurs (lits ou sang).',
  },
  {
    q: 'Ma position est-elle partagée ?',
    a: 'Elle sert seulement à vous montrer les demandes des hôpitaux proches. Elle n’est jamais transmise aux hôpitaux.',
  },
  {
    q: 'Qui peut donner son sang ?',
    a: 'Les personnes de 18 à 60 ans, de 50 kg au moins, en bonne santé. Un entretien médical confidentiel confirme l’aptitude le jour du don.',
  },
  {
    q: 'Mes données personnelles sont-elles protégées ?',
    a: 'Oui. Chaque compte ne voit que son domaine, les consultations sensibles sont tracées et les donneurs ne reçoivent aucune information sur les patients. Avant tout déploiement réel, la plateforme devra être déclarée à la Commission de Protection des Données Personnelles (loi n° 2008-12).',
  },
  {
    q: 'Et les ambulances ?',
    a: 'La coordination des ambulances (flotte, affectation du véhicule le plus proche, suivi des missions) ne fait pas partie de cette version : elle est prévue dans les prochaines étapes du projet, en s’appuyant sur la recherche géographique et le temps réel déjà en place.',
  },
  {
    q: 'Jappo Dundu remplace-t-il le CNTS ?',
    a: 'Non. La plateforme facilite la mise en relation ; le prélèvement et la sécurité transfusionnelle restent assurés par le CNTS et ses centres.',
  },
]
