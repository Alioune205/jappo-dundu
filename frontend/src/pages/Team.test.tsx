import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { RequireTeam } from '@/components/layout/RouteGuards'
import { renderWithProviders } from '@/test/render'
import type { TeamDashboard, TeamMetric } from '@/types/api'
import { Team } from './Team'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
const auth = vi.hoisted(() => ({ user: null as { is_team?: boolean } | null, logout: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))

const FANN = 'Centre Hospitalier Universitaire de Fann'
const CNTS = 'Centre National de Transfusion Sanguine (CNTS)'
const DAYS = ['2026-12-27', '2026-12-28']
/** Une mesure de deux jours ; `previous` : les deux jours d'avant. */
const metric = (total: number, values: [number, number] = [0, total], previous: [number, number] | null = null): TeamMetric => ({
  total,
  change: previous && total - previous[0] - previous[1],
  unit: 'day',
  points: DAYS.map((date, i) => ({ date, value: values[i], parts: [values[i], 0] })),
  previous,
})

function dashboard(changes: Partial<TeamDashboard> = {}): TeamDashboard {
  return {
    period: '30',
    facility: null,
    today: '2026-12-28',
    online: 2,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, value: hour === 23 ? 150 : 1, parts: hour === 23 ? [2, 148] : [0, 1] })),
    users: { ...metric(166, [160, 166], [150, 150]), change: 16 },
    active: metric(8),
    sessions: metric(501, [3, 498]),
    actions: metric(116, [88, 28], [90, 50]),
    activity: {
      responses: metric(36),
      requests: metric(25),
      orders: metric(24),
      donations: metric(13, [4, 9], [1, 2]),
      reservations: metric(17),
      signups: metric(16),
    },
    requests: { fulfilled: 17, open: 7, cancelled: 1 },
    open_requests: [
      { id: 7, facility: 2, facility_name: CNTS, blood_group: 'A+', urgency: 'urgent', since: '2026-12-16', needed: 2, collected: 1 },
      { id: 9, facility: 1, facility_name: FANN, blood_group: 'O-', urgency: 'critical', since: '2026-12-21', needed: 4, collected: 0 },
    ],
    facilities: [
      { id: 1, name: FANN, latitude: 14.6932, longitude: -17.46662, sessions: 0, last_seen: null, accounts: 2 },
      { id: 2, name: CNTS, latitude: 14.69571, longitude: -17.46572, sessions: 92, last_seen: '2026-12-27', accounts: 1 },
    ],
    accounts: [
      { role: 'donor', total: 154, active: 4 },
      { role: 'admin', total: 1, active: 0 },
    ],
    ...changes,
  }
}

