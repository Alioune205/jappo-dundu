/**
 * Choix des enregistrements wolof à lire, pour les personnes qui ne lisent pas.
 *
 * - Alerte : gravité, établissement (s'il a son enregistrement), groupe
 *   demandé, puis l'action (« appuyez sur le bouton rouge »).
 * - Aptitude : une phrase selon que le donneur peut donner ou non ; s'il y a
 *   plusieurs raisons, la plus importante, dans l'ordre du serveur
 *   (backend/sang/eligibility.py). Suit l'explication de l'encadré (règles
 *   du don, préparation, carte, centres) ; l'une des deux suffit.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import type { AudioSource } from 'expo-audio'
import type { DonorProfile, NearbyRequest } from '@/types/api'
import { WOLOF_CLIPS } from './clips'
import {
  ACTION_CLIP,
  type ClipKey,
  EXPLANATION_CLIP,
  type EligibilityClip,
  type FacilityClip,
  GROUP_CLIP,
  URGENCY_CLIP,
} from './keys'

export type Clips = Partial<Record<ClipKey, AudioSource>>

/** Minuscules sans accents, pour reconnaître un nom d'établissement. */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Établissements du pilote de Dakar dont le nom est enregistré. */
const FACILITY_PATTERNS: readonly [RegExp, FacilityClip][] = [
  [/\bfann\b/, 'hopital_fann'],
  [/hopital principal/, 'hopital_principal'],
  [/dalal jamm/, 'hopital_dalal_jamm'],
  [/idrissa pouye|grand[ -]yoff/, 'hopital_idrissa_pouye'],
  [/pikine/, 'hopital_pikine'],
  [/centre national de transfusion|\bcnts\b/, 'cnts'],
]

export function facilityClip(name: string): FacilityClip | null {
  const text = normalize(name)
  return FACILITY_PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? null
}

/** Morceaux d'une alerte, dans l'ordre de lecture. */
export function alertClips(request: Pick<NearbyRequest, 'urgency' | 'blood_group' | 'facility'>): ClipKey[] {
  const facility = facilityClip(request.facility.name)
  return [
    URGENCY_CLIP[request.urgency],
    ...(facility ? [facility] : []),
    GROUP_CLIP[request.blood_group],
    ACTION_CLIP,
  ]
}

/** Raisons du serveur (dans son ordre) → phrase à lire. */
const REASON_PATTERNS: readonly [RegExp, EligibilityClip][] = [
  [/indisponible/i, 'indisponible'],
  [/au moins \d+ ans/i, 'age_min'],
  [/âge maximal/i, 'age_max'],
  [/peser/i, 'poids'],
  [/délai/i, 'recuperation'],
  [/nombre maximal de dons/i, 'plafond_annuel'],
]

/** Phrase sur l'aptitude du donneur ; null si aucune ne convient (compte désactivé...). */
export function eligibilityClip(
  donor: Pick<DonorProfile, 'is_eligible' | 'is_available' | 'ineligibility_reasons'>
): EligibilityClip | null {
  if (donor.is_eligible) return 'peut_donner'
  if (!donor.is_available) return 'indisponible'
  for (const reason of donor.ineligibility_reasons) {
    const match = REASON_PATTERNS.find(([pattern]) => pattern.test(reason))
    if (match) return match[1]
  }
  return null
}

/**
 * Sources audio des morceaux disponibles, dans l'ordre. Vide si un morceau
 * indispensable manque : mieux vaut pas de bouton qu'un message tronqué.
 */
export function playable(keys: readonly ClipKey[], required: readonly ClipKey[], clips: Clips = WOLOF_CLIPS): AudioSource[] {
  if (required.some((key) => clips[key] == null)) return []
  return keys.flatMap((key) => (clips[key] != null ? [clips[key]] : []))
}

/** Message vocal d'une alerte : la gravité et le groupe sont indispensables. */
export function alertVoice(request: Pick<NearbyRequest, 'urgency' | 'blood_group' | 'facility'>, clips: Clips = WOLOF_CLIPS) {
  return playable(alertClips(request), [URGENCY_CLIP[request.urgency], GROUP_CLIP[request.blood_group]], clips)
}

/**
 * Message vocal de l'encadré d'aptitude : la phrase d'aptitude puis
 * l'explication, chacune si elle est enregistrée. L'explication se suffit à
 * elle-même (elle dit comment lire l'encadré) : l'une des deux suffit au bouton.
 */
export function eligibilityVoice(
  donor: Pick<DonorProfile, 'is_eligible' | 'is_available' | 'ineligibility_reasons'>,
  clips: Clips = WOLOF_CLIPS
) {
  const key = eligibilityClip(donor)
  return playable(key ? [key, EXPLANATION_CLIP] : [EXPLANATION_CLIP], [], clips)
}
