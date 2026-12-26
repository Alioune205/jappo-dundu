/**
 * Passage de la page de connexion à l'interface.
 *
 * La connexion est un plein écran bordeaux, le tableau de bord est clair :
 * enchaînés tels quels, l'œil reçoit un flash, puis voit les chiffres surgir
 * un à un. Un voile bordeaux (EntranceVeil, monté au-dessus du routeur) fait
 * donc le lien :
 *
 * 1. `cover`  : la connexion réussit, le panneau glisse et recouvre la photo ;
 * 2. `hold`   : dessous, le tableau de bord se monte et charge ses données ;
 * 3. `lift`   : tout est prêt, le voile se referme pendant que l'interface
 *               arrive en cascade (AppLayout, `data-entrance` dans index.css) ;
 * 4. `off`    : le voile est parti, les chiffres, barres et jauges s'animent
 *               (useRevealed). Avant, personne ne les verrait.
 *
 * L'arrivée ne se joue qu'une fois par connexion ; les changements de module
 * gardent l'entrée de page habituelle, plus discrète.
 */
import { useSyncExternalStore } from 'react'

export type VeilPhase = 'off' | 'cover' | 'hold' | 'lift'

/** Durées partagées avec index.css (.entrance-veil). */
export const COVER_MS = 700
export const LIFT_MS = 850
/** Le voile reste au moins ce temps sur le tableau de bord monté… */
export const HOLD_MIN_MS = 500
/** … et jamais plus longtemps, même si une donnée tarde. */
export const HOLD_MAX_MS = 2600
/** Secours : le voile ne reste jamais à l'écran si l'interface ne s'ouvre pas. */
const FAILSAFE_MS = 7000

let phase: VeilPhase = 'off'
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function setPhase(next: VeilPhase) {
  phase = next
  listeners.forEach((listener) => listener())
}

function after(ms: number, action: () => void) {
  clearTimeout(timer)
  timer = setTimeout(action, ms)
}

/** Recouvre l'écran ; la promesse se résout une fois la connexion entièrement masquée. */
export function coverScreen(): Promise<void> {
  setPhase('cover')
  return new Promise((resolve) => {
    after(COVER_MS, () => {
      setPhase('hold')
      after(FAILSAFE_MS, liftVeil)
      resolve()
    })
  })
}

/** Dissipe le voile (sans effet s'il n'est pas là). */
export function liftVeil() {
  if (phase === 'off' || phase === 'lift') return
  setPhase('lift')
  after(LIFT_MS, () => setPhase('off'))
}

/** Vrai juste après la connexion : l'interface doit jouer son arrivée. */
export const isVeiled = () => phase === 'cover' || phase === 'hold'

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useVeilPhase = () => useSyncExternalStore(subscribe, () => phase)

/** Vrai quand plus rien ne cache l'écran : un chiffre peut se mettre à défiler. */
export const useRevealed = () => useSyncExternalStore(subscribe, () => phase === 'off')
