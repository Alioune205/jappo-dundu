/**
 * Noms des enregistrements wolof (fichiers de assets/audio/wo/, sans extension).
 *
 * Une alerte se lit en morceaux : gravité, établissement, groupe, action. Les
 * textes à enregistrer sont dans assets/audio/wo/TEXTES_A_ENREGISTRER.md.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import type { BloodGroup, Urgency } from '@/types/api'

export const URGENCY_CLIP = {
  critical: 'critique',
  urgent: 'urgent',
  normal: 'normal',
} as const satisfies Record<Urgency, string>

export const GROUP_CLIP = {
  'A+': 'groupe_A_positif',
  'A-': 'groupe_A_negatif',
  'B+': 'groupe_B_positif',
  'B-': 'groupe_B_negatif',
  'AB+': 'groupe_AB_positif',
  'AB-': 'groupe_AB_negatif',
  'O+': 'groupe_O_positif',
  'O-': 'groupe_O_negatif',
} as const satisfies Record<BloodGroup, string>

export const FACILITY_CLIPS = [
  'hopital_fann',
  'hopital_principal',
  'hopital_dalal_jamm',
  'hopital_idrissa_pouye',
  'hopital_pikine',
  'cnts',
] as const

export const ACTION_CLIP = 'action'

export const ELIGIBILITY_CLIPS = [
  'peut_donner',
  'recuperation',
  'indisponible',
  'age_min',
  'age_max',
  'poids',
  'plafond_annuel',
] as const

/** Explication de l'encadré d'aptitude (règles du don, comment y aller), lue après la phrase d'aptitude. */
export const EXPLANATION_CLIP = 'explication_don'

/**
 * Assistant vocal : accueil, réponses et messages du micro (accord du
 * donneur, « pas compris », « indisponible »). L'accueil « micro » remplace
 * l'accueil simple quand le micro est disponible et que sa voix est enregistrée.
 */
export const ASSISTANT_CLIP = {
  welcome: 'assistant_accueil',
  welcomeMic: 'assistant_accueil_micro',
  consent: 'assistant_consentement',
  notUnderstood: 'assistant_pas_compris',
  unavailable: 'assistant_indisponible',
  location: 'assistant_localisation',
  itinerary: 'assistant_itineraire',
  prepare: 'assistant_preparation',
  noAlert: 'assistant_aucune_alerte',
  otherCenter: 'centre_proche_autre',
} as const

/** « Le centre le plus proche est… » pour chaque établissement dont le nom est enregistré. */
export const CENTER_CLIP = {
  hopital_fann: 'centre_proche_fann',
  hopital_principal: 'centre_proche_principal',
  hopital_dalal_jamm: 'centre_proche_dalal_jamm',
  hopital_idrissa_pouye: 'centre_proche_idrissa_pouye',
  hopital_pikine: 'centre_proche_pikine',
  cnts: 'centre_proche_cnts',
} as const satisfies Record<FacilityClip, string>

/**
 * Réponses fréquentes de l'assistant (réponse rapide) : le serveur reconnaît la
 * question par mots-clés (backend/assistant/faq.py) et nomme l'enregistrement à
 * lire, sans attendre l'IA ni une voix générée. « Hors sujet » : la phrase dite
 * quand l'IA juge que la question ne parle pas du don de sang.
 */
export const FREQUENT_CLIPS = [
  'assistant_duree',
  'assistant_douleur',
  'assistant_manger_avant',
  'assistant_apres_don',
  'assistant_fatigue',
  'assistant_quantite',
  'assistant_utilite',
  'assistant_paiement',
  'assistant_maladie_don',
  'assistant_frequence',
  'assistant_delai',
  'assistant_conditions',
  'assistant_groupe_inconnu',
  'assistant_accompagnant',
  'assistant_cnts',
  'assistant_palu',
  'assistant_medicaments',
  'assistant_enceinte',
  'assistant_allaitement',
  'assistant_jeune',
  'assistant_peur_aiguille',
  'assistant_regles',
  'assistant_tatouage',
  'assistant_tension',
  'assistant_malaise',
  'assistant_docteur',
  'assistant_alerte',
  'assistant_appeler',
  'assistant_merci',
  'assistant_salut',
  'assistant_hors_sujet',
] as const

export type FacilityClip = (typeof FACILITY_CLIPS)[number]
export type FrequentClip = (typeof FREQUENT_CLIPS)[number]
export type EligibilityClip = (typeof ELIGIBILITY_CLIPS)[number]
export type ClipKey =
  | (typeof URGENCY_CLIP)[Urgency]
  | (typeof GROUP_CLIP)[BloodGroup]
  | FacilityClip
  | typeof ACTION_CLIP
  | EligibilityClip
  | typeof EXPLANATION_CLIP
  | (typeof ASSISTANT_CLIP)[keyof typeof ASSISTANT_CLIP]
  | (typeof CENTER_CLIP)[FacilityClip]
  | FrequentClip
