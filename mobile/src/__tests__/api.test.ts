import { ApiError, onSessionExpired, parseError, refreshSession, request } from '@/lib/api'
import { session } from '@/lib/session'

jest.mock('@/lib/session', () => {
  let access: string | null = null
  let refresh: string | null = null
  return {
    session: {
      getAccess: () => access,
      getRefresh: () => refresh,
      setTokens: jest.fn(async (a: string, r: string) => {
        access = a
        refresh = r
      }),
      clear: jest.fn(async () => {
        access = null
        refresh = null
      }),
      restore: jest.fn(async () => refresh),
    },
  }
})

const json = (status: number, body: unknown) =>
  ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body }) as Response

describe('parseError', () => {
  it('reprend le message « detail » de DRF', () => {
    expect(parseError(409, { detail: 'Demande déjà clôturée.' }).message).toBe('Demande déjà clôturée.')
  })

  it('rattache les erreurs à leur champ', () => {
    const error = parseError(400, { phone_number: ['Numéro déjà utilisé.'], username: 'Pris.' })
    expect(error.fieldErrors).toEqual({ phone_number: ['Numéro déjà utilisé.'], username: ['Pris.'] })
    expect(error.message).toBe('Vérifiez les champs signalés.')
  })

  it('distingue le champ « code » du code technique de DRF', () => {
    expect(parseError(400, { code: ['Code incorrect. Encore 4 essais.'] }).fieldErrors.code).toEqual(['Code incorrect. Encore 4 essais.'])
    expect(parseError(401, { detail: 'Jeton expiré.', code: 'token_not_valid' }).fieldErrors).toEqual({})
  })

  it('donne un message lisible sans corps de réponse', () => {
    expect(parseError(503, undefined).message).toMatch(/serveur/)
    expect(parseError(0, undefined).message).toMatch(/Internet/)
  })
})

describe('rafraîchissement du jeton', () => {
  beforeEach(async () => {
    await session.setTokens('access-expire', 'refresh-1')
  })

  it('un seul appel réseau pour plusieurs requêtes simultanées', async () => {
    let refreshCalls = 0
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/auth/token/refresh/')) {
        refreshCalls += 1
        await new Promise((resolve) => setTimeout(resolve, 10))
        return json(200, { access: 'access-neuf', refresh: 'refresh-2' })
      }
      return json(200, {})
    }) as jest.Mock

    const results = await Promise.all([refreshSession(), refreshSession(), refreshSession()])
    expect(results).toEqual(['ok', 'ok', 'ok'])
    // Le backend fait tourner le refresh token : un second appel avec l'ancien serait refusé.
    expect(refreshCalls).toBe(1)
    expect(session.getRefresh()).toBe('refresh-2')
  })

  it('rejoue la requête une fois après un 401, avec le nouveau jeton', async () => {
    const seen: (string | undefined)[] = []
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/api/auth/token/refresh/')) return json(200, { access: 'access-neuf', refresh: 'refresh-2' })
      const auth = (init?.headers as Record<string, string>)?.Authorization
      seen.push(auth)
      return auth === 'Bearer access-neuf' ? json(200, { ok: true }) : json(401, { detail: 'expiré' })
    }) as jest.Mock

    await expect(request('/api/sang/donors/me/')).resolves.toEqual({ ok: true })
    expect(seen).toEqual(['Bearer access-expire', 'Bearer access-neuf'])
  })

  it('une coupure réseau devient une ApiError lisible (statut 0)', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed')
    }) as jest.Mock
    await expect(request('/api/users/me/')).rejects.toMatchObject({ status: 0 })
    await expect(request('/api/users/me/')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('fin de session en cours d’usage', () => {
  const expired = jest.fn()
  let unsubscribe: () => void

  /** Toute requête reçoit un 401 ; `refresh` décide de la réponse au rafraîchissement. */
  const serve = (refresh: () => Promise<Response>) => {
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/api/auth/token/refresh/') ? refresh() : json(401, { detail: 'expiré' })
    ) as jest.Mock
  }

  beforeEach(async () => {
    expired.mockClear()
    unsubscribe = onSessionExpired(expired)
    await session.setTokens('access-expire', 'refresh-1')
  })
  afterEach(() => unsubscribe())

  it('rafraîchissement refusé : session fermée, une seule annonce pour plusieurs requêtes', async () => {
    serve(async () => json(401, { detail: 'révoqué' }))
    const results = await Promise.allSettled([request('/api/sang/donors/me/'), request('/api/users/me/')])
    expect(results.map((r) => (r.status === 'rejected' ? (r.reason as ApiError).status : 200))).toEqual([401, 401])
    expect(expired).toHaveBeenCalledTimes(1)
    expect(session.getRefresh()).toBeNull()
  })

  it.each([
    ['une coupure réseau', async () => Promise.reject(new TypeError('Network request failed'))],
    ['une panne du serveur', async () => json(503, {})],
    ['une limite de débit', async () => json(429, {})],
  ])('%s pendant le rafraîchissement ne déconnecte jamais', async (_name, refresh) => {
    serve(refresh)
    // Statut 0 et non 401 : personne ne doit y lire un refus d'authentification.
    await expect(request('/api/users/me/')).rejects.toMatchObject({ status: 0 })
    expect(expired).not.toHaveBeenCalled()
    expect(session.getRefresh()).toBe('refresh-1')
  })

  it('un refus tardif de l’ancienne session ne ferme pas celle du compte suivant', async () => {
    serve(async () => {
      await session.setTokens('access-autre', 'refresh-autre')
      return json(401, { detail: 'révoqué' })
    })
    await expect(request('/api/users/me/')).rejects.toBeInstanceOf(ApiError)
    expect(expired).not.toHaveBeenCalled()
    expect(session.getRefresh()).toBe('refresh-autre')
  })

  it('un 401 sans session (déjà déconnecté) n’annonce rien', async () => {
    await session.clear()
    serve(async () => json(401, {}))
    await expect(request('/api/users/me/')).rejects.toMatchObject({ status: 401 })
    expect(expired).not.toHaveBeenCalled()
  })
})
