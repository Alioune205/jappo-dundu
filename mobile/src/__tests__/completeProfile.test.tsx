import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import CompleteProfileScreen from '@/app/(app)/complete-profile'
import { api, ApiError } from '@/lib/api'
import { redirectSystemPath } from '@/app/+native-intent'

const mockReplace = jest.fn()
const mockAuth = {
  user: { id: 3, first_name: 'Awa', phone_number: '' },
  refreshProfile: jest.fn(async () => undefined),
  logout: jest.fn(async () => undefined),
  signInWithTokens: jest.fn(async () => undefined),
}
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('@/context/AuthContext', () => ({ useAuth: () => mockAuth }))

jest.setTimeout(30_000)

const patch = jest.spyOn(api, 'patch')
const post = jest.spyOn(api, 'post')

async function open() {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <CompleteProfileScreen />
    </SafeAreaProvider>
  )
  await fireEvent.changeText(screen.getByPlaceholderText('77 123 45 67'), '770000001')
}
const accept = () => fireEvent.press(screen.getByRole('checkbox'))

beforeEach(() => {
  jest.clearAllMocks()
  patch.mockResolvedValue({})
  post.mockResolvedValue({ access: 'a', refresh: 'r' })
})
afterEach(cleanup)

describe('Après une première connexion Google', () => {
  it('n’enregistre rien sans l’accord sur les conditions', async () => {
    await open()
    await fireEvent.press(screen.getByText('Continuer'))
    expect(screen.getByText('Acceptez les conditions pour continuer.')).toBeTruthy()
    expect(patch).not.toHaveBeenCalled()
  })

  it('enregistre le numéro et l’accord', async () => {
    await open()
    await accept()
    await fireEvent.press(screen.getByText('Continuer'))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'))
    expect(patch).toHaveBeenCalledWith('/api/users/me/', { phone_number: '+221770000001', region: 'dakar', accept_terms: true })
  })

  it('relie Google au compte déjà inscrit avec ce numéro', async () => {
    patch.mockRejectedValue(new ApiError(400, 'x', { phone_number: ['Ce numéro de téléphone est déjà utilisé.'] }))
    await open()
    await accept()
    await fireEvent.press(screen.getByText('Continuer'))
    await waitFor(() => expect(screen.getByText('Relier mon compte')).toBeTruthy())

    post.mockRejectedValueOnce(new ApiError(400, 'x', { password: ['Mot de passe incorrect.'] }))
    await fireEvent.changeText(screen.getByPlaceholderText('Celui de votre compte'), 'faux')
    await fireEvent.press(screen.getByText('Relier mon compte'))
    await waitFor(() => expect(screen.getByText('Mot de passe incorrect.')).toBeTruthy())
    expect(mockAuth.signInWithTokens).not.toHaveBeenCalled()

    await fireEvent.changeText(screen.getByPlaceholderText('Celui de votre compte'), 'bon')
    await fireEvent.press(screen.getByText('Relier mon compte'))
    await waitFor(() => expect(mockAuth.signInWithTokens).toHaveBeenCalledWith({ access: 'a', refresh: 'r' }))
    expect(post).toHaveBeenLastCalledWith('/api/auth/social/link/', { phone_number: '+221770000001', password: 'bon' })
  })
})

describe('Retour de Google sur Android', () => {
  it('ne change pas d’écran, et laisse passer les autres liens', () => {
    const back = 'sn.jappodundu.donneurs:/oauthredirect?code=1'
    expect(redirectSystemPath({ path: back, initial: false })).toBeNull()
    expect(redirectSystemPath({ path: back, initial: true })).toBe('/')
    expect(redirectSystemPath({ path: '/alerts/4', initial: false })).toBe('/alerts/4')
  })
})