const region = (name: string) => within(screen.getByRole('region', { name }))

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
    expect(screen.getByText('2 en ligne')).toBeInTheDocument()
    // Le plus actif d'abord, sous son nom court.
    const places = region('Établissements').getAllByRole('button')
    expect(places.map((row) => row.textContent)).toEqual(['CNTS92 sessions', 'CHU de Fannaucune'])
    expect(region('Comptes').getByText('4 actifs')).toBeInTheDocument()
    expect(region('Comptes').getByText('aucun actif')).toBeInTheDocument()
  })

  it("compare avec la période d'avant, sauf si elle n'a pas été mesurée", async () => {
    renderWithProviders(<Team />)
    expect(await screen.findByRole('button', { name: /166\s*Utilisateurs \+16$/ }, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Actions −24$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sessions\s*$/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    expect(screen.getByText('30 jours d’avant')).toBeInTheDocument()
    expect(screen.getByText('30 jours avant : 90')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Sessions/ }))
    expect(screen.queryByText('30 jours d’avant')).not.toBeInTheDocument()
  })

  it('montre ce qui demande une action, le plus grave en premier', async () => {
    renderWithProviders(<Team />)
    const first = await screen.findByRole('button', { name: /O−/ })
    expect(first).toHaveTextContent('O−CHU de FannCritique depuis 7 jours0 sur 4poches')
    const todo = region('À traiter')
    expect(todo.getByText('la plus ancienne depuis 12 jours')).toBeInTheDocument()
    expect(todo.getByText('jamais connecté')).toBeInTheDocument()
    // 17 demandes satisfaites sur 25.
    expect(todo.getByText(/^68\s%$/)).toBeInTheDocument()
    await userEvent.click(todo.getByRole('button', { name: /demandes ouvertes/ }))
    const list = screen.getByRole('region', { name: /Demandes ouvertes/ })
    expect(within(list).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['O−CHU de Fann 7 j0 sur 4', 'A+CNTS 12 j1 sur 2'])
    await userEvent.click(within(list).getByRole('button'))
    expect(screen.getByRole('region', { name: 'À traiter' })).toBeInTheDocument()
  })

  it("ouvre les chiffres d'un établissement, puis revient au réseau", async () => {
    api.get.mockImplementation(async (_path: string, { facility }: { facility: number | null }) => dashboard({ facility }))
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: /CHU de Fann\s*aucune/ }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('CHU de Fann')
    expect(api.get).toHaveBeenLastCalledWith('/api/team/dashboard/', { period: '30', facility: 1 })
    expect(await screen.findByText('comptes créés')).toBeInTheDocument()
    expect(region('Comptes').getByText('Jamais')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tout voir' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tableau de bord')
    expect(api.get).toHaveBeenLastCalledWith('/api/team/dashboard/', { period: '30', facility: null })
  })

  it("laisse sortir d'un établissement que le serveur refuse", async () => {
    api.get.mockImplementation(async (_path: string, { facility }: { facility: number | null }) => {
      if (facility) throw new Error('Établissement inconnu.')
      return dashboard()
    })
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: /CHU de Fann\s*aucune/ }))
    expect(await screen.findByText('Établissement inconnu.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tout voir' }))
    expect(await screen.findByRole('region', { name: 'Établissements' })).toBeInTheDocument()
  })

  it("montre la courbe d'une activité", async () => {
    renderWithProviders(<Team />)
    const row = await screen.findByRole('button', { name: /^Dons\s*13$/ })
    await userEvent.click(row)
    expect(row).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('img', { name: /^Dons\. Dimanche 27 décembre : 4 dons ; Lundi 28 décembre : 9 dons$/ })).toBeInTheDocument()
    await userEvent.click(row)
    expect(screen.getByRole('img', { name: /^Actions\./ })).toBeInTheDocument()
  })

  it('change de courbe et de période', async () => {
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: /Sessions/ }))
    expect(screen.getByRole('img', { name: /^Sessions\. Dimanche 27 décembre : 3 sessions ; Lundi 28 décembre : 498 sessions$/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '7 jours' }))
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/team/dashboard/', { period: '7', facility: null }))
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
    api.get.mockResolvedValue(
      dashboard({
        online: 0,
        hours: Array.from({ length: 24 }, (_, hour) => ({ hour, value: 0, parts: [0, 0] })),
        sessions: metric(0),
        requests: { fulfilled: 0, open: 0, cancelled: 0 },
        open_requests: [],
        facilities: [],
        accounts: [],
      }),
    )
    renderWithProviders(<Team />)
    expect(await screen.findByRole('button', { name: /—\s*Heure de pointe/ })).toBeInTheDocument()
    expect(screen.getByText('personne en ligne')).toBeInTheDocument()
    expect(region('À traiter').getByText('Rien à traiter.')).toBeInTheDocument()
    expect(region('À traiter').queryByText(/%/)).not.toBeInTheDocument()
  })

  it('signale un serveur injoignable et propose de réessayer', async () => {
    api.get.mockRejectedValueOnce(new Error('Serveur injoignable. Vérifiez votre connexion réseau.'))
    renderWithProviders(<Team />)
    await userEvent.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('2 en ligne')).toBeInTheDocument()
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
