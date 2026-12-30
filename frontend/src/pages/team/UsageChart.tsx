import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from '@/components/dash/useReducedMotion'
import { formatNumber } from '@/lib/format'
import { axisStep, placeBubble, sample, smoothPath, type Point } from './curve'
import { capital, highlight, plural, type Curve } from './figures'

const MORPH_MS = 750
const easeOut = (t: number) => 1 - (1 - t) ** 4

interface Size {
  width: number
  height: number
  /** Unité de la page (`--r`), en pixels. */
  unit: number
}

interface UsageChartProps {
  /** Chiffre et période affichés : un survol survit à la relecture des données, pas au changement de courbe. */
  id: string
  curve: Curve
  name: string
  /** Nom de la période d'avant : « 30 jours d'avant ». */
  before: string
  /** Détaille chaque point par groupe (donneurs, personnel). */
  split: boolean
}

/**
 * Grande courbe d'utilisation. React pose les axes et la bulle ; le tracé est
 * animé image par image, directement dans le SVG, pour rester fluide.
 */
export const UsageChart: React.FC<UsageChartProps> = ({ id, curve, name, before, split }) => {
  const reduced = useReducedMotion()
  const zone = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const area = useRef<SVGPathElement>(null)
  const dot = useRef<SVGCircleElement>(null)
  const drop = useRef<SVGLineElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size | null>(null)
  const [hover, setHover] = useState<{ id: string; index: number } | null>(null)
  const index = hover?.id === id && hover.index < curve.points.length ? hover.index : highlight(curve)
  const point = curve.points[index]

  useLayoutEffect(() => {
    const element = zone.current
    if (!element) return
    const measure = () => {
      const box = element.getBoundingClientRect()
      const page = element.closest('.tm')
      const unit = parseFloat(page ? getComputedStyle(page).fontSize : '') / 0.84 || 16
      setSize({ width: box.width, height: box.height, unit })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const plot = useMemo(() => {
    if (!size || !size.width || !size.height) return null
    const { unit, width, height } = size
    const end = width - 0.9 * unit
    const start = 4.2 * unit
    const base = height - 2.2 * unit
    const top = 1.1 * unit
    const step = axisStep(Math.max(...curve.points.map((p) => p.total), ...(curve.previous ?? [])))
    const y = (value: number) => base - ((base - top) * value) / (2 * step)
    const last = curve.points.length - 1
    const x = (i: number) => start + ((end - start) * i) / Math.max(1, last)
    // Assez d'espace entre deux dates ; la dernière est toujours écrite.
    const every = Math.max(1, Math.ceil(curve.points.length / Math.max(3, Math.floor((end - start) / (5 * unit)))))
    return {
      start,
      end,
      base,
      unit,
      width,
      x,
      ys: curve.points.map((p) => y(p.total)),
      before: curve.previous && smoothPath(curve.previous.map((value, i) => ({ x: x(i), y: y(value) }))),
      grid: [0, 1, 2].map((k) => ({ value: k * step, y: y(k * step) })),
      ticks: curve.points.flatMap((p, i) => ((last - i) % every === 0 ? [{ text: p.tick, x: x(i), edge: i === last ? 'end' : i ? 'middle' : 'start' }] : [])),
    }
  }, [curve, size])

  const motion = useRef({ from: [] as number[], ys: [] as number[], since: 0, frame: 0, x: null as number | null, at: null as Point | null })
  const goal = useRef({ index: 0, spot: { x: 0, y: 0 } })

  const draw = useCallback(
    function step(now: number) {
      const state = motion.current
      state.frame = 0
      if (!plot || !line.current || !area.current || !dot.current || !drop.current || !bubble.current) return
      const progress = reduced ? 1 : Math.min(1, Math.max(0, (now - state.since) / MORPH_MS))
      state.ys = plot.ys.map((y, i) => state.from[i] + (y - state.from[i]) * easeOut(progress))
      const path = smoothPath(state.ys.map((y, i) => ({ x: plot.x(i), y })))
      line.current.setAttribute('d', path)
      area.current.setAttribute('d', `${path}L${plot.x(state.ys.length - 1)} ${plot.base}L${plot.start} ${plot.base}Z`)

      const follow = (from: number | undefined, to: number) => (reduced || from === undefined || Math.abs(to - from) < 0.4 ? to : from + (to - from) * 0.24)
      const { index: target, spot } = goal.current
      const wanted = plot.x(target)
      const x = follow(state.x ?? undefined, wanted)
      const y = x === wanted ? state.ys[target] : sample(state.ys, (x - plot.start) / (plot.end - plot.start))
      const at = { x: follow(state.at?.x, spot.x), y: follow(state.at?.y, spot.y) }
      state.x = x
      state.at = at
      for (const [key, value] of Object.entries({ cx: x, cy: y, r: 0.36 * plot.unit })) dot.current.setAttribute(key, String(value))
      for (const [key, value] of Object.entries({ x1: x, x2: x, y1: y, y2: plot.base })) drop.current.setAttribute(key, String(value))
      bubble.current.style.transform = `translate(${at.x}px, ${at.y}px)`
      if (progress < 1 || x !== wanted || at.x !== spot.x || at.y !== spot.y) state.frame = requestAnimationFrame(step)
    },
    [plot, reduced],
  )

  // Nouvelle courbe : l'ancienne se déforme jusqu'à elle. Simple changement de taille : pas d'animation.
  const drawn = useRef<Curve | null>(null)
  useLayoutEffect(() => {
    if (!plot) return
    const state = motion.current
    const resized = drawn.current === curve
    state.from = resized
      ? plot.ys
      : plot.ys.map((_, i) => (state.ys.length ? sample(state.ys, i / Math.max(1, plot.ys.length - 1)) : plot.base))
    state.since = resized ? 0 : performance.now()
    if (resized) {
      state.x = null
      state.at = null
    }
    drawn.current = curve
  }, [plot, curve])

  useLayoutEffect(() => {
    if (!plot || !bubble.current) return
    goal.current = {
      index,
      spot: placeBubble({
        target: { x: plot.x(index), y: plot.ys[index] },
        width: bubble.current.offsetWidth,
        height: bubble.current.offsetHeight,
        unit: plot.unit,
        left: plot.start,
        right: plot.end,
        bottom: plot.base,
        curveAt: (x) => sample(plot.ys, (x - plot.start) / (plot.end - plot.start)),
      }),
    }
    const state = motion.current
    cancelAnimationFrame(state.frame)
    state.frame = requestAnimationFrame(draw)
  }, [plot, index, draw])

  useEffect(() => {
    const state = motion.current
    return () => cancelAnimationFrame(state.frame)
  }, [])

  const pick = (next: number) => setHover({ id, index: Math.min(curve.points.length - 1, Math.max(0, next)) })
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!plot) return
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left
    pick(Math.round(((x - plot.start) / (plot.end - plot.start)) * (curve.points.length - 1)))
  }
  const onKeyDown = (event: React.KeyboardEvent) => {
    const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!move) return
    event.preventDefault()
    pick(index + move)
  }

  return (
    <div
      ref={zone}
      className="tm-chart"
      role="img"
      tabIndex={0}
      aria-label={`${name}. ${curve.points.map((p) => `${p.label} : ${plural(p.total, curve.unit)}`).join(' ; ')}`}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      onKeyDown={onKeyDown}
    >
      <svg aria-hidden="true">
        <defs>
          <linearGradient id="tm-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--tm-curve)" stopOpacity=".3" />
            <stop offset="1" stopColor="var(--tm-curve)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {plot && (
          <g className="tm-grid">
            {plot.grid.map(({ value, y }) => (
              <React.Fragment key={value}>
                <line x1={plot.start} x2={plot.width} y1={y} y2={y} />
                <text x={3.5 * plot.unit} y={y + 0.28 * plot.unit} textAnchor="end">
                  {formatNumber(value)}
                </text>
              </React.Fragment>
            ))}
            {plot.ticks.map((tick) => (
              <text key={tick.x} x={tick.x} y={plot.base + 1.45 * plot.unit} textAnchor={tick.edge as 'start' | 'middle' | 'end'}>
                {tick.text}
              </text>
            ))}
          </g>
        )}
        <path ref={area} fill="url(#tm-fill)" />
        {plot?.before && <path key={id} className="tm-before" d={plot.before} />}
        <path ref={line} className="tm-curve" />
        <line ref={drop} className="tm-drop" />
        <circle ref={dot} className="tm-dot" />
      </svg>
      {point && (
        <div ref={bubble} className="tm-bubble" aria-hidden="true">
          <strong>{plural(point.total, curve.unit)}</strong>
          <span>{point.label}</span>
          {curve.previous ? (
            <span>
              {before.replace('d’avant', 'avant')} : {formatNumber(curve.previous[index])}
            </span>
          ) : (
            split && point.parts && point.total > 0 && (
              <span>
                {capital(curve.groups[0])} {formatNumber(point.parts[0])}, {curve.groups[1]} {formatNumber(point.parts[1])}
              </span>
            )
          )}
        </div>
      )}
    </div>
  )
}
