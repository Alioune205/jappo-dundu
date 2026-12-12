import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { capacity, facility } from '@/test/fixtures'
import { Dashboard } from '../Dashboard'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
const home = vi.hoisted(() => ({ id: 7, name: 'Hôpital Principal', latitude: 14.66, longitude: -17.43 }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { facility: home }, roles: ['bed_manager'] }),
}))
vi.mock('@/context/RealtimeContext', () => ({ useRealtime: () => ({ subscribe: () => () => {} }) }))

const mine = facility({ ...home })
const reservationsResponse = vi.hoisted(() => ({ results: [] as unknown[] }))
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
const reservation = (id: number, reference: string, expires: string) => ({
  id,
  capacity: { id: 1, category: 'surgery', category_display: 'Chirurgie' },
  reference,
  status: 'active',
  expires_at: expires,
})
const RESPONSES: Record<string, unknown> = {
  '/api/lits/capacities/': {
    results: [
      capacity({ id: 1, facility: mine, category: 'surgery', category_display: 'Chirurgie', total_beds: 10, occupied_beds: 5, available_beds: 5, occupancy_rate: 0.5 }),
      capacity({ id: 2, facility: mine, category: 'intensive_care', category_display: 'Réanimation', total_beds: 4, occupied_beds: 4, available_beds: 0, occupancy_rate: 1 }),
    ],
  },
  '/api/lits/capacities/summary/': [],
  '/api/lits/reservations/': reservationsResponse,
}

describe('Tableau de bord de l’administrateur des lits', () => {
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    api.get.mockImplementation(async (path: string) => RESPONSES[path])
    reservationsResponse.results = [reservation(1, 'Transfert de Fann', inMinutes(25))]
  })

  it('montre son établissement et signale en premier le service vital saturé', async () => {
    renderWithProviders(<Dashboard />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Hôpital Principal' })).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/api/lits/capacities/', { facility: 7, page_size: 500 }, undefined)
    const urgent = await screen.findByRole('region', { name: 'À traiter maintenant' })
    expect(await within(urgent).findByText('Service vital saturé')).toBeInTheDocument()
    expect(within(urgent).getByText('Réanimation')).toBeInTheDocument()
    expect(within(urgent).getByRole('link', { name: /Trouver un lit ailleurs/ })).toHaveAttribute('href', '/beds')
    // Un seul autre point derrière : le patient attendu (lit réservé).
    expect(within(urgent).getByText('1 autre point')).toBeInTheDocument()
    expect(screen.getByText('Patients attendus')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/api/lits/reservations/', { status: 'active', facility: 7, page_size: 500 }, undefined)
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('ambulances'), expect.anything())
  })

  it('sans service saturé, met en avant le prochain patient attendu', async () => {
    const capacities = RESPONSES['/api/lits/capacities/'] as { results: unknown[] }
    const saved = capacities.results
    capacities.results = [saved[0]]
    reservationsResponse.results = [
      reservation(2, 'Admission programmée', inMinutes(90)),
      reservation(1, 'Transfert de Fann', inMinutes(25)),
    ]
    renderWithProviders(<Dashboard />)
    const urgent = await screen.findByRole('region', { name: 'À traiter maintenant' })
    expect(await within(urgent).findByText('Patient attendu')).toBeInTheDocument()
    expect(within(urgent).getByText('Chirurgie · Transfert de Fann')).toBeInTheDocument()
    capacities.results = saved
  })

  it('laisse les admissions au module Lits : aucun bouton d’admission sur l’accueil', async () => {
    renderWithProviders(<Dashboard />)
    await screen.findByRole('region', { name: 'Occupation par service' })
    expect(screen.queryByRole('button', { name: /Admettre un patient/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Solutions de transfert')).not.toBeInTheDocument()
  })
})
