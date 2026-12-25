import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { capacity, facility } from '@/test/fixtures'
import type { Role } from '@/types/api'
import { BedsManagement } from './BedsManagement'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
vi.mock('@/context/RealtimeContext', () => ({ useRealtime: () => ({ subscribe: () => () => {} }) }))
const auth = vi.hoisted(() => ({ current: { user: null as unknown, roles: [] as Role[], isAdmin: false } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth.current }))

const principal = facility({ id: 1, name: 'Hôpital Principal de Dakar' })
const fann = facility({ id: 2, name: 'CHU de Fann', city: 'Fann' })
const rufisque = facility({ id: 3, name: 'Hôpital de Rufisque', city: 'Rufisque' })

const CAPACITIES = [
  capacity({ id: 1, facility: principal, category: 'emergency', category_display: 'Urgences', total_beds: 10, occupied_beds: 6, reserved_beds: 1 }),
  capacity({ id: 2, facility: principal, category: 'intensive_care', category_display: 'Réanimation', total_beds: 4, occupied_beds: 4 }),
  capacity({ id: 3, facility: fann, category: 'emergency', category_display: 'Urgences', total_beds: 8, occupied_beds: 2 }),
  capacity({ id: 4, facility: rufisque, category: 'emergency', category_display: 'Urgences', total_beds: 5, occupied_beds: 1 }),
]

const RESERVATION = {
  id: 7,
  capacity: { id: 1, category: 'emergency', category_display: 'Urgences' },
  facility: principal,
  reference: 'Transfert de Fann',
  notes: '',
  status: 'active',
  status_display: 'En cours',
  expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
  created_at: new Date().toISOString(),
  created_by: null,
  closed_at: null,
  closed_by: null,
  closing_reason: '',
}

function serve(reservations: unknown[] = []) {
  api.get.mockImplementation((url: string) =>
    Promise.resolve({ results: url.startsWith('/api/lits/reservations/') ? reservations : CAPACITIES })
  )
}

const card = async (name: RegExp) => screen.findByRole('article', { name })
/** Répond « oui » à la fenêtre de confirmation. */
const confirmWith = (label: string) =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }))

