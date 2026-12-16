/**
 * Client de l'API Jappo IA (backend : assistant/, monté sous /api/assistant/).
 *
 * Le serveur comprend la question, lit les données du périmètre de
 * l'utilisateur (mêmes droits que le tableau de bord), cherche dans les
 * fiches de procédure et renvoie une réponse structurée : une phrase de tête,
 * des blocs (chiffres, tableau, liste, étapes, texte), les sources datées,
 * un lien vers la bonne page et des questions de relance.
 */
import { api } from '@/lib/api'

export type Tone = 'critical' | 'warning' | 'ok' | 'neutral'

export type AnswerBlock =
  | { type: 'figures'; items: { label: string; value: string; unit?: string; tone?: Tone }[] }
  | { type: 'table'; title?: string; columns: string[]; rows: string[][]; tones?: Tone[] }
  | { type: 'list'; title?: string | null; items: string[]; tone?: Tone }
  | { type: 'steps'; title?: string | null; items: string[] }
  | { type: 'text'; title?: string; text: string }

export interface AnswerSource {
  kind: 'data' | 'document'
  label: string
  detail?: string
  updated_at: string | null
  stale: boolean
  reference?: string
}

export type AnswerKind =
  | 'data'
  | 'knowledge'
  | 'mixed'
  | 'greeting'
  | 'thanks'
  | 'help'
  | 'clarify'
  | 'unknown'
  | 'error'
  | 'refuse_medical'
  | 'refuse_action'
  | 'refuse_personal'
  | 'refuse_scope'
  | 'refuse_security'

export interface AssistantAnswer {
  id: number
  question: string
  kind: AnswerKind
  headline: string
  blocks: AnswerBlock[]
  sources: AnswerSource[]
  actions: { label: string; to: string }[]
  follow_ups: string[]
  notice: string | null
  generated_by: string
  latency_ms?: number
}

export const askAssistant = (question: string) => api.post<AssistantAnswer>('/api/assistant/ask/', { question })

export const fetchSuggestions = () =>
  api.get<{ suggestions: string[] }>('/api/assistant/suggestions/').then((r) => r.suggestions)

export const sendFeedback = (exchangeId: number, helpful: boolean) =>
  api.post<void>('/api/assistant/feedback/', { exchange_id: exchangeId, helpful })

/** Réponses de refus ou de cadre : affichées sobrement, sans sources. */
export const isFraming = (kind: AnswerKind) =>
  kind.startsWith('refuse_') || ['greeting', 'thanks', 'help', 'unknown', 'clarify', 'error'].includes(kind)
