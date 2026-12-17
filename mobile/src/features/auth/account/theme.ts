/**
 * Couleurs, polices et géométrie des écrans « Mon compte » (connexion et
 * inscription), d'après la maquette de l'équipe : une affiche rouge en haut
 * (photo, grand titre derrière la personne), une feuille blanche en dessous.
 *
 * Ces écrans gardent leurs couleurs claires quel que soit le thème : c'est
 * une affiche, comme l'onboarding.
 */
import { ANTON } from '@/features/onboarding/layout'

export const ACCOUNT = {
  red: '#C8102E',
  redPressed: '#A30C25',
  /** Fond de l'affiche, aux couleurs du fond de la photo (haut sombre, bas plus rouge). */
  heroTop: '#470109',
  heroBottom: '#760111',
  ink: '#15171C',
  muted: '#5C6270',
  subtle: '#9298A2',
  field: '#F4F3F1',
  fieldLine: '#E7E4E0',
  track: '#E6E3DF',
  sheet: '#FFFFFF',
  canvas: '#ECE9E5',
} as const

export const LEXEND = {
  regular: 'Lexend_400Regular',
  medium: 'Lexend_500Medium',
  semibold: 'Lexend_600SemiBold',
} as const

/**
 * Photo de l'affiche (assets/auth/hero.webp) : la photo de « L'APPEL »,
 * prolongée à gauche de 560 px par la couleur de son fond, pour que le
 * titre se pose sur un rouge continu.
 */
export const HERO_IMAGE = { width: 1501, height: 1200, photoLeft: 560, photoWidth: 941 } as const

/** Le titre de l'affiche est étiré en hauteur, un peu moins que sur l'onboarding. */
const STRETCH = 1.08

export interface HeroLayout {
  /** Hauteur de l'affiche jusqu'au haut de la feuille blanche. */
  height: number
  /** Centre vertical de la barre du haut (retour, marque, aide). */
  barCenter: number
  image: { left: number; top: number; width: number; height: number }
  title: { left: number; fontSize: number; stretch: number; baselines: [number, number] }
}

/**
 * Mesures relevées sur la maquette, en fraction de la largeur d'écran W :
 * barre du haut à 0,089 W, photo large de 0,64 W et posée à 0,375 W du
 * bord gauche, titre en Anton de 0,1185 W, lignes de base à 0,46 W et
 * 0,576 W, feuille blanche à 0,64 W. Sur un téléphone, tout descend sous
 * la barre d'état.
 */
export function heroLayout(width: number, insetTop: number): HeroLayout {
  const W = width
  // Web ou écran sans encoche : un peu d'air au-dessus des boutons ronds.
  insetTop = Math.max(insetTop, 14)
  const shift = insetTop + 26 - 0.089 * W
  const scale = (0.64 * W) / HERO_IMAGE.photoWidth
  const image = {
    left: 0.375 * W - HERO_IMAGE.photoLeft * scale,
    top: shift - 0.127 * W,
    width: HERO_IMAGE.width * scale,
    height: HERO_IMAGE.height * scale,
  }
  return {
    height: Math.round(shift + 0.64 * W),
    barCenter: insetTop + 26,
    image,
    title: {
      left: 0.062 * W,
      fontSize: Math.round(0.1185 * W),
      stretch: STRETCH,
      baselines: [shift + 0.46 * W, shift + 0.576 * W],
    },
  }
}

/**
 * Haut de la boîte d'une ligne de titre pour que le bas des lettres tombe
 * sur `baseline`. Sans `lineHeight`, la boîte mesure ascendante +
 * descendante ; l'étirement (scaleY) se fait autour de son centre.
 */
export function titleTop(baseline: number, fontSize: number, stretch: number) {
  const center = ((ANTON.ascent + ANTON.descent) * fontSize) / 2
  return baseline - center - (ANTON.ascent * fontSize - center) * stretch
}
