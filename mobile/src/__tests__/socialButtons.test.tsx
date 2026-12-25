import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { SocialButtons } from '@/features/auth/SocialButtons'
import { ApiError } from '@/lib/api'
import { OAUTH } from '@/lib/config'

const mockPrompt = jest.fn()
let mockResponse: unknown = null
jest.mock('expo-auth-session/providers/google', () => ({
  useIdTokenAuthRequest: () => [{}, mockResponse, mockPrompt],
}))
jest.mock('expo-apple-authentication', () => ({ isAvailableAsync: jest.fn(async () => false) }))

jest.mock('@/lib/config', () => ({ ...jest.requireActual('@/lib/config'), OAUTH: { google: {} } }))

const LABEL = 'ou continuer avec'

function configure(id?: string) {
  Object.assign(OAUTH.google, { androidClientId: id, iosClientId: id, webClientId: id })
}

afterEach(async () => {
  await cleanup()
  mockPrompt.mockReset()
  mockResponse = null
})

describe('Continuer avec Google', () => {
  it('n’est pas proposé tant que Google n’est pas configuré', async () => {
    configure(undefined)
    await render(<SocialButtons label={LABEL} onToken={jest.fn()} />)
    expect(screen.queryByText('Continuer avec Google')).toBeNull()
    expect(screen.queryByText(LABEL)).toBeNull()
  })

  it('ouvre la fenêtre de Google une fois configuré', async () => {
    configure('123.apps.googleusercontent.com')
    await render(<SocialButtons label={LABEL} onToken={jest.fn()} />)
    await fireEvent.press(screen.getByText('Continuer avec Google'))
    expect(mockPrompt).toHaveBeenCalledTimes(1)
  })

  it('explique quoi faire quand le navigateur bloque la fenêtre', async () => {
    mockPrompt.mockRejectedValue(Object.assign(new Error('Popup window was blocked'), { code: 'ERR_WEB_BROWSER_BLOCKED' }))
    configure('123.apps.googleusercontent.com')
    await render(<SocialButtons label={LABEL} onToken={jest.fn()} />)
    await fireEvent.press(screen.getByText('Continuer avec Google'))
    await waitFor(() => expect(screen.getByText(/a bloqué la fenêtre de Google/)).toBeTruthy())
  })

  it('renvoie vers le numéro de téléphone si le serveur ne peut pas vérifier', async () => {
    mockResponse = { type: 'success', params: { id_token: 'jeton' } }
    const onToken = jest.fn().mockRejectedValue(new ApiError(503, 'Connexion Google non configurée sur ce serveur.'))
    configure('123.apps.googleusercontent.com')
    await render(<SocialButtons label={LABEL} onToken={onToken} />)
    await waitFor(() => expect(screen.getByText(/indisponible pour le moment/)).toBeTruthy())
    expect(onToken).toHaveBeenCalledWith('google', { id_token: 'jeton' })
    expect(screen.queryByText(/non configurée/)).toBeNull()
  })
})
