import { currentOrigin, distanceKm, formatDistance, moveOrigin, subscribeOrigin } from '@/lib/location'

const FANN = { latitude: 14.6908, longitude: -17.4626 }

describe('origine commune des distances', () => {
  it('retient la première position, arrondie à environ 100 m', () => {
    const listener = jest.fn()
    const unsubscribe = subscribeOrigin(listener)
    expect(moveOrigin({ latitude: 14.69284, longitude: -17.44671 }, 0.3)).toBe(true)
    expect(currentOrigin()).toEqual({ latitude: 14.693, longitude: -17.447 })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('ignore un petit déplacement : tous les écrans gardent la même origine', () => {
    const before = currentOrigin()
    expect(moveOrigin({ latitude: 14.6935, longitude: -17.4472 }, 0.3)).toBe(false)
    expect(currentOrigin()).toBe(before)
  })

  it('change d’origine après un vrai déplacement, et prévient les écrans', () => {
    const listener = jest.fn()
    const unsubscribe = subscribeOrigin(listener)
    expect(moveOrigin({ latitude: 14.75, longitude: -17.38 }, 0.3)).toBe(true)
    expect(currentOrigin()).toEqual({ latitude: 14.75, longitude: -17.38 })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('affiche la distance à 100 m près, en virgule décimale', () => {
    expect(formatDistance(distanceKm({ latitude: 14.693, longitude: -17.447 }, FANN))).toBe('1,7 km')
    expect(formatDistance(0.04)).toBe('100 m')
    expect(formatDistance(3.84)).toBe('3,8 km')
    expect(formatDistance(null)).toBeNull()
  })
})
