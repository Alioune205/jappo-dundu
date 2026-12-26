import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COVER_MS, LIFT_MS, coverScreen, liftVeil } from '@/lib/entrance'
import { CountUp } from './CountUp'

describe('CountUp', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  })
  afterEach(() => {
    act(() => {
      liftVeil()
      vi.advanceTimersByTime(LIFT_MS)
    })
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('attend que le voile de connexion soit parti pour défiler', () => {
    act(() => {
      void coverScreen()
      vi.advanceTimersByTime(COVER_MS)
    })
    render(<CountUp value={181} />)
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByText('0')).toBeInTheDocument()

    act(() => {
      liftVeil()
      vi.advanceTimersByTime(LIFT_MS)
    })
    expect(screen.getByText('0')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByText('181')).toBeInTheDocument()
  })

  it("défile dès l'affichage quand rien ne cache l'écran", () => {
    render(<CountUp value={42} />)
    act(() => vi.advanceTimersByTime(700))
    const midway = Number(document.querySelector('.num')?.textContent)
    expect(midway).toBeGreaterThan(0)
    expect(midway).toBeLessThan(42)
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByText('42')).toBeInTheDocument()
  })
})
