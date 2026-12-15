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

export type FacilityClip = (typeof FACILITY_CLIPS)[number]
export type EligibilityClip = (typeof ELIGIBILITY_CLIPS)[number]
export type ClipKey =
  | (typeof URGENCY_CLIP)[Urgency]
  | (typeof GROUP_CLIP)[BloodGroup]
  | FacilityClip
  | typeof ACTION_CLIP
  | EligibilityClip
  | typeof EXPLANATION_CLIP
