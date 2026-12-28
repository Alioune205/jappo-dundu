import { describe, expect, it } from 'vitest'
import { axisStep, placeBubble, sample, smoothPath } from './curve'
import { highlight, shortFacilityName } from './figures'

describe('courbe d’utilisation', () => {
  it('choisit un axe rond et entier qui contient le maximum', () => {
    expect([0, 1, 6, 28, 150, 278].map(axisStep)).toEqual([1, 1, 3, 15, 75, 150])
    for (let max = 0; max < 3000; max += 7) {
      expect(axisStep(max) * 2).toBeGreaterThanOrEqual(max)
      expect(Number.isInteger(axisStep(max))).toBe(true)
    }
  })

  it('ne dépasse jamais les vraies valeurs', () => {
    const points = [0, 90, 90, 0, 40].map((y, i) => ({ x: i * 10, y }))
    const heights = [...smoothPath(points).matchAll(/[\d.-]+ ([\d.-]+)/g)].map((match) => Number(match[1]))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...heights)).toBeLessThanOrEqual(90)
  })

  it('interpole entre deux points et reste dans la liste', () => {
    expect([sample([0, 10], 0.5), sample([0, 10], 2), sample([4], 0.3), sample([], 0.3)]).toEqual([5, 10, 4, 0])
  })

  it('pose la bulle à côté du point, sans couvrir la courbe ni sortir', () => {
    const space = { target: { x: 500, y: 20 }, width: 150, height: 70, unit: 16, left: 60, right: 505, bottom: 200 }
    const bubble = placeBubble({ ...space, curveAt: (x) => (x > 480 ? 20 : 195) })
    expect(bubble.x).toBeGreaterThan(0)
    expect(bubble.x + 150).toBeLessThan(500)
    expect(bubble.y + 70).toBeLessThan(195)
  })

  it('ne cache jamais le point, même au milieu d’un écran de téléphone', () => {
    const space = { width: 182, height: 70, unit: 14, left: 59, right: 343, bottom: 165 }
    for (let x = 59; x <= 343; x += 4) {
      for (const y of [16, 60, 110, 165]) {
        const bubble = placeBubble({ ...space, target: { x, y }, curveAt: (at) => Math.min(165, y + Math.abs(at - x) * 5) })
        const hidden = bubble.x < x && bubble.x + 182 > x && bubble.y < y && bubble.y + 70 > y
        expect(hidden, `point ${x}, ${y}`).toBe(false)
        expect(bubble.x).toBeGreaterThanOrEqual(0)
        expect(bubble.x + 182).toBeLessThanOrEqual(366)
      }
    }
  })

  it('met en avant le pic, ou le dernier point d’un cumul', () => {
    const points = [1, 9, 3].map((total) => ({ tick: '', label: '', total, parts: [total, 0] as [number, number] }))
    expect(highlight({ points })).toBe(1)
    expect(highlight({ points, cumulative: true })).toBe(2)
  })

  it('raccourcit le nom des établissements', () => {
    expect(
      ['Centre National de Transfusion Sanguine (CNTS)', 'Centre Hospitalier Universitaire de Fann', 'Hôpital Principal de Dakar', 'Hôpital Général Idrissa Pouye', 'Hôpital Dalal Jamm'].map(shortFacilityName),
    ).toEqual(['CNTS', 'CHU de Fann', 'Hôpital Principal', 'Hôpital Idrissa Pouye', 'Hôpital Dalal Jamm'])
  })
})
