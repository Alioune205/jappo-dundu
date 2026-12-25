import { heroLayout } from '@/features/auth/account/theme'
import { onboardingLayout } from '@/features/onboarding/layout'

export interface Landing {
  /** Ce qui rejoint l'écran : le logo entier, la goutte seule, ou rien (fondu). */
  piece: 'logo' | 'drop' | 'none'
  mark: { size: number; centerX: number; centerY: number }
  /** L'écran a sa propre goutte, d'une autre couleur : celle de l'animation s'y fond. */
  melts?: boolean
}

/** La goutte de l'onboarding occupe 20,8 des 24 unités de son icône. */
const ONBOARDING_DROP = 20.8 / 24
/** Goutte blanche de la connexion (AccountHero) : hauteur, et écart au centre de l'écran (la marque est centrée). */
const LOGIN_DROP = { height: 24.1, offsetX: -74.4, offsetY: 0.5 }

/**
 * Où se pose le logo à la fin de l'animation d'entrée : sur la marque de
 * l'écran ouvert, au point près. À revoir si l'un de ces en-têtes change :
 * accueil ((tabs)/home.tsx), connexion (auth/account/AccountHero.tsx), onboarding (layout.ts).
 */
export function landing(pathname: string, width: number, height: number, insets: { top: number; bottom: number }): Landing {
  if (pathname === '/home') return { piece: 'logo', mark: { size: 30, centerX: 28 + 15, centerY: insets.top + 12 + 23 } }
  if (pathname === '/login') {
    const { barCenter } = heroLayout(width, insets.top)
    return {
      piece: 'drop',
      mark: { size: LOGIN_DROP.height, centerX: width / 2 + LOGIN_DROP.offsetX, centerY: barCenter + LOGIN_DROP.offsetY },
      melts: true,
    }
  }
  if (pathname === '/onboarding') {
    const { size, centerX, centerY } = onboardingLayout(width, height, insets).mark
    return { piece: 'drop', mark: { size: size * ONBOARDING_DROP, centerX, centerY } }
  }
  return { piece: 'none', mark: { size: 0, centerX: 0, centerY: 0 } }
}
