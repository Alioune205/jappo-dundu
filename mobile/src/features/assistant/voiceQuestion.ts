/**
 * Question parlée à l'assistant : l'enregistrement part au serveur, qui le
 * fait transcrire par ElevenLabs puis reconnaît l'une des quatre questions
 * (backend/assistant/voice.py). La réponse reste celle des images : un
 * enregistrement wolof choisi d'après les données de l'application.
 *
 * L'accord du donneur est demandé une fois (sa voix quitte le téléphone) et
 * gardé sur l'appareil jusqu'à la déconnexion.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { api } from '@/lib/api'
import type { Question } from './answers'

export interface VoiceAnswer {
  /** Question reconnue, ou null si le serveur ne l'a pas comprise. */
  question: Question | null
  /** Ce qu'ElevenLabs a entendu. */
  transcript: string
}

export const VOICE_PATH = '/api/assistant/voix/'
const CONSENT_KEY = 'jappo.assistant.voiceConsent'

/** Le serveur a-t-il une clé de transcription ? Sans elle, le micro est masqué. */
export const voiceStatus = () => api.get<{ enabled: boolean }>(VOICE_PATH)

/** Nom du fichier envoyé : l'extension indique le format (webm ou mp4 sur le web, m4a sur téléphone). */
export function audioFileName(mimeType: string) {
  const type = mimeType.split(';')[0].trim().toLowerCase()
  if (type.includes('webm')) return 'question.webm'
  if (type.includes('ogg')) return 'question.ogg'
  if (type.includes('wav')) return 'question.wav'
  if (type === 'audio/mpeg') return 'question.mp3'
  return 'question.m4a'
}

/** Formulaire d'envoi : sur le web l'enregistrement est un blob, sur téléphone un fichier local. */
export async function voiceForm(uri: string, platform = Platform.OS): Promise<FormData> {
  const form = new FormData()
  if (platform === 'web') {
    const blob = await (await fetch(uri)).blob()
    form.append('audio', blob, audioFileName(blob.type))
  } else {
    // React Native lit le fichier depuis son chemin au moment de l'envoi.
    form.append('audio', { uri, name: 'question.m4a', type: 'audio/mp4' } as unknown as Blob)
  }
  return form
}

export async function askByVoice(uri: string): Promise<VoiceAnswer> {
  return api.upload<VoiceAnswer>(VOICE_PATH, await voiceForm(uri))
}

export async function hasVoiceConsent() {
  return (await AsyncStorage.getItem(CONSENT_KEY).catch(() => null)) === '1'
}

export async function giveVoiceConsent() {
  await AsyncStorage.setItem(CONSENT_KEY, '1').catch(() => undefined)
}

/** À la déconnexion : le prochain compte sur ce téléphone donnera son propre accord. */
export async function forgetVoiceConsent() {
  await AsyncStorage.removeItem(CONSENT_KEY).catch(() => undefined)
}
