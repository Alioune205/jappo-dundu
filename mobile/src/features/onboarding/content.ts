/**
 * Contenu de l'onboarding : trois affiches (l'appel, le don, le merci).
 *
 * Chaque photo existe en deux couches alignées au pixel près : la photo
 * entière, et la personne détourée (haut de l'image seulement). Le grand
 * titre se glisse entre les deux : il passe derrière la tête de la personne.
 */
import type { ImageSourcePropType } from 'react-native'

export type SlideKey = 'call' | 'donate' | 'thanks'

export interface Slide {
  key: SlideKey
  /** Photo entière (fond). */
  photo: ImageSourcePropType
  /** Personne détourée : le haut de la photo, sur fond transparent. */
  cutout: ImageSourcePropType
  title: string
  body: string
}

/** Taille des photos sources (toutes identiques). */
export const PHOTO = { width: 941, height: 1672 } as const

/** Le détourage couvre le haut de la photo, jusqu'à cette fraction de sa hauteur. */
export const CUTOUT_FRACTION = 0.5

/**
 * Bas des lettres du titre, en fraction de la hauteur de la photo : placé
 * sous le haut de la tête pour que la personne passe devant le titre.
 */
export const TITLE_BASELINE: Record<SlideKey, number> = {
  call: 0.3,
  donate: 0.3,
  thanks: 0.29,
}

export const SLIDES: readonly Slide[] = [
  {
    key: 'call',
    photo: require('../../../assets/onboarding/call.webp'),
    cutout: require('../../../assets/onboarding/call-cutout.webp'),
    title: 'L’APPEL',
    body: 'Soyez prévenu quand votre groupe sanguin est recherché.',
  },
  {
    key: 'donate',
    photo: require('../../../assets/onboarding/donate.webp'),
    cutout: require('../../../assets/onboarding/donate-cutout.webp'),
    title: 'LE DON',
    body: 'Choisissez une collecte près de vous.',
  },
  {
    key: 'thanks',
    photo: require('../../../assets/onboarding/thanks.webp'),
    cutout: require('../../../assets/onboarding/thanks-cutout.webp'),
    title: 'LE MERCI',
    body: 'Chaque don compte. Retrouvez les vôtres dans votre carnet.',
  },
] as const
