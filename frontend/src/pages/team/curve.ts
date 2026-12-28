/** Géométrie de la courbe d'utilisation (fonctions pures, sans DOM). */

export interface Point {
  x: number
  y: number
}

/** Courbe monotone : elle passe par chaque point et ne dépasse jamais les vraies valeurs. */
export function smoothPath(points: Point[]): string {
  const n = points.length
  if (n < 3) return points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('')
  const slope = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x))
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0]
    if (i === n - 1) return slope[n - 2]
    const [a, b] = [slope[i - 1], slope[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  let path = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const [p, q] = [points[i], points[i + 1]]
    const third = (q.x - p.x) / 3
    path +=
      `C${(p.x + third).toFixed(1)} ${(p.y + tangent[i] * third).toFixed(1)}` +
      ` ${(q.x - third).toFixed(1)} ${(q.y - tangent[i + 1] * third).toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`
  }
  return path
}

/** Valeur interpolée d'une liste à la fraction `t` (0 : début, 1 : fin). */
export function sample(values: number[], t: number): number {
  if (values.length < 2) return values[0] ?? 0
  const at = Math.min(1, Math.max(0, t)) * (values.length - 1)
  const i = Math.min(values.length - 2, Math.floor(at))
  return values[i] + (values[i + 1] - values[i]) * (at - i)
}

/** Pas entier et rond d'un axe à deux graduations qui contient `max`. */
export function axisStep(max: number): number {
  const top = Math.max(1, max)
  const scale = 10 ** Math.floor(Math.log10(top / 2))
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map((k) => k * scale)
  return Math.max(1, steps.find((step) => step * 2 >= top && Number.isInteger(step)) ?? top)
}

export interface BubbleSpace {
  target: Point
  width: number
  height: number
  unit: number
  left: number
  right: number
  bottom: number
  /** Hauteur de la courbe à l'abscisse `x`. */
  curveAt: (x: number) => number
}

/** Place de la bulle la plus proche du point : jamais sur lui, et sur la courbe seulement faute de mieux. */
export function placeBubble({ target, width, height, unit, left, right, bottom, curveAt }: BubbleSpace): Point {
  let best = { price: Infinity, x: target.x, y: target.y }
  for (const side of [-1, 1, 0]) {
    for (let gap = 0.5; gap < 11; gap += 0.5) {
      const heights = side
        ? [target.y - height / 2, unit * 0.2, target.y - height - unit, target.y + unit, target.y + 3 * unit]
        : [target.y + gap * unit, target.y - height - gap * unit]
      for (const wanted of heights) {
        const x = side < 0 ? target.x - width - gap * unit : side ? target.x + gap * unit : target.x - width / 2
        const y = Math.min(bottom - height - 0.3 * unit, Math.max(0.2 * unit, wanted))
        if (x < 0.6 * unit || x + width > right + 0.4 * unit) continue
        let covered = 0
        for (let q = 0; q <= 10; q++) {
          const at = x + (width * q) / 10
          const line = curveAt(at)
          if (at >= left && line > y - unit / 2 && line < y + height + unit / 2) covered++
        }
        const hidesPoint =
          x < target.x + unit / 2 && x + width > target.x - unit / 2 && y < target.y + unit / 2 && y + height > target.y - unit / 2
        const away = Math.abs(target.y - y - height / 2)
        const reach = side ? Math.hypot(side < 0 ? target.x - x - width : x - target.x, away) : away + 2 * unit
        // Collée au point (moins d'une unité) : seulement quand la place manque.
        const price = (hidesPoint ? 1e6 : 0) + covered * 1e4 + reach + (side > 0 ? unit / 2 : 0) + (gap < 1 ? 4 * unit : 0)
        if (price < best.price) best = { price, x, y }
      }
    }
  }
  return { x: best.x, y: best.y }
}
