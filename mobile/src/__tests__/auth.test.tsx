import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, render, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { giveVoiceConsent, hasVoiceConsent } from '@/features/assistant/voiceQuestion'
import { request } from '@/lib/api'
import { currentOrigin, moveOrigin } from '@/lib/location'
import { CACHE_KEY } from '@/lib/persist'
import { QK } from '@/lib/queries'
import { session } from '@/lib/session'

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>()
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  }
})
jest.mock('@/lib/push', () => ({ unregisterPush: jest.fn(async () => undefined), retryUnregisterPush: jest.fn(async () => undefined) }))

// Premier rendu lent sous charge (chargement des modules natifs simulés).
jest.setTimeout(20_000)

const AWA = { id: 3, username: 'awa', full_name: 'Awa Ndiaye' }
const json = (status: number, body: unknown) =>
  ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body }) as Response

/** Réponses du serveur simulé, modifiables en cours de test. */
let server: { me: () => Promise<Response>; refresh: () => Promise<Response> }
let auth: ReturnType<typeof useAuth>
let client: QueryClient

function Probe() {
  const value = useAuth()
  React.useEffect(() => {
    auth = value
  }, [value])
  return null
}

/** Awa connectée, avec des données à elle partout où l'application en garde. */
async function signedIn() {
  await session.setTokens('access', 'refresh-awa')
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
  await render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>
  )
  await waitFor(() => expect(auth.user?.username).toBe('awa'))
  client.setQueryData(QK.donor, { id: 9 })
  client.setQueryData(QK.history, { donations: [1], responses: [] })
  await AsyncStorage.setItem(CACHE_KEY, '{}')
  await giveVoiceConsent()
  moveOrigin({ latitude: 14.6928, longitude: -17.4467 }, 0)
}

async function expectNothingLeft() {
  expect(client.getQueryCache().getAll()).toEqual([])
  expect(await AsyncStorage.getItem(CACHE_KEY)).toBeNull()
  expect(await hasVoiceConsent()).toBe(false)
  expect(currentOrigin()).toBeNull()
  expect(session.getRefresh()).toBeNull()
}

beforeEach(async () => {
  await AsyncStorage.clear()
  server = {
    me: async () => json(200, AWA),
    refresh: async () => json(200, { access: 'access-2', refresh: 'refresh-awa-2' }),
  }
  globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('/api/auth/token/refresh/')) return server.refresh()
    if (String(url).endsWith('/api/users/me/')) return server.me()
    return json(200, {})
  }) as jest.Mock
})
afterEach(async () => {
  await cleanup()
})

describe('fermeture de session', () => {
  it('la déconnexion ne laisse aucune donnée du compte', async () => {
    await signedIn()
    await act(() => auth.logout())
    expect(auth.isAuthenticated).toBe(false)
    await expectNothingLeft()
  })

  it('session refusée en cours d’usage : retour à la connexion, données effacées', async () => {
    await signedIn()
    server.me = server.refresh = async () => json(401, { detail: 'révoqué' })
    await act(async () => {
      await request('/api/users/me/').catch(() => undefined)
    })
    await waitFor(() => expect(auth.isAuthenticated).toBe(false))
    await expectNothingLeft()
  })

  it('réseau coupé pendant le rafraîchissement : le donneur reste connecté', async () => {
    await signedIn()
    server.me = async () => json(401, { detail: 'expiré' })
    server.refresh = async () => Promise.reject(new TypeError('Network request failed'))
    await act(async () => {
      await request('/api/users/me/').catch(() => undefined)
    })
    expect(auth.user?.username).toBe('awa')
    expect(client.getQueryData(QK.donor)).toEqual({ id: 9 })
    expect(session.getRefresh()).not.toBeNull()
  })

  it('changement de compte : les données du précédent sont effacées avant l’ouverture', async () => {
    await signedIn()
    server.me = async () => json(200, { id: 4, username: 'modou' })
    await act(() => auth.signInWithTokens({ access: 'a', refresh: 'refresh-modou' }))
    expect(auth.user?.username).toBe('modou')
    expect(client.getQueryData(QK.donor)).toBeUndefined()
    expect(client.getQueryData(QK.history)).toBeUndefined()
  })
})
