import React, { useEffect, useState } from 'react'

/** Au-delà, on dit que la recherche continue : le panneau n'est pas figé. */
const SLOW_MS = 5000
const PERIOD = 60

/** Sinusoïde de cinq périodes : décalée d'une période, elle boucle sans raccord visible. */
const wave = (amplitude: number) => {
  let d = `M0 20`
  for (let x = 0; x < PERIOD * 5; x += PERIOD) {
    d += ` C${x + 11} ${20 - amplitude} ${x + 19} ${20 - amplitude} ${x + 30} 20 S${x + 49} ${20 + amplitude} ${x + PERIOD} 20`
  }
  return d
}
const WAVES = [wave(20), wave(15), wave(9)]

/** Attente de la réponse : une ondulation, là où la réponse va s'écrire. */
export const ThinkingWave: React.FC<{ label: string }> = ({ label }) => {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div role="status" className="ai-msg flex h-14 items-center gap-4">
      <svg viewBox="0 0 180 40" className="ai-wave h-10 w-45 shrink-0" fill="none" aria-hidden="true">
        {WAVES.map((d, i) => (
          <path key={i} d={d} strokeWidth={i === 0 ? 2.5 : 1.75} strokeLinecap="round" />
        ))}
      </svg>
      <span className="text-sm text-muted">{slow ? 'Encore un instant…' : label}</span>
    </div>
  )
}
