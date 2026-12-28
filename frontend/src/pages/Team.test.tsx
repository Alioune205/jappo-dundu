import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { RequireTeam } from '@/components/layout/RouteGuards'
import { renderWithProviders } from '@/test/render'
import type { TeamDashboard } from '@/types/api'
import { Team } from './Team'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
const auth = vi.hoisted(() => ({ user: null as { is_team?: boolean } | null, logout: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))

const series = { unit: 'day' as const, points: [{ date: '2026-12-27', donors: 1, staff: 2 }, { date: '2026-12-28', donors: 3, staff: 0 }] }

function dashboard(changes: Partial<TeamDashboard> = {}): TeamDashboard {
  return {
    period: '30',
    generated_at: '2026-12-28T18:22:00Z',
    measured_since: '2026-12-17',
    online: 2,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, donors: hour === 23 ? 2 : 0, staff: hour === 23 ? 148 : 1 })),
    users: { total: 166, new: 16, series },
    active: { total: 8, series },
    sessions: { total: 501, series },
    actions: { total: 116, series: { unit: 'day', points: [{ date: '2026-12-28', blood: 24, beds: 4 }] } },
    activity: { responses: 36, requests: 25, orders: 25, donations: 13, reservations: 17, signups: 16 },
    requests: { fulfilled: 17, open: 7, cancelled: 1 },
    facilities: [
      { id: 1, name: 'Centre Hospitalier Universitaire de Fann', latitude: 14.6932, longitude: -17.46662, sessions: 0, last_seen: null },
      { id: 2, name: 'Centre National de Transfusion Sanguine (CNTS)', latitude: 14.69571, longitude: -17.46572, sessions: 92, last_seen: '2026-12-27' },
    ],
    accounts: [
      { role: 'donor', total: 154, active: 4 },
      { role: 'admin', total: 1, active: 1 },
    ],
    ...changes,
  }
}

describe('Team', () => {
  beforeEach(() => {
    localStorage.clear()
    auth.user = { is_team: true }
    api.get.mockReset()
    api.get.mockResolvedValue(dashboard())
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  it('affiche les chiffres de la plateforme', async () => {
    renderWithProviders(<Team />)
    // Les chiffres défilent près d'une seconde avant de s'arrêter.
    expect(await screen.findByRole('button', { name: /23 h\s*Heure de pointe/ }, { timeout: 4000 })).toHaveAttribute('aria-pressed', 'true')
    await screen.findByRole('button', { name: /501\s*Sessions/ }, { timeout: 4000 })
    expect(screen.getByRole('button', { name: /166\s*Utilisateurs \+16/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /501\s*Sessions/ })).toBeInTheDocument()
    expect(screen.getByText('Serveur en marche, 2 en ligne')).toBeInTheDocument()
    // 17 demandes satisfaites sur 25.
    expect(within(screen.getByRole('region', { name: 'Demandes de sang' })).getByText(/^68\s%$/)).toBeInTheDocument()
    const places = within(screen.getByRole('region', { name: /Établissements/ })).getAllByRole('listitem')
    // Le plus actif d'abord, sous son nom court.
    expect(places.map((row) => row.textContent)).toEqual(['CNTS92 sessions, 27 déc.', 'CHU de Fannjamais connecté'])
    expect(within(screen.getByRole('region', { name: 'Comptes' })).getByText('4 actifs')).toBeInTheDocument()
  })

  it('change de courbe et de période', async () => {
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: /Sessions/ }))
    expect(screen.getByRole('img', { name: /^Sessions\. Dimanche 27 décembre : 3 sessions ; Lundi 28 décembre : 3 sessions$/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '7 jours' }))
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/team/dashboard/', { period: '7' }))
  })

  it('lit la courbe au clavier', async () => {
    renderWithProviders(<Team />)
    const chart = await screen.findByRole('img', { name: /^Heure de pointe/ })
    expect(within(chart).getByText('150 sessions')).toBeInTheDocument()
    chart.focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(within(chart).getByText('Entre 22 h et 23 h')).toBeInTheDocument()
  })

  it("n'invente rien quand rien n'est mesuré", async () => {
    const empty = { unit: 'day' as const, points: [{ date: '2026-12-28', donors: 0, staff: 0 }] }
    api.get.mockResolvedValue(
      dashboard({
        online: 0,
        hours: Array.from({ length: 24 }, (_, hour) => ({ hour, donors: 0, staff: 0 })),
        sessions: { total: 0, series: empty },
        requests: { fulfilled: 0, open: 0, cancelled: 0 },
        facilities: [],
        accounts: [],
      }),
    )
    renderWithProviders(<Team />)
    expect(await screen.findByRole('button', { name: /—\s*Heure de pointe/ })).toBeInTheDocument()
    expect(screen.getByText('Serveur en marche, personne en ligne')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Demandes de sang' })).getByText('—')).toBeInTheDocument()
  })

  it('signale un serveur injoignable et propose de réessayer', async () => {
    api.get.mockRejectedValueOnce(new Error('Serveur injoignable. Vérifiez votre connexion réseau.'))
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Serveur en marche, 2 en ligne')).toBeInTheDocument()
  })

  it('garde la tenue choisie, sombre par défaut', async () => {
    const { container } = renderWithProviders(<Team />)
    expect(container.querySelector('.tm')).toHaveAttribute('data-theme', 'dark')
    await userEvent.click(screen.getByRole('button', { name: 'Changer entre clair et sombre' }))
    expect(container.querySelector('.tm')).toHaveAttribute('data-theme', 'light')
    expect(localStorage.getItem('jappo-dundu.team-theme')).toBe('light')
  })

  it.each([
    [{ is_team: true }, 'page équipe'],
    [{ is_team: false }, 'accueil du site'],
    [null, 'accueil du site'],
  ])('réservé à l’équipe : %o → %s', (user, expected) => {
    auth.user = user
    renderWithProviders(
      <Routes>
        <Route path="/" element="accueil du site" />
        <Route path="/equipe" element={<RequireTeam>page équipe</RequireTeam>} />
      </Routes>,
      { route: '/equipe' },
    )
    expect(screen.getByText(expected)).toBeInTheDocument()
  })
})
