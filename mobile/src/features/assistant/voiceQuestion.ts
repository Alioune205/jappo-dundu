/**
 * Question à l'assistant, parlée (micro) ou écrite (tapée au clavier, ou
 * suggestion touchée). L'enregistrement part au serveur, qui le fait transcrire par ElevenLabs ;
 * l'IA du serveur (Gemini) répond ensuite avec les données du donneur, dans
 * sa langue, et propose des questions de suivi (backend/assistant/
 * donor_assistant.py). Les quatre questions de base posées en wolof gardent
 * leur réponse enregistrée ; sans IA, le serveur les reconnaît par mots-clés.
 * Les questions fréquentes (durée, douleur, tatouage…) reçoivent aussitôt leur
 * réponse relue par l'équipe, lue avec son enregistrement (réponse rapide).
 *
 * La conversation reste sur le téléphone : ses derniers échanges sont joints
 * à chaque question (« et demain ? »), le serveur ne les garde pas.
 *
 * Langue choisie par le donneur (wolof par défaut, gardée sur l'appareil) :
 * en français, le serveur transcrit la voix en français et répond toujours en
 * français ; en wolof, l'IA répond dans la langue de la question.
 *
 * L'accord du donneur est demandé une fois (sa voix et sa question quittent
 * le téléphone) et gardé sur l'appareil jusqu'à la déconnexion.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { api } from '@/lib/api'
import type { Question } from './answers'

/** Langue de l'assistant choisie par le donneur. */
export type Language = 'wo' | 'fr'

/** Question proposée après une réponse, en français et en wolof. */
export interface Suggestion {
  fr: string
  wo: string
}

/** Réponse rédigée par l'IA, dans la langue du donneur (l'autre langue sert de traduction). */
export interface AssistantReply {
  langue: 'wo' | 'fr'
  wolof: string
  francais: string
  /** Voix de la réponse (MP3), ou null si le serveur n'a pas de voix configurée. */
  audio: string | null
  /** Réponse fréquente : son enregistrement dans l'application (lu à la place de `audio`). */
  clip: string | null
}

export interface VoiceAnswer {
  /** Ce qu'ElevenLabs a entendu (null pour une question écrite). */
  transcript: string | null
  /** Carte de l'application à afficher (centre, aptitude, préparation, alerte). */
  carte: Question | null
  /** Avec la carte « where » : l'établissement dont parle la réponse (null : le plus proche). */
  centre: number | null
  /** Vrai : lire la réponse enregistrée de la carte (question de base posée en wolof). */
  enregistree: boolean
  /** Réponse de l'IA ; null si la réponse enregistrée suffit ou si la question n'est pas comprise. */
  reponse: AssistantReply | null
  suggestions: Suggestion[]
  /** « frequente » : réponse rapide, sans l'IA. */
  source: 'gemini' | 'grok' | 'mots-cles' | 'frequente'
  /** Ce que l'assistant vient de retenir (préférences dites par le donneur), à lui montrer. */
  retenu: string[]
}

/** Un échange précédent de la conversation, envoyé avec la question suivante. */
export interface Exchange {
  question: string
  reponse: string
}

/** Ce qui accompagne une question : la conversation, la position du téléphone et la langue choisie. */
export interface AskContext {
  historique: readonly Exchange[]
  position: { latitude: number; longitude: number } | null
  /** Absente : comme le wolof (l'IA répond dans la langue de la question). */
  langue?: Language
}

export interface AssistantStatus {
  /** Micro disponible (transcription ElevenLabs). */
  enabled: boolean
  /** Réponses de l'IA ; sinon seulement les quatre questions de base. */
  ia: boolean
  /** Réponses de l'IA dites à voix haute. */
  voix: boolean
}

export const VOICE_PATH = '/api/assistant/voix/'
/** « v2 » : l'accord couvre aussi l'envoi de la question à l'IA (l'ancien ne couvrait que la voix). */
const CONSENT_KEY = 'jappo.assistant.voiceConsent.v2'
const LANGUAGE_KEY = 'jappo.assistant.langue'
/** Échanges joints à une question : assez pour suivre la conversation, sans l'alourdir. */
export const MAX_EXCHANGES = 6

/** Ce que le serveur sait faire. Sans transcription, le micro est masqué. */
export const voiceStatus = () => api.get<AssistantStatus>(VOICE_PATH)

/** Une préférence retenue par l'assistant (jamais la santé : le serveur l'écarte). */
export interface MemoryNote {
  id: string
  texte: string
  /** Date (AAAA-MM-JJ) où elle a été retenue. */
  date: string
}

/** Ce que l'assistant retient du donneur d'une conversation à l'autre. */
export interface AssistantMemory {
  actif: boolean
  souvenirs: MemoryNote[]
}

export const MEMORY_PATH = `${VOICE_PATH}memoire/`
export const getMemory = () => api.get<AssistantMemory>(MEMORY_PATH)
/** Couper la mémoire efface aussi tout ce qui était retenu. */
export const setMemoryActive = (actif: boolean) => api.patch<AssistantMemory>(MEMORY_PATH, { actif })
/** Efface un souvenir, ou tous sans `id`. */
export const forgetMemory = (id?: string) =>
  api.delete<AssistantMemory>(id ? `${MEMORY_PATH}${encodeURIComponent(id)}/` : MEMORY_PATH)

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
export async function voiceForm(uri: string, platform = Platform.OS, context?: AskContext): Promise<FormData> {
  const form = new FormData()
  if (platform === 'web') {
    const blob = await (await fetch(uri)).blob()
    form.append('audio', blob, audioFileName(blob.type))
  } else {
    // React Native lit le fichier depuis son chemin au moment de l'envoi.
    form.append('audio', { uri, name: 'question.m4a', type: 'audio/mp4' } as unknown as Blob)
  }
  for (const [name, value] of Object.entries(contextFields(context))) form.append(name, value)
  return form
}

/** Champs joints à la question (les valeurs d'un formulaire sont du texte : l'historique part en JSON). */
export function contextFields(context?: AskContext): Record<string, string> {
  if (!context) return {}
  const fields: Record<string, string> = {}
  const history = context.historique.slice(-MAX_EXCHANGES)
  if (history.length > 0) fields.historique = JSON.stringify(history)
  if (context.position) {
    fields.latitude = String(context.position.latitude)
    fields.longitude = String(context.position.longitude)
  }
  if (context.langue) fields.langue = context.langue
  return fields
}

export async function askByVoice(uri: string, context?: AskContext): Promise<VoiceAnswer> {
  return api.upload<VoiceAnswer>(VOICE_PATH, await voiceForm(uri, Platform.OS, context))
}

/** Question écrite : tapée au clavier, ou suggestion touchée par le donneur. */
export function askByText(texte: string, context: AskContext): Promise<VoiceAnswer> {
  return api.post<VoiceAnswer>(VOICE_PATH, {
    texte,
    historique: context.historique.slice(-MAX_EXCHANGES),
    ...(context.position ?? {}),
    ...(context.langue ? { langue: context.langue } : {}),
  })
}

/** Langue gardée sur l'appareil (wolof tant que le donneur n'a rien choisi). */
export async function getAssistantLanguage(): Promise<Language> {
  return (await AsyncStorage.getItem(LANGUAGE_KEY).catch(() => null)) === 'fr' ? 'fr' : 'wo'
}

export async function setAssistantLanguage(language: Language) {
  await AsyncStorage.setItem(LANGUAGE_KEY, language).catch(() => undefined)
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
