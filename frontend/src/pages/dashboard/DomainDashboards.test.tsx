import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { bloodRequest } from '@/test/fixtures'
import { Dashboard } from '../Dashboard'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
const auth = vi.hoisted(() => ({ roles: ['blood_manager'] as string[] }))
const home = vi.hoisted(() => ({
  id: 4,
  name: 'CNTS',
  facility_type: 'blood_bank' as string,
  region: 'dakar',
  region_display: 'Dakar',
  latitude: 14.69,
  longitude: -17.44,
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { facility: home }, roles: auth.roles }) }))
vi.mock('@/context/RealtimeContext', () => ({ useRealtime: () => ({ subscribe: () => () => {} }) }))

const stock = (blood_group: string, units_available: number) => ({
  id: units_available,
  center_name: 'CNTS Dakar',
  region: 'dakar',
  blood_group,
  date: '2026-10-05',
  units_available,
  source: 'synthetic',
})
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

const RESPONSES: Record<string, (params?: Record<string, unknown>) => unknown> = {
  '/api/sang/requests/': () => ({
    results: [
      bloodRequest({ id: 1, urgency: 'critical', units_needed: 4, units_collected: 1, units_remaining: 3, response_counts: { accepted: 2, declined: 0, donated: 1 } }),
      bloodRequest({ id: 2, urgency: 'urgent', blood_group: 'A+', units_remaining: 2, response_counts: null }),
    ],
  }),
  '/api/ml/stocks/': () => ({ results: [stock('O-', 6), stock('O-', 4), stock('AB+', 30)] }),
  '/api/ml/predictions/': (params) => ({
    results:
      params?.risk_level === 'CRITICAL'
        ? [{ id: 9, blood_group: 'O-', center_name: 'CNTS Dakar', prediction_date: tomorrow, risk_level: 'CRITICAL', days_of_supply: 0.8 }]
        : [],
  }),
  '/api/lits/capacities/summary/': () => [],
  '/api/ml/predictions/summary/': () => [],
}

describe('Tableaux de bord par domaine', () => {
  beforeEach(() => {
    api.get.mockReset()
    home.name = 'CNTS'
    home.facility_type = 'blood_bank'
    api.get.mockImplementation(async (path: string, params?: Record<string, unknown>) => RESPONSES[path]?.(params))
  })

  it('administrateur du sang : demandes, stock par groupe et pénurie prévue', async () => {
    auth.roles = ['blood_manager']
    renderWithProviders(<Dashboard />)
    // Pénurie prévue : portée par l'indicateur « Groupes critiques » (O− critique à 7 jours).
    expect(await screen.findByText('Critique : O−')).toBeInTheDocument()
    // Stock régional : somme des centres pour un même groupe (6 + 4).
    expect(await screen.findByLabelText(/^O− : 10 poches/)).toBeInTheDocument()
    // Aucun relevé pour B+ : jamais présenté comme un stock stable.
    expect(screen.getByLabelText(/^B\+ : Pas de relevé/)).toBeInTheDocument()
    expect(screen.getByText(/données simulées/)).toBeInTheDocument()
    // Un centre de transfusion suit toute sa région.
    expect(screen.getByText(/poches dans la région/)).toBeInTheDocument()
    // 3 + 2 poches manquantes, 2 donneurs en route.
    // La tuile « Poches manquantes » est la carte d'encre mise en avant.
    const tile = screen.getByText('Poches manquantes').closest('.ink-card') as HTMLElement
    expect(within(tile).getByText('5')).toBeInTheDocument()
    // Toutes les pages : le total régional ne s'arrête pas aux 50 premières lignes.
    expect(api.get).toHaveBeenCalledWith(
      '/api/ml/stocks/',
      { region: 'dakar', days: 30, latest: true, page_size: 500 },
      undefined
    )
    expect(api.get).not.toHaveBeenCalledWith('/api/lits/capacities/summary/', expect.anything())
    // La demande la plus urgente est à traiter en premier ; la liste complète vit dans le module Sang.
    const urgent = screen.getByRole('region', { name: 'À traiter maintenant' })
    expect(within(urgent).getByText('Demande vitale')).toBeInTheDocument()
    expect(within(urgent).getByText('3 poches')).toBeInTheDocument()
    expect(within(urgent).getByText('1 autre point')).toBeInTheDocument()
  })

  it('administrateur du sang d’un hôpital : réserves de l’établissement, pas de la région', async () => {
    auth.roles = ['blood_manager']
    home.name = 'Hôpital Principal de Dakar'
    home.facility_type = 'hospital'
    renderWithProviders(<Dashboard />)
    expect(await screen.findByText(/poches dans l’établissement/)).toBeInTheDocument()
    expect(screen.getByText(/pénuries prévues de votre établissement/)).toBeInTheDocument()
    expect(screen.queryByText(/poches dans la région/)).not.toBeInTheDocument()
  })

  it('un compte multi-domaines garde la vue réseau', async () => {
    auth.roles = ['blood_manager', 'bed_manager']
    renderWithProviders(<Dashboard />)
    // Rattaché à un établissement, il garde la vue réseau (et non la vue d'un seul domaine).
    expect(await screen.findByRole('heading', { level: 1, name: 'CNTS' })).toBeInTheDocument()
    expect(await screen.findByText(/sur tout le réseau/)).toBeInTheDocument()
    expect(screen.queryByText(/poches dans la région/)).not.toBeInTheDocument()
  })
})
