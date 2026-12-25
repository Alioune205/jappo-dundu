/**
 * Notifications push (Expo → FCM sur Android, APNs sur iOS).
 *
 * Le backend envoie une alerte aux donneurs compatibles à portée dès qu'un
 * hôpital crée une demande (backend/push/services.py) : le donneur est
 * prévenu application fermée. Le téléphone s'enregistre auprès du backend
 * avec son jeton Expo ; à la déconnexion, le jeton est désactivé pour que
 * la personne suivante sur ce téléphone ne reçoive pas ses alertes. Si le
 * serveur est injoignable à ce moment-là, le téléphone invalide lui-même son
 * jeton, au besoin à l'ouverture suivante.
 *
 * Limites connues : pas de push sur le web, ni dans Expo Go sur Android
 * (il faut un « development build », voir mobile/README.md), et un
 * identifiant de projet EAS est requis pour obtenir un jeton.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { useCallback, useEffect, useState } from 'react'
import { AppState, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { api } from './api'

export const ALERT_CHANNEL = 'blood-alerts'
const TOKEN_KEY = 'jappo-dundu.push-token'
/** Déconnexion que le serveur n'a pas pu enregistrer : le jeton reste à invalider. */
const PENDING_KEY = 'jappo-dundu.push-unregister'
/** Invalidation du jeton en cours sur le téléphone, une seule à la fois. */
let detaching: Promise<void> | null = null

export type PushStatus = 'granted' | 'denied' | 'undetermined' | 'unsupported'

export const pushSupported = Platform.OS !== 'web' && Device.isDevice

/** Affichage des notifications reçues application ouverte : bannière et son. */
export function configureNotificationHandler() {
  if (Platform.OS === 'web') return
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  })
}

/** Canal Android des alertes : importance maximale, vibration, couleur de marque. */
/* eslint-disable import/namespace -- SDK 58 : énumérations réexportées que le plugin ne résout pas (le typage les voit). */
async function ensureChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
    name: 'Alertes de don de sang',
    description: 'Demandes urgentes des hôpitaux proches compatibles avec votre groupe.',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 220, 120, 220],
    lightColor: '#E4151E',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  })
}
/* eslint-enable import/namespace */

export async function getPushStatus(): Promise<PushStatus> {
  if (!pushSupported) return 'unsupported'
  const { status } = await Notifications.getPermissionsAsync()
  return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined'
}

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId
}

/**
 * Enregistre le téléphone auprès du backend.
 * `ask` : demande l'autorisation si elle n'a pas encore été donnée (geste
 * explicite de l'utilisateur) ; sinon, n'agit que si elle est déjà accordée.
 */
export async function registerForPush({ ask = false } = {}): Promise<PushStatus> {
  if (!pushSupported) return 'unsupported'
  await ensureChannel()
  let status = await getPushStatus()
  if (status === 'undetermined' && ask) {
    const response = await Notifications.requestPermissionsAsync()
    status = response.status === 'granted' ? 'granted' : 'denied'
  }
  if (status !== 'granted') return status

  const id = projectId()
  if (!id) {
    console.warn('Notifications push : identifiant de projet EAS absent (app.json → extra.eas.projectId).')
    return status
  }
  // Invalidation de l'ancien jeton en cours : elle emporterait celui demandé ici.
  await detaching
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id })
    await api.post('/api/push/devices/', { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' })
    // Le serveur vient d'attribuer ce téléphone au compte connecté : plus rien à désactiver.
    await AsyncStorage.setItem(TOKEN_KEY, token)
    await AsyncStorage.removeItem(PENDING_KEY)
  } catch (err) {
    // Expo Go sur Android, Google Play Services absents, réseau coupé :
    // l'application reste utilisable, les alertes arrivent à l'ouverture.
    console.warn('Notifications push indisponibles :', err)
  }
  return status
}

/**
 * Invalide le jeton sur le téléphone lui-même, sans session ni serveur :
 * Expo le signale ensuite « DeviceNotRegistered » et le backend le désactive.
 * Android a besoin du réseau pour cela : en cas d'échec, tout est gardé pour
 * l'ouverture suivante.
 */
function detachDevice(): Promise<void> {
  detaching ??= (async () => {
    try {
      // Sinon expo-notifications rattacherait de lui-même le prochain jeton natif au même jeton Expo.
      await Notifications.setAutoServerRegistrationEnabledAsync(false)
      await Notifications.unregisterForNotificationsAsync()
      await AsyncStorage.removeItem(TOKEN_KEY)
      await AsyncStorage.removeItem(PENDING_KEY)
    } catch (err) {
      console.warn('Notifications push : jeton à invalider à la prochaine ouverture :', err)
    } finally {
      detaching = null
    }
  })()
  return detaching
}

/**
 * Désactive le jeton de ce téléphone côté serveur (à appeler avant de révoquer
 * la session). Le jeton n'est oublié qu'en cas de succès ; sinon le téléphone
 * l'invalide de son côté, sans faire attendre la déconnexion.
 */
export async function unregisterPush() {
  const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null)
  if (!token) return
  try {
    await api.post('/api/push/devices/unregister/', { token })
  } catch {
    await AsyncStorage.setItem(PENDING_KEY, '1').catch(() => undefined)
    void detachDevice()
    return
  }
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined)
}

/**
 * Au démarrage sans session : termine une déconnexion restée en attente. La
 * route du serveur exige la session du compte quitté, qui n'existe plus : c'est
 * donc l'invalidation sur le téléphone qui est retentée.
 */
export async function retryUnregisterPush() {
  if (!pushSupported) return
  const pending = await AsyncStorage.getItem(PENDING_KEY).catch(() => null)
  if (pending) await detachDevice()
}

/** Identifiant de demande porté par une notification d'alerte, s'il y en a un. */
export function requestIdOf(response: Notifications.NotificationResponse | null | undefined): number | null {
  const data = response?.notification.request.content.data as { type?: string; request_id?: unknown } | undefined
  return data?.type === 'blood_request' && typeof data.request_id === 'number' ? data.request_id : null
}

/** Rappel « vous pouvez de nouveau donner » (délai depuis le dernier don écoulé). */
export function isEligibleAgainNotification(response: Notifications.NotificationResponse | null | undefined) {
  const data = response?.notification.request.content.data as { type?: string } | undefined
  return data?.type === 'eligible_again'
}

/**
 * État de l'autorisation, relu au retour au premier plan (l'utilisateur a pu
 * la changer dans les réglages) ; `enable()` la demande puis enregistre le téléphone.
 */
export function usePushPermission() {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const read = () => getPushStatus().then((next) => alive && setStatus(next)).catch(() => undefined)
    read()
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && read())
    return () => {
      alive = false
      subscription.remove()
    }
  }, [])

  const enable = useCallback(async () => {
    setBusy(true)
    try {
      setStatus(await registerForPush({ ask: true }))
    } finally {
      setBusy(false)
    }
  }, [])

  return { status, busy, enable }
}
