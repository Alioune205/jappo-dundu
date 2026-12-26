/** Partage de l'application et des badges : message, lien, WhatsApp, copie. */
import { Linking, Platform, Share } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { FULL_FEATURES } from '@/lib/features'

/**
 * Adresse de l'application à envoyer à un proche : celle du site ouvert, sinon
 * EXPO_PUBLIC_APP_LINK (téléphone, développement). Vide : pas de lien à proposer.
 */
export const appLink = () =>
  (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.protocol === 'https:' ? window.location.origin : process.env.EXPO_PUBLIC_APP_LINK) ?? ''

export function inviteMessage(cardCode: string, link: string) {
  const referral = FULL_FEATURES ? ` Mon code de parrainage : ${cardCode}` : ''
  const text = `Je donne mon sang avec Jappo Dundu : les hôpitaux proches nous préviennent quand ils ont besoin de notre groupe. Rejoins-moi !${referral}`
  return link ? `${text}\n${link}` : text
}

export type ShareResult = 'shared' | 'copied' | 'failed'

export async function copyText(text: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(text)
  } catch {
    return false
  }
}

/** Partage du téléphone ; s'il n'existe pas (ordinateur), copie du message. Rend ce qui s'est passé. */
export async function shareText(message: string): Promise<ShareResult> {
  try {
    await Share.share({ message })
    return 'shared'
  } catch (error) {
    // Partage refermé sans rien envoyer : ce n'est pas un échec.
    if (error instanceof Error && error.name === 'AbortError') return 'shared'
    return (await copyText(message)) ? 'copied' : 'failed'
  }
}

/** Ouvre WhatsApp sur le choix du destinataire ; sans WhatsApp, le partage du téléphone. */
export async function shareOnWhatsApp(message: string): Promise<ShareResult> {
  try {
    await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`)
    return 'shared'
  } catch {
    return shareText(message)
  }
}
