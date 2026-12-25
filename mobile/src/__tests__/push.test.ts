import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import { api } from '@/lib/api'
import { registerForPush, retryUnregisterPush, unregisterPush } from '@/lib/push'

jest.mock('expo-device', () => ({ isDevice: true }))
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'projet' } } } } }))
jest.mock('expo-notifications', () => ({
  AndroidImportance: { MAX: 5 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[abc]' })),
  setAutoServerRegistrationEnabledAsync: jest.fn(async () => undefined),
  unregisterForNotificationsAsync: jest.fn(async () => undefined),
}))
jest.mock('@/lib/api', () => ({ api: { post: jest.fn() } }))

const post = api.post as jest.Mock
const invalidate = Notifications.unregisterForNotificationsAsync as jest.Mock
/** Laisse finir l'invalidation lancée sans attente par la déconnexion. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const storedKeys = async () => [...(await AsyncStorage.getAllKeys())].sort()

describe('jeton push à la déconnexion', () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    await AsyncStorage.clear()
    post.mockResolvedValue(undefined)
    await registerForPush()
    post.mockClear()
  })
  afterEach(() => jest.restoreAllMocks())

  it('serveur joignable : jeton désactivé puis oublié, rien à invalider sur le téléphone', async () => {
    await unregisterPush()
    expect(post).toHaveBeenCalledWith('/api/push/devices/unregister/', { token: 'ExponentPushToken[abc]' })
    expect(await storedKeys()).toEqual([])
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('serveur injoignable : le téléphone invalide son jeton, sans réinscription automatique', async () => {
    post.mockRejectedValueOnce(new Error('réseau'))
    await unregisterPush()
    await settle()
    expect(Notifications.setAutoServerRegistrationEnabledAsync).toHaveBeenCalledWith(false)
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(await storedKeys()).toEqual([])
  })

  it('tout échoue : le jeton est gardé et l’invalidation retentée au démarrage suivant', async () => {
    post.mockRejectedValueOnce(new Error('réseau'))
    invalidate.mockRejectedValueOnce(new Error('SERVICE_NOT_AVAILABLE'))
    await unregisterPush()
    await settle()
    expect(await storedKeys()).toEqual(['jappo-dundu.push-token', 'jappo-dundu.push-unregister'])

    await retryUnregisterPush()
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(await storedKeys()).toEqual([])
  })

  it('compte reconnecté entre-temps : le téléphone est à lui, plus rien à invalider', async () => {
    post.mockRejectedValueOnce(new Error('réseau'))
    invalidate.mockRejectedValueOnce(new Error('SERVICE_NOT_AVAILABLE'))
    await unregisterPush()
    await registerForPush()
    await retryUnregisterPush()
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(await storedKeys()).toEqual(['jappo-dundu.push-token'])
  })

  it('session simplement expirée : aucune invalidation au démarrage', async () => {
    await retryUnregisterPush()
    expect(invalidate).not.toHaveBeenCalled()
  })
})
