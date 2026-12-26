import React, { useEffect, useRef, useState } from 'react'
import { useRevealed } from '@/lib/entrance'
import { formatNumber } from '@/lib/format'
import { useReducedMotion } from './useReducedMotion'

interface CountUpProps {
  value: number
  format?: (value: number) => string
  /** Durée du défilement d'une mise à jour, en millisecondes. */
  duration?: number
  className?: string
}

/** Premier affichage : le temps que la carte soit posée, puis un défilement qu'on peut suivre. */
const FIRST_DELAY_MS = 260
const FIRST_DURATION_MS = 1500

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3

/**
 * Chiffre qui défile jusqu'à sa valeur : à l'arrivée sur l'écran (jamais sous
 * le voile de connexion, où personne ne le verrait), puis à
 * chaque mise à jour temps réel (il part alors de l'ancienne valeur et
 * « tombe » à sa place). Sans animation, la valeur finale s'affiche telle quelle.
 */
export const CountUp: React.FC<CountUpProps> = ({ value, format = formatNumber, duration = 900, className = '' }) => {
  const reduced = useReducedMotion()
  const revealed = useRevealed()
  const [shown, setShown] = useState(0)
  const current = useRef(0)
  const started = useRef(false)

  // Une valeur qui change après le premier rendu « tombe » à sa place.
  const [previous, setPrevious] = useState(value)
  const [ticks, setTicks] = useState(0)
  if (previous !== value) {
    setPrevious(value)
    setTicks((t) => t + 1)
  }

  useEffect(() => {
    if (reduced || !revealed) return
    const from = current.current
    if (from === value) return
    const first = !started.current
    const start = performance.now() + (first ? FIRST_DELAY_MS : 0)
    const length = first ? FIRST_DURATION_MS : duration
    let frame = 0
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / length))
      if (progress > 0) started.current = true
      const next = from + (value - from) * easeOutCubic(progress)
      current.current = progress < 1 ? next : value
      setShown(current.current)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, reduced, revealed, duration])

  const display = reduced ? value : Number.isInteger(value) ? Math.round(shown) : shown
  return (
    <span key={ticks} className={`num ${ticks > 0 && !reduced ? 'value-tick inline-block' : ''} ${className}`}>
      {format(display)}
    </span>
  )
}
