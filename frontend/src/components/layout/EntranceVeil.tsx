import React from 'react'
import { useVeilPhase } from '@/lib/entrance'

/**
 * Voile entre la connexion et l'interface : le bordeaux de la page de
 * connexion glisse sur tout l'écran avec le nom de la plateforme, puis se
 * referme sur un tableau de bord déjà rempli (voir lib/entrance).
 */
export const EntranceVeil: React.FC = () => {
  const phase = useVeilPhase()
  if (phase === 'off') return null
  return (
    <div data-phase={phase} className="entrance-veil" role="status">
      <div className="entrance-veil-mark">
        <p className="entrance-veil-name font-editorial text-[3rem] font-medium leading-none tracking-tight sm:text-[4.5rem]">
          <span>Jappo Dundu</span>
        </p>
        <span className="entrance-veil-line" aria-hidden="true" />
        <span className="sr-only">Ouverture de votre espace…</span>
      </div>
    </div>
  )
}
