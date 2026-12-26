import React, { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '@/components/dash/useReducedMotion'
import { emblemPainter } from './emblemPainter'

interface JappoEmblemProps {
  className?: string
  /** L'IA cherche ou parle : les vagues s'agitent et la goutte respire. */
  lively?: boolean
  /** Image fixe (illustrations). */
  still?: boolean
}

/** Écart entre deux images : 30 par seconde au repos, tout ce que l'écran donne sinon. */
const CALM_FRAME_MS = 32
/** Instant de l'image fixe : l'animation part du même dessin, sans saut. */
const STILL_TIME = 9

/**
 * Emblème de Jappo IA : la goutte du logo, traversée de vagues bleu nuit et
 * rouges. L'image fixe s'affiche tout de suite ; l'animation la remplace dès
 * que la carte graphique est prête, et jamais si les animations sont réduites.
 */
export const JappoEmblem: React.FC<JappoEmblemProps> = ({ className = 'h-6 w-6', lively = false, still = false }) => {
  const reduced = useReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const livelyRef = useRef(lively)
  const [painted, setPainted] = useState(false)
  const animated = !reduced && !still

  useEffect(() => {
    livelyRef.current = lively
  }, [lively])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!animated || !canvas) return
    const paint = emblemPainter()
    if (!paint) return
    const side = Math.round(canvas.clientWidth * Math.min(3, Math.max(2, window.devicePixelRatio || 1)))
    if (side === 0) return
    canvas.width = canvas.height = side

    let time = STILL_TIME
    let speed = 0.9
    let last = performance.now()
    let frame = 0
    const draw = (now: number) => {
      const elapsed = now - last
      if (livelyRef.current || elapsed >= CALM_FRAME_MS) {
        last = now
        // La vitesse change en douceur ; un onglet resté caché ne fait pas de bond.
        speed += ((livelyRef.current ? 4.2 : 0.9) - speed) * Math.min(1, elapsed / 350)
        time += (Math.min(elapsed, 100) / 1000) * speed
        if (!paint(canvas, time)) {
          setPainted(false)
          return
        }
        setPainted(true)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [animated])

  return (
    <span className={`ai-emblem relative inline-block shrink-0 ${className}`} data-lively={lively || undefined} aria-hidden="true">
      <img
        src="/images/jappo-ia.webp"
        alt=""
        draggable={false}
        className={`absolute inset-0 h-full w-full ${animated && painted ? 'opacity-0' : ''}`}
      />
      {animated && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />}
    </span>
  )
}
