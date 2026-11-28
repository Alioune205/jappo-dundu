import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRealtimeRefresh, type RefreshRule } from './useRealtimeRefresh'

type Listener = (event: string, data: Record<string, unknown>) => void
const listeners = new Map<string, Set<Listener>>()

vi.mock('@/context/RealtimeContext', () => ({
  useRealtime: () => ({
    subscribe: (event: string, listener: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return () => listeners.get(event)?.delete(listener)
    },
  }),
}))

const emit = (event: string, data: Record<string, unknown> = {}) =>
  listeners.get(event)?.forEach((listener) => listener(event, data))

function setup(rules: RefreshRule[]) {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  const Probe = () => {
    useRealtimeRefresh(rules)
    return null
  }
  const view = render(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>
  )
  return { client, invalidate, view }
}

describe('useRealtimeRefresh', () => {
  beforeEach(() => {
    listeners.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('regroupe une rafale d’événements en un seul rechargement par requête', () => {
    const { invalidate } = setup([
      { events: ['bed_capacity_updated', 'bed_capacity_saturated'], queryKeys: [['bed-capacities'], ['beds-summary']] },
    ])

    for (let i = 0; i < 25; i++) emit('bed_capacity_updated')
    emit('bed_capacity_saturated')
    expect(invalidate).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1000)
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['bed-capacities'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['beds-summary'] })
  })

  it('n’invalide que les requêtes concernées par l’événement reçu', () => {
    const { invalidate } = setup([
      { events: ['blood_request_created'], queryKeys: [['blood-requests']] },
      { events: ['prediction_update'], queryKeys: [['predictions-summary']] },
    ])
    emit('blood_request_created')
    emit('événement_inconnu')
    vi.advanceTimersByTime(1000)
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['blood-requests'] })
  })

  it('se désabonne et annule le rechargement en attente au démontage', () => {
    const { invalidate, view } = setup([{ events: ['blood_request_created'], queryKeys: [['blood-requests']] }])
    emit('blood_request_created')
    view.unmount()
    vi.advanceTimersByTime(5000)
    expect(invalidate).not.toHaveBeenCalled()
    expect(listeners.get('blood_request_created')?.size ?? 0).toBe(0)
  })
})
