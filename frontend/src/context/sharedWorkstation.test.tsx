import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { useQuery } from '@tanstack/react-query'
import { AssistantProvider } from '@/components/ai/AssistantContext'
import { useAssistant } from '@/components/ai/useAssistant'
import { api } from '@/lib/api'
import { session } from '@/lib/session'
import { renderWithProviders } from '@/test/render'
import { AuthProvider, useAuth } from './AuthContext'
import { RealtimeProvider, useRealtime } from './RealtimeContext'

/** Poste partagé : le compte suivant ne voit rien de ce que le précédent a chargé. */

const ACCOUNTS = {
  awa: { id: 1, username: 'awa', first_name: 'Awa', role: 'bed_manager', roles: ['bed_manager'], facility: null },
  binta: { id: 2, username: 'binta', first_name: 'Binta', role: 'bed_manager', roles: ['bed_manager'], facility: null },
}
type Username = keyof typeof ACCOUNTS

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  url: string
  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }
  close() {}
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** Serveur simulé : chaque jeton désigne son compte ; `hold` retient une réponse, `revoked` refuse les jetons. */
const server = {
  hold: {} as Record<string, Promise<void>>,
  revoked: new Set<string>(),
  calls: [] as string[],
}

async function handle(input: RequestInfo | URL, init?: RequestInit) {
  const path = String(input).split('?')[0]
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
  const token = (init?.headers as Record<string, string> | undefined)?.Authorization?.replace('Bearer ', '') ?? ''
  const username = token.replace('access-', '') as Username
  server.calls.push(`${path} ${body.refresh ?? token}`.trim())
  await server.hold[`${path} ${username}`]

  if (path === '/api/auth/token/') {
    const name = body.username as Username
    return json({ access: `access-${name}`, refresh: `refresh-${name}`, user: ACCOUNTS[name] })
  }
  if (path === '/api/auth/token/refresh/') return json({ detail: 'révoqué' }, 401)
  if (path === '/api/auth/logout/') return json({})
  if (!ACCOUNTS[username] || server.revoked.has(username)) return json({ detail: 'jeton invalide' }, 401)
  if (path === '/api/users/me/') return json(ACCOUNTS[username])
  if (path === '/api/dossier/') return json({ text: `dossier de ${username}` })
  if (path === '/api/realtime/ticket/') return json({ ticket: `ticket-${username}` })
  if (path === '/api/assistant/ask/') return json({ answer: `Réponse pour ${username}`, provider: 'gemini' })
  return json({ results: [] })
}

const Workspace: React.FC = () => {
  const { user } = useAuth()
  const { alerts } = useRealtime()
  const { open } = useAssistant()
  const { data } = useQuery({
    queryKey: ['dossier'],
    queryFn: () => api.get<{ text: string }>('/api/dossier/'),
    staleTime: Infinity,
  })
  return (
    <div>
      <p>Bonjour {user?.first_name}</p>
      <p data-testid="dossier">{data?.text ?? 'en attente'}</p>
      <p data-testid="alertes">{alerts.map((a) => a.message).join(' | ')}</p>
      <button onClick={open}>Ouvrir l’assistant</button>
    </div>
  )
}

const App: React.FC = () => {
  const { isAuthenticated, login, logout } = useAuth()
  return (
    <div>
      <button onClick={() => void login('awa', 'x')}>Connexion Awa</button>
      <button onClick={() => void login('binta', 'x')}>Connexion Binta</button>
      <button onClick={() => void logout()}>Quitter</button>
      {isAuthenticated ? (
        <AssistantProvider>
          <Workspace />
        </AssistantProvider>
      ) : (
        <p>Connectez-vous</p>
      )}
    </div>
  )
}

const open = () =>
  renderWithProviders(
    <AuthProvider>
      <RealtimeProvider>
        <App />
      </RealtimeProvider>
    </AuthProvider>
  )

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

async function connect(name: 'Awa' | 'Binta') {
  click(`Connexion ${name}`)
  await screen.findByText(`Bonjour ${name}`)
}

const receiveAlert = async (name: string) => {
  const socket = await waitFor(() => {
    const found = FakeWebSocket.instances.filter((s) => s.url.includes('/ws/alerts/')).at(-1)
    expect(found).toBeDefined()
    return found!
  })
  act(() =>
    socket.onmessage?.({
      data: JSON.stringify({
        type: 'bed_alert',
        id: name,
        data: { event: 'bed_capacity_saturated', available_beds: 0, facility: { name } },
      }),
    })
  )
  return socket
}

