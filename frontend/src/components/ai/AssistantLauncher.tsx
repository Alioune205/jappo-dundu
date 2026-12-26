import React, { useState } from 'react'
import { JappoEmblem } from './JappoEmblem'
import { useAssistant } from './useAssistant'

/** Raccourci affiché selon le système (⌘ sur Mac). */
const SHORTCUT = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

/**
 * Bouton de Jappo IA : la goutte de l'emblème sur un rond blanc, en bas à droite, toujours
 * visible, qui ouvre l'assistant. Elle disparaît tant que la fenêtre est
 * ouverte (la fenêtre prend sa place).
 */
export const AssistantLauncher: React.FC = () => {
  const assistant = useAssistant()
  const [hovered, setHovered] = useState(false)
  if (assistant.isOpen) return null
  return (
    <button
      type="button"
      onClick={assistant.open}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      aria-haspopup="dialog"
      aria-label="Ouvrir Jappo IA (assistant)"
      title={`Jappo IA (${SHORTCUT})`}
      className="fixed bottom-4 right-4 z-40 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-white shadow-[0_10px_26px_-8px_rgb(5_36_74/0.38),0_2px_6px_rgb(5_36_74/0.12)] transition-[scale] duration-300 ease-out hover:scale-110 active:scale-95 print:hidden"
    >
      <JappoEmblem className="h-[2.625rem] w-[2.625rem]" lively={hovered} />
    </button>
  )
}
