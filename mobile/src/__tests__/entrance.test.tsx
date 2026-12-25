import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Entrance } from '@/features/entrance/Entrance'
import { landing } from '@/features/entrance/landing'
import {
  BEAT,
  BEAT_RING_MS,
  beatScale,
  dropAt,
  END,
  glide,
  handAt,
  letterAt,
  mottoAt,
  personAt,
  pulseAt,
  rippleAt,
  SPLASHES,
  splashAt,
  tick,
} from '@/features/entrance/timeline'
import { onboardingLayout } from '@/features/onboarding/layout'

describe('animation d’entrée : partition', () => {
  it('à la fin, chaque pièce est exactement à sa place : l’image est le logo', () => {
    for (const falling of [true, false]) {
      const drop = dropAt(END, falling)
      expect(drop.fall).toBe(1)
      expect(drop.rise).toBeCloseTo(1)
      expect(drop.wind).toBeCloseTo(0)
      expect(drop.scaleX).toBeCloseTo(1)
      expect(drop.scaleY).toBeCloseTo(1)
    }
    expect(personAt(END, 0)).toEqual({ place: 1, opacity: 1 })
    expect(personAt(END, 70)).toEqual({ place: 1, opacity: 1 })
    expect(handAt(END)).toEqual({ place: 1, opacity: 1 })
    expect(pulseAt(END)).toBe(1)
    expect(beatScale(END - BEAT)).toBeCloseTo(1)
    expect(letterAt(END, 9)).toBe(1)
    expect(mottoAt(END, 2)).toBe(1)
    SPLASHES.forEach((_, i) => expect(splashAt(END, i).opacity).toBe(0))
    expect(rippleAt(END, 880, 1500, 0.04).opacity).toBe(0)
    expect(rippleAt(END, BEAT, BEAT_RING_MS, 0.5).opacity).toBe(0)
  })

  it('au départ, seule la goutte existe ; sur le téléphone elle prolonge l’écran de démarrage', () => {
    expect(personAt(0, 0).opacity).toBe(0)
    expect(handAt(0).opacity).toBe(0)
    expect(pulseAt(0)).toBe(0)
    expect(letterAt(0, 0)).toBe(0)
    expect(dropAt(0, true).fall).toBe(0)
    const still = dropAt(0, false)
    expect(still.fall).toBe(1)
    expect(still.wind).toBeCloseTo(0)
    expect(still.rise).toBeCloseTo(0)
    expect(still.scaleX).toBe(1)
    expect(still.scaleY).toBe(1)
  })

  it('le vol vers l’écran part de rien et arrive pile', () => {
    expect(glide(0)).toBe(0)
    expect(glide(1)).toBe(1)
    expect(glide(0.5)).toBeGreaterThan(0.7)
  })

  it('un téléphone qui rame ralentit l’animation, il n’en saute aucun morceau', () => {
    expect(tick(null)).toBe(16)
    expect(tick(16.7)).toBeCloseTo(16.7)
    expect(tick(1500)).toBeLessThan(40)
  })
})

describe('animation d’entrée : atterrissage', () => {
  const insets = { top: 24, bottom: 0 }
  const at = (pathname: string) => landing(pathname, 390, 844, insets)

  it('le logo ou la goutte rejoint la marque de l’écran ouvert', () => {
    expect(at('/home')).toMatchObject({ piece: 'logo', mark: { size: 30, centerX: 43, centerY: 59 } })
    expect(at('/onboarding')).toMatchObject({ piece: 'drop', mark: { centerX: onboardingLayout(390, 844, insets).mark.centerX } })
    // Connexion : la marque est centrée, sur la ligne des boutons ronds.
    expect(at('/login')).toMatchObject({ piece: 'drop', melts: true, mark: { centerY: 50.5 } })
  })

  it('ailleurs, simple fondu', () => {
    expect(at('/assistant').piece).toBe('none')
  })
})

describe('animation d’entrée : démarrage', () => {
  const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }
  beforeEach(() => jest.useFakeTimers())
  afterEach(async () => {
    await cleanup()
    jest.useRealTimers()
  })

  it('images jamais prêtes : l’écran de démarrage est quand même relâché', async () => {
    const onReady = jest.fn()
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <Entrance pathname={null} onReady={onReady} onSettled={jest.fn()} onDone={jest.fn()} />
      </SafeAreaProvider>
    )
    expect(screen.getByLabelText('Jappo Dundu')).toBeTruthy()
    expect(onReady).not.toHaveBeenCalled()
    await act(async () => {
      jest.advanceTimersByTime(1000)
    })
    expect(onReady).toHaveBeenCalledTimes(1)
  })
})
