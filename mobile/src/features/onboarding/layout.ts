/**
 * Géométrie de l'onboarding, calculée à partir de la fenêtre et des marges
 * sûres. Partagée avec la transition du splash (src/components/SplashHandoff)
 * pour que le logo du splash atterrisse exactement sur la marque de la barre
 * du haut.
 */
import { PHOTO, type SlideKey, TITLE_BASELINE } from './content'

export interface OnboardingLayout {
  /** Bas de la barre de marque (coordonnées écran). */
  topBar: number
  /** Marque de la barre du haut : taille et centre (coordonnées écran). */
  mark: { size: number; centerX: number; centerY: number }
  /** Photo plein écran (« cover ») : position et taille affichées. */
  photo: { left: number; top: number; width: number; height: number }
  /** Grand titre : taille de police (Anton) et étirement vertical. */
  title: { fontSize: number; stretch: number }
  /** Ordonnée écran du bas des lettres du titre, pour chaque écran. */
  baseline: (key: SlideKey) => number
  /** Bas de l'écran réservé aux contrôles (marge sûre comprise). */
  controlsBottom: number
  gutter: number
}

const TOP_BAR = 52
export const GUTTER = 24
const BRAND = 24

/**
 * Métriques d'Anton (unités par em : 2048). Sans `lineHeight`, la boîte du
 * texte mesure ascendante + descendante sur iOS comme sur Android
 * (`includeFontPadding: false`), la ligne de base à l'ascendante.
 */
export const ANTON = {
  ascent: 2409 / 2048,
  descent: 674 / 2048,
  capHeight: 1760 / 2048,
  /** Largeur de « LE MERCI », le titre le plus long, en em. */
  widest: 3.378,
}
/** Lettres étirées en hauteur, comme sur l'affiche. */
const STRETCH = 1.55
/** Hauteur visible des capitales, en em, une fois étirées. */
const CAP = ANTON.capHeight * STRETCH

export function onboardingLayout(width: number, height: number, insets: { top: number; bottom: number }): OnboardingLayout {
  const topBar = insets.top + TOP_BAR

  // Photo en « cover », cadrée vers le haut (les visages) si elle déborde en hauteur.
  const scale = Math.max(width / PHOTO.width, height / PHOTO.height)
  const pw = PHOTO.width * scale
  const ph = PHOTO.height * scale
  const photo = { left: (width - pw) / 2, top: (height - ph) * 0.3, width: pw, height: ph }
  const baseline = (key: SlideKey) => photo.top + TITLE_BASELINE[key] * ph

  // Le titre le plus long remplit la largeur ; il ne doit pas toucher la marque.
  const lowest = Math.min(...(Object.keys(TITLE_BASELINE) as SlideKey[]).map(baseline))
  const fontSize = Math.floor(Math.min((width - GUTTER * 2) / ANTON.widest, (lowest - topBar - 4) / CAP))

  return {
    topBar,
    mark: { size: BRAND, centerX: GUTTER + BRAND / 2, centerY: insets.top + TOP_BAR / 2 },
    photo,
    title: { fontSize, stretch: STRETCH },
    baseline,
    controlsBottom: insets.bottom + 20,
    gutter: GUTTER,
  }
}