describe('Lits — gestionnaire d’un hôpital (« Mes lits »)', () => {
  beforeEach(() => {
    auth.current = { user: { id: 5, facility: principal }, roles: ['bed_manager'], isAdmin: false }
    api.post.mockResolvedValue({})
    api.patch.mockResolvedValue({})
    serve()
  })

  it('ouvre sur son établissement seulement, services vitaux en premier', async () => {
    renderWithProviders(<BedsManagement />)
    expect(screen.getByRole('tab', { name: 'Mes lits', selected: true })).toBeInTheDocument()
    const cards = await screen.findAllByRole('article')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toHaveAccessibleName(/^Urgences/)
    expect(screen.queryByText('CHU de Fann')).not.toBeInTheDocument()
  })

  it('montre occupés, réservés et libres, et bloque l’admission d’un service complet', async () => {
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences : 3 libres sur 10/)
    expect(within(urgences).getByRole('img', { name: '6 occupés, 1 réservés, 3 libres sur 10' })).toBeInTheDocument()
    const rea = await card(/^Réanimation : 0 libres/)
    expect(within(rea).getByRole('button', { name: /Admettre un patient/ })).toBeDisabled()
    expect(within(rea).getByRole('button', { name: /Réserver un lit/ })).toBeDisabled()
    expect(within(rea).getByText('complet')).toBeInTheDocument()
  })

  it('admet et enregistre une sortie sur le bon service', async () => {
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences/)
    fireEvent.click(within(urgences).getByRole('button', { name: /Admettre un patient/ }))
    confirmWith('Oui, admettre')
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/lits/capacities/1/admit/'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(within(urgences).getByRole('button', { name: /Sortie d’un patient/ }))
    confirmWith('Oui, libérer le lit')
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/lits/capacities/1/discharge/'))
  })

  it('n’enregistre rien sans confirmation : un clic de travers s’annule', async () => {
    api.post.mockClear()
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences/)
    fireEvent.click(within(urgences).getByRole('button', { name: /Admettre un patient/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Admettre un patient ?' })).toBeInTheDocument()
    expect(within(dialog).getByText('Urgences')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('signale des chiffres périmés et les confirme en un clic', async () => {
    api.get.mockImplementation((url: string) =>
      Promise.resolve({
        results: url.startsWith('/api/lits/reservations/')
          ? []
          : [{ ...CAPACITIES[0], freshness: 'stale', expected_discharges: 2 }, CAPACITIES[1]],
      })
    )
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences/)
    expect(within(urgences).getByText(/Chiffres périmés/)).toBeInTheDocument()
    expect(within(urgences).getByText(/2 sorties prévues/)).toBeInTheDocument()
    fireEvent.click(within(urgences).getByRole('button', { name: /Oui, confirmer/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/lits/capacities/1/confirm/'))
    // Un service à jour ne pose pas la question.
    expect(within(await card(/^Réanimation/)).queryByRole('button', { name: /Oui, confirmer/ })).not.toBeInTheDocument()
  })

  it('affiche l’erreur du serveur', async () => {
    api.post.mockRejectedValueOnce(new Error('Aucun lit libre dans ce service.'))
    renderWithProviders(<BedsManagement />)
    fireEvent.click(within(await card(/^Urgences/)).getByRole('button', { name: /Admettre un patient/ }))
    confirmWith('Oui, admettre')
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun lit libre')
  })

  it('affiche le patient attendu sous son service et enregistre son arrivée', async () => {
    serve([RESERVATION])
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences/)
    expect(await within(urgences).findByText('Transfert de Fann')).toBeInTheDocument()
    expect(within(urgences).getByText('encore 20 min')).toBeInTheDocument()
    fireEvent.click(within(urgences).getByRole('button', { name: 'Patient arrivé' }))
    confirmWith('Oui, il est arrivé')
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/lits/reservations/7/fulfill/'))
  })

  it('réserve un lit depuis la carte du service', async () => {
    renderWithProviders(<BedsManagement />)
    fireEvent.click(within(await card(/^Urgences/)).getByRole('button', { name: /Réserver un lit/ }))
    fireEvent.change(await screen.findByLabelText('Référence'), { target: { value: 'Transfert bloc 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Réserver le lit' }))
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/api/lits/reservations/', {
        capacity_id: 1,
        reference: 'Transfert bloc 2',
        notes: '',
        hold_minutes: 45,
      })
    )
  })

  it('range l’ajustement de capacité dans le menu « … »', async () => {
    renderWithProviders(<BedsManagement />)
    const urgences = await card(/^Urgences/)
    fireEvent.click(within(urgences).getByRole('button', { name: /Plus d'actions/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Ajuster la capacité/ }))
    expect(await screen.findByLabelText('Lits occupés')).toBeInTheDocument()
  })

  it('consulte le réseau dans « Trouver un lit », sans admission possible', async () => {
    renderWithProviders(<BedsManagement />)
    await card(/^Urgences/)
    fireEvent.click(screen.getByRole('tab', { name: 'Trouver un lit' }))
    const table = await screen.findByRole('table')
    expect(within(table).getByText('CHU de Fann')).toBeInTheDocument()
    expect(within(table).queryByRole('button', { name: /Admettre/ })).not.toBeInTheDocument()
    // Réserver seulement dans son établissement.
    const fannRow = within(table).getAllByRole('row').find((r) => within(r).queryByText('CHU de Fann'))!
    expect(within(fannRow).getByText('Consultation')).toBeInTheDocument()
  })
})

describe('Lits — administrateur général', () => {
  beforeEach(() => {
    auth.current = { user: { id: 1, facility: null }, roles: ['admin'], isAdmin: true }
    serve()
  })

  it('consulte tout le réseau en lecture seule : ni « Mes lits », ni réservation', async () => {
    renderWithProviders(<BedsManagement />)
    expect(screen.getByText('Lecture seule — supervision nationale')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    const table = await screen.findByRole('table')
    for (const name of ['Hôpital Principal de Dakar', 'CHU de Fann', 'Hôpital de Rufisque']) {
      expect(within(table).getAllByText(name).length).toBeGreaterThan(0)
    }
    expect(within(table).queryByRole('button', { name: /Réserver/ })).not.toBeInTheDocument()
  })

  it('voit les réservations en cours sans pouvoir les libérer ni admettre le patient', async () => {
    serve([RESERVATION])
    renderWithProviders(<BedsManagement />)
    expect(await screen.findByRole('heading', { name: 'Réservations en cours' })).toBeInTheDocument()
    expect(await screen.findByText(/Transfert de Fann/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Libérer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Patient arrivé/ })).not.toBeInTheDocument()
  })

  it('filtre le réseau par recherche', async () => {
    renderWithProviders(<BedsManagement />)
    const table = await screen.findByRole('table')
    fireEvent.change(screen.getByLabelText('Recherche'), { target: { value: 'rufisque' } })
    expect(within(table).queryByText('CHU de Fann')).not.toBeInTheDocument()
    expect(within(table).getByText('Hôpital de Rufisque')).toBeInTheDocument()
  })
})