describe('Poste partagé', () => {
  beforeEach(() => {
    session.clear()
    server.hold = {}
    server.revoked.clear()
    server.calls = []
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.stubGlobal('fetch', vi.fn(handle))
  })
  afterEach(() => {
    session.clear()
    vi.unstubAllGlobals()
  })

  it('Awa se déconnecte, Binta se connecte : ni données, ni alertes, ni conversation d’Awa', async () => {
    const { client } = open()
    await screen.findByText('Connectez-vous')
    await connect('Awa')
    expect(await screen.findByText('dossier de awa')).toBeInTheDocument()
    const socketOfAwa = await receiveAlert('Hôpital d’Awa')
    expect(screen.getByTestId('alertes')).toHaveTextContent('Hôpital d’Awa')

    click('Ouvrir l’assistant')
    const field = await screen.findByRole('textbox')
    fireEvent.change(field, { target: { value: 'Combien de lits libres ?' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(await screen.findByText('Réponse pour awa')).toBeInTheDocument()

    click('Quitter')
    expect(await screen.findByText('Connectez-vous')).toBeInTheDocument()
    expect(client.getQueryCache().getAll()).toHaveLength(0)
    expect(server.calls).toContain('/api/auth/logout/ refresh-awa')

    // Le dossier de Binta tarde : rien d'Awa ne s'affiche en attendant.
    let release = () => {}
    server.hold['/api/dossier/ binta'] = new Promise((resolve) => (release = resolve))
    await connect('Binta')
    // Message d'Awa encore en route au moment de la fermeture du flux.
    act(() => socketOfAwa.onmessage?.({ data: JSON.stringify({ type: 'alert_message', data: { message: 'pour Awa' } }) }))
    expect(screen.getByTestId('dossier')).toHaveTextContent('en attente')
    expect(screen.getByTestId('alertes')).toBeEmptyDOMElement()

    click('Ouvrir l’assistant')
    await screen.findByRole('textbox')
    expect(screen.queryByText('Réponse pour awa')).not.toBeInTheDocument()
    expect(screen.queryByText('Combien de lits libres ?')).not.toBeInTheDocument()

    await act(async () => release())
    expect(await screen.findByText('dossier de binta')).toBeInTheDocument()
  })

  it('session expirée : les données chargées partent avec elle', async () => {
    const { client } = open()
    await screen.findByText('Connectez-vous')
    await connect('Awa')
    await screen.findByText('dossier de awa')
    server.revoked.add('awa')
    await act(() => api.get('/api/dossier/').catch(() => undefined))
    expect(await screen.findByText('Connectez-vous')).toBeInTheDocument()
    expect(client.getQueryData(['dossier'])).toBeUndefined()
  })

  it('Binta se connecte sans qu’Awa se soit déconnectée : le cache est vidé quand même', async () => {
    open()
    await screen.findByText('Connectez-vous')
    await connect('Awa')
    await screen.findByText('dossier de awa')
    await receiveAlert('Hôpital d’Awa')
    await connect('Binta')
    expect(await screen.findByText('dossier de binta')).toBeInTheDocument()
    expect(screen.getByTestId('alertes')).toBeEmptyDOMElement()
  })

  it('un refus tardif destiné à Awa ne ferme pas la session de Binta', async () => {
    open()
    await screen.findByText('Connectez-vous')
    await connect('Awa')
    let release = () => {}
    server.hold['/api/lent/ awa'] = new Promise((resolve) => (release = resolve))
    const late = api.get('/api/lent/').catch((error: Error) => error)
    click('Quitter')
    await screen.findByText('Connectez-vous')
    await connect('Binta')
    server.revoked.add('awa')
    await act(async () => {
      release()
      await late
    })
    expect(screen.getByText('Bonjour Binta')).toBeInTheDocument()
    expect(session.getRefresh()).toBe('refresh-binta')
  })

  it('serveur lent à la déconnexion : l’écran se vide sans attendre', async () => {
    open()
    await screen.findByText('Connectez-vous')
    await connect('Awa')
    server.hold['/api/auth/logout/ '] = new Promise(() => {})
    click('Quitter')
    expect(await screen.findByText('Connectez-vous')).toBeInTheDocument()
    expect(session.getRefresh()).toBeNull()
  })
})
