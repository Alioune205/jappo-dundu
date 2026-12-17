/**
 * Conversation avec l'assistant : un échange par question (image touchée,
 * question parlée, suggestion touchée), gardé sur le téléphone le temps de
 * l'écran. Les derniers échanges partent avec la question suivante, pour que
 * l'IA suive la conversation (« et demain ? »).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import type { AudioSource } from 'expo-audio'
import { WOLOF_CLIPS } from '@/features/voice/clips'
import { FREQUENT_CLIPS, type FrequentClip } from '@/features/voice/keys'
import type { Clips } from '@/features/voice/messages'
import { QUESTIONS, type Question } from './answers'
import type { AssistantReply, Exchange, Suggestion, VoiceAnswer } from './voiceQuestion'

/** Ce que le donneur a demandé, tel qu'affiché dans sa bulle. */
export interface Asked {
  /** Question envoyée au serveur avec les suivantes (historique). */
  question: string
  text: string
  caption: string
  voice: boolean
}

export type TurnStatus = 'pending' | 'done' | 'missed' | 'error'

export interface Turn {
  id: number
  asked: Asked | null
  status: TurnStatus
  /** Carte de l'application affichée sous la réponse. */
  card: Question | null
  /** Carte « where » : l'établissement nommé par l'IA (null : le plus proche). */
  center: number | null
  /** Vrai : la réponse est l'enregistrement wolof de la carte. */
  recorded: boolean
  /** Réponse rédigée par l'IA. */
  reply: AssistantReply | null
  suggestions: Suggestion[]
  /** Ce que l'assistant a retenu à cet échange (préférences du donneur). */
  remembered: string[]
  /** Question non comprise : ce qui a été entendu ('' : rien) ; panne : le message à afficher. */
  note: string
}

const meta = (question: Question) => QUESTIONS.find((item) => item.id === question)!

const turn = (id: number, asked: Asked | null, fields: Partial<Turn>): Turn => ({
  id,
  asked,
  status: 'done',
  card: null,
  center: null,
  recorded: false,
  reply: null,
  suggestions: [],
  remembered: [],
  note: '',
  ...fields,
})

/** Image touchée : la réponse enregistrée, sans passer par le serveur. */
export function tappedTurn(id: number, question: Question): Turn {
  const { label, wolof } = meta(question)
  return turn(id, { question: `${label} (${wolof})`, text: label, caption: wolof, voice: false }, { card: question, recorded: true })
}

/** Bulle de la question parlée (rien si rien n'a été entendu). */
export function voiceAsked(transcript: string | null): Asked | null {
  const heard = transcript?.trim()
  return heard ? { question: heard, text: `« ${heard} »`, caption: 'Message vocal', voice: true } : null
}

/** Suggestion touchée, en attente de la réponse. */
export function pendingTurn(id: number, text: string): Turn {
  return turn(id, { question: text, text, caption: 'Suggestion', voice: false }, { status: 'pending' })
}

/** Réponse du serveur : celle de l'IA, l'enregistrement d'une question de base, ou « pas compris ». */
export function answeredTurn(id: number, answer: VoiceAnswer, available: readonly Question[], asked: Asked | null): Turn {
  const { suggestions } = answer
  const remembered = answer.retenu ?? []
  if (answer.reponse)
    return turn(id, asked, { card: answer.carte, center: answer.centre ?? null, reply: answer.reponse, suggestions, remembered })
  if (answer.enregistree && answer.carte && available.includes(answer.carte)) {
    const shown = asked?.voice ? { ...asked, caption: `Compris : ${meta(answer.carte).label}` } : asked
    return turn(id, shown, { card: answer.carte, recorded: true, suggestions, remembered })
  }
  return turn(id, asked, { status: 'missed', note: answer.transcript ?? '' })
}

export function failedTurn(id: number, asked: Asked | null, message: string): Turn {
  return turn(id, asked, { status: 'error', note: message })
}

/** Échanges aboutis, à joindre à la question suivante. */
export function exchanges(turns: readonly Turn[]): Exchange[] {
  return turns.flatMap((item) => {
    if (item.status !== 'done' || !item.asked) return []
    const reponse = item.reply
      ? item.reply.langue === 'wo'
        ? `${item.reply.wolof} (${item.reply.francais})`
        : item.reply.francais
      : item.card
        ? `(Réponse de l'application : carte « ${meta(item.card).label} »)`
        : ''
    return reponse.trim() ? [{ question: item.asked.question, reponse }] : []
  })
}

/** Langue de la conversation : celle de la dernière réponse de l'IA (wolof par défaut). */
export function conversationLanguage(turns: readonly Turn[]): 'wo' | 'fr' {
  for (let index = turns.length - 1; index >= 0; index--) {
    const reply = turns[index].reply
    if (reply) return reply.langue
  }
  return 'wo'
}

/** Ce que l'assistant dit (langue du donneur) et sa traduction. */
export function spoken(reply: AssistantReply): { text: string; translation: string } {
  if (reply.langue === 'fr') return { text: reply.francais, translation: reply.wolof }
  return reply.wolof ? { text: reply.wolof, translation: reply.francais } : { text: reply.francais, translation: '' }
}

const isFrequentClip = (name: string): name is FrequentClip => (FREQUENT_CLIPS as readonly string[]).includes(name)

/**
 * Voix de la réponse : l'enregistrement de l'application pour une réponse fréquente
 * (aussitôt prêt), sinon la voix générée par le serveur, s'il en a une.
 */
export function replyVoice(reply: AssistantReply | null, clips: Clips = WOLOF_CLIPS): AudioSource[] {
  const recorded = reply?.clip && isFrequentClip(reply.clip) ? clips[reply.clip] : undefined
  if (recorded) return [recorded]
  return reply?.audio ? [{ uri: reply.audio }] : []
}
