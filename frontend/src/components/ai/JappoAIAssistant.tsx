import React, { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, ArrowRight, ArrowUp, BedDouble, Check, Droplets, Mic, RotateCcw, Square, SquarePen, Volume2, X } from 'lucide-react'
import { Link } from 'react-router'
import { useAuth } from '@/context/AuthContext'
import { canView } from '@/lib/access'
import { api, API_BASE_URL, ApiError, type QueryParams } from '@/lib/api'
import { fetchAllPages } from '@/lib/pagination'
import { QK } from '@/lib/queryKeys'
import { formatNumber, formatPercent, formatRelative } from '@/lib/format'
import { useOnlineStatus } from '@/lib/useOnlineStatus'
import { CountUp } from '@/components/dash/CountUp'
import { useReducedMotion } from '@/components/dash/useReducedMotion'
import { JappoEmblem } from './JappoEmblem'
import {
  SOURCE_LABEL,
  consult,
  detectIntent,
  sourcesFor,
  type AssistantAnswer,
  type SourceKey,
} from './assistantEngine'
import { answerNetworkQuestion, type AssistantResponseBlock, type NetworkContext } from './networkAnswers'
import { canRecord, useRecorder } from './useRecorder'
import { WOLOF_PROMPTS, isWolof, withFrenchHints } from './wolof'
import type { BedCapacity, BloodRequest, FacilitySummary } from '@/types/api'

interface JappoAIAssistantProps {
  isOpen: boolean
  onClose: () => void
}

type ChatMessage =
  | { id: string; sender: 'user'; prompt: string }
  | { id: string; sender: 'ai'; prompt: string; answer: AssistantAnswer }

/** Ce que le serveur sait faire (clés Gemini, Grok et ElevenLabs renseignées ou non). */
interface AssistantStatus {
  ia: boolean
  micro: boolean
  voix: boolean
}

interface ModelAnswer {
  /** Null : question parlée transcrite, mais sans réponse de l'IA. */
  answer: string | null
  provider: 'gemini' | 'grok' | null
  language?: 'fr' | 'wo' | null
  translation?: string | null
  transcript?: string | null
  audio?: string | null
}

interface Thinking {
  keys: SourceKey[]
  done: SourceKey[]
}

/** Clé de session : la mise en scène complète n'est jouée qu'une fois par session. */
const INTRO_KEY = 'jappo-dundu.ai-intro-seen'
/** Durée minimale de la trace de consultation (lisible, jamais bloquante). */
const MIN_THINKING_MS = 520
/** Derniers échanges envoyés au modèle de langage, pour les questions de suivi. */
const HISTORY_TURNS = 6
/** Durée de l'animation de fermeture. */
const CLOSE_MS = 200

const GENERIC_NAMES = new Set([
  'responsable',
  'admin',
  'administrateur',
  'gestionnaire',
  'user',
  'utilisateur',
  'super',
])

function introAlreadySeen(): boolean {
  try {
    return sessionStorage.getItem(INTRO_KEY) === '1'
  } catch {
    return false
  }
}

/** Gras des réponses du modèle de langage (« **texte** ») ; le reste reste du texte brut. */
const withBold = (text: string) =>
  text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part))

/** Réponse du modèle de langage (Gemini, Grok en secours) ; null : sans clé ou injoignable. */
async function askModel(question: string, history: { role: string; content: string }[]) {
  try {
    return await api.post<ModelAnswer>('/api/assistant/ask/', { question, history })
  } catch {
    return null
  }
}

/** Question parlée : le serveur la met en texte, puis y répond s'il le peut. */
function askAloud(audio: File, history: { role: string; content: string }[]) {
  const form = new FormData()
  form.append('audio', audio)
  form.append('history', JSON.stringify(history))
  return api.post<ModelAnswer>('/api/assistant/ask/', form)
}

/** Question posée en wolof : la réponse du calcul local passe en wolof, le français dessous. */
const inWolof = (answer: AssistantAnswer): AssistantAnswer =>
  answer.wolof ? { ...answer, summary: answer.wolof, translation: answer.summary, bullets: undefined } : answer

/** Réponse précise du réseau au format du panneau, avec les sources de la consultation. */
function fromNetwork(block: AssistantResponseBlock, base: AssistantAnswer): AssistantAnswer {
  return {
    summary: block.summary,
    wolof: block.wolof,
    table: block.tableHeaders && block.tableRows?.length
      ? { headers: block.tableHeaders, rows: block.tableRows.map((r) => [r.col1, r.col2, r.badge?.text ?? r.col3]) }
      : undefined,
    bullets: block.recommendations?.length ? block.recommendations : undefined,
    action: block.actionLink,
    sources: base.sources,
  }
}

/**
 * Jappo IA : l'assistant des tableaux de bord.
 *
 * Petite fenêtre ancrée en bas à droite, ouverte par la pastille (voir
 * AssistantLauncher) ou par Ctrl K. Un moteur à règles lit les données déjà
 * chargées du périmètre de l'utilisateur ; un
 * modèle de langage rédige la réponse quand le serveur en a un (Gemini, Grok).
 * Les questions se posent en français ou en wolof, au clavier ou au micro, et
 * la réponse vient dans la même langue (voir wolof.ts et l'API assistant/ask).
 * Chaque réponse cite ses sources et leur âge ; la conversation est conservée
 * à la fermeture.
 */
export const JappoAIAssistant: React.FC<JappoAIAssistantProps> = ({ isOpen, onClose }) => {
  const { user, roles } = useAuth()
  const queryClient = useQueryClient()
  const online = useOnlineStatus()
  const reduced = useReducedMotion()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [thinking, setThinking] = useState<Thinking | null>(null)
  const [now, setNow] = useState(() => Date.now())
  /** Question parlée en cours de transcription. */
  const [hearing, setHearing] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  /** Réponse dite à voix haute en ce moment (identifiant du message). */
  const [speaking, setSpeaking] = useState<string | null>(null)
  const playerRef = useRef<HTMLAudioElement | null>(null)
  /** Panneau ouvert à l'instant : une réponse arrivée après sa fermeture reste muette. */
  const openRef = useRef(isOpen)
  useEffect(() => {
    openRef.current = isOpen
  }, [isOpen])
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const msgSeqRef = useRef(0)

  // Montage, ouverture et fermeture animée (état dérivé, sans effet).
  const [rendered, setRendered] = useState(isOpen)
  const [closing, setClosing] = useState(false)
  const [entrance, setEntrance] = useState<'intro' | 'return'>(() => (introAlreadySeen() ? 'return' : 'intro'))
  if (isOpen && !rendered) {
    setRendered(true)
    setClosing(false)
  }
  if (isOpen && closing) setClosing(false)
  if (!isOpen && rendered && !closing) setClosing(true)

  useEffect(() => {
    if (!closing) return
    const timer = setTimeout(
      () => {
        setRendered(false)
        setClosing(false)
        // Les ouvertures suivantes de la session sont discrètes.
        setEntrance('return')
      },
      reduced ? 0 : CLOSE_MS
    )
    return () => clearTimeout(timer)
  }, [closing, reduced])

  useEffect(() => {
    if (!rendered || entrance !== 'intro') return
    try {
      sessionStorage.setItem(INTRO_KEY, '1')
    } catch {
      // Stockage indisponible : la mise en scène sera simplement rejouée.
    }
  }, [rendered, entrance])

  const seeBlood = canView(roles, 'blood')
  const seeBeds = canView(roles, 'beds')
  // Questions libres au modèle de langage du backend, sur les données que l'utilisateur consulte déjà.
  const asksModel = seeBeds || seeBlood
  const { data: abilities } = useQuery({
    queryKey: ['assistant', 'status'],
    queryFn: async () => (await api.get<AssistantStatus>('/api/assistant/ask/')) ?? null,
    enabled: isOpen && asksModel,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const access = { beds: seeBeds, blood: seeBlood }
  const domainsCount = [seeBeds, seeBlood].filter(Boolean).length

  const rawFirst = (user?.first_name || user?.full_name?.split(' ')[0] || '').trim()
  const hasPersonalName = rawFirst.length > 1 && !GENERIC_NAMES.has(rawFirst.toLowerCase())

  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => inputRef.current?.focus(), 40)
    // Horloge des fraîcheurs (« il y a 2 min ») pendant que le panneau est ouvert.
    const clock = setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      clearTimeout(timer)
      clearInterval(clock)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof el.scrollTo !== 'function') return
    // La dernière question en haut du panneau : la réponse se lit depuis sa première phrase.
    const question = [...el.querySelectorAll<HTMLElement>('[data-question]')].at(-1)
    const top = question ? el.scrollTop + question.getBoundingClientRect().top - el.getBoundingClientRect().top - 16 : 0
    el.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' })
  }, [messages, thinking, reduced])

  const stopSpeaking = () => {
    playerRef.current?.pause()
    playerRef.current = null
    setSpeaking(null)
  }

  const speak = (id: string, path: string) => {
    stopSpeaking()
    const player = new Audio(`${API_BASE_URL}${path}`)
    playerRef.current = player
    // Un lecteur remplacé entre-temps ne change plus l'état affiché.
    const ended = () => {
      if (playerRef.current !== player) return
      playerRef.current = null
      setSpeaking(null)
    }
    player.onended = ended
    player.onerror = ended
    setSpeaking(id)
    player.play().catch(ended)
  }

  /** Question précise sur le réseau (un établissement, un service, un groupe sanguin, un classement). */
  const networkAnswer = async (question: string) => {
    const cached = <T,>(key: readonly unknown[]) => queryClient.getQueryData<T>(key)
    const list = async <T,>(key: readonly unknown[], path: string, params?: QueryParams) =>
      cached<T[]>(key) ?? (await fetchAllPages<T>(path, params).catch(() => [] as T[]))
    const ctx: NetworkContext = {
      facilities: await list<FacilitySummary>(QK.facilitiesMap, '/api/facilities/'),
      capacities: seeBeds ? await list<BedCapacity>([...QK.bedCapacities, 'network'], '/api/lits/capacities/') : [],
      bloodRequests: seeBlood ? await list<BloodRequest>([...QK.bloodRequests, 'open'], '/api/sang/requests/', { status: 'open' }) : [],
    }
    return answerNetworkQuestion(question, ctx)
  }

  const recentHistory = () =>
    messages.slice(-HISTORY_TURNS).map((m) =>
      m.sender === 'user' ? { role: 'user', content: m.prompt } : { role: 'assistant', content: m.answer.summary }
    )

  /** `heard` : réponse du serveur déjà reçue avec la transcription d'une question parlée. */
  const submitQuery = async (queryText: string, heard?: ModelAnswer) => {
    const trimmed = queryText.trim()
    if (!trimmed || thinking) return

    stopSpeaking()
    setVoiceError(null)
    const wolof = isWolof(trimmed)
    const understood = wolof ? withFrenchHints(trimmed) : trimmed
    const intent = detectIntent(understood)
    const keys = sourcesFor(intent, access)
    msgSeqRef.current += 1
    setMessages((prev) => [...prev, { id: `u-${msgSeqRef.current}`, sender: 'user', prompt: trimmed }])
    setInput('')
    setThinking({ keys, done: [] })

    const [consulted, remote, precise] = await Promise.all([
      consult(
        intent,
        keys,
        queryClient,
        user?.facility,
        (key) => setThinking((t) => (t ? { ...t, done: [...t.done, key] } : t)),
        MIN_THINKING_MS
      ),
      heard ?? (asksModel ? askModel(trimmed, recentHistory()) : null),
      user?.facility ? undefined : networkAnswer(understood),
    ])
    let answer: AssistantAnswer = precise ? fromNetwork(precise, consulted.answer) : consulted.answer
    if (remote?.answer) {
      answer = {
        ...answer,
        summary: remote.answer,
        translation: remote.translation ?? undefined,
        audio: remote.audio ?? undefined,
        bullets: undefined,
        model: remote.provider === 'grok' ? 'Grok' : 'Gemini',
      }
    } else if (wolof) {
      answer = inWolof(answer)
    }
    const { answeredAt } = consulted

    msgSeqRef.current += 1
    const id = `a-${msgSeqRef.current}`
    setNow(answeredAt)
    setThinking(null)
    setMessages((prev) => [...prev, { id, sender: 'ai', prompt: trimmed, answer }])
    // Question dite à voix haute : la réponse l'est aussi.
    if (heard && answer.audio && openRef.current) speak(id, answer.audio)
  }

  /** Question parlée : mise en texte par le serveur, puis traitée comme une question écrite. */
  const submitAudio = async (audio: File) => {
    setHearing(true)
    setVoiceError(null)
    try {
      const heard = await askAloud(audio, recentHistory())
      const transcript = heard.transcript?.trim()
      if (!transcript) {
        setVoiceError('Je n’ai rien entendu. Rapprochez-vous du micro et réessayez.')
        return
      }
      setHearing(false)
      await submitQuery(transcript, heard)
    } catch (error) {
      setVoiceError(error instanceof ApiError ? error.message : 'Micro indisponible pour le moment. Écrivez votre question.')
    } finally {
      setHearing(false)
    }
  }

  const recorder = useRecorder((audio) => void submitAudio(audio), setVoiceError)
  const { cancel: cancelRecording } = recorder

  // Panneau fermé (ou page quittée) : plus de micro ni de voix.
  useEffect(() => {
    if (!isOpen) return
    return () => {
      cancelRecording()
      playerRef.current?.pause()
      playerRef.current = null
      setSpeaking(null)
    }
  }, [isOpen, cancelRecording])

  if (!rendered) return null

  const busy = thinking !== null || hearing
  const canSpeak = !!abilities?.micro && canRecord()

  const quickPrompts = [
    {
      id: 'global',
      icon: Activity,
      title: 'Point de situation général',
      query: 'Quelles sont les urgences prioritaires et tensions actuelles ?',
    },
    ...(seeBeds
      ? [
          {
            id: 'beds',
            icon: BedDouble,
            title: 'Lits & services hospitaliers en tension',
            query: 'Quel est l’état des lits disponibles et des services en tension ?',
          },
        ]
      : []),
    ...(seeBlood
      ? [
          {
            id: 'blood',
            icon: Droplets,
            title: 'Demandes de sang et stocks critiques',
            query: 'Analyse les demandes de sang ouvertes et les pénuries prévues à 7 jours.',
          },
        ]
      : []),
  ]

  const state = closing ? 'closing' : 'open'
  const welcome = messages.length === 0 && !busy
  const status = !online
    ? { dot: 'bg-critical', text: 'Hors ligne · données en cache' }
    : recorder.recording
      ? { dot: 'bg-critical live-pulse', text: 'Je vous écoute…' }
    : busy
      ? { dot: 'bg-warning live-pulse', text: hearing ? 'Transcription de la question…' : 'Consultation des données…' }
      : { dot: 'bg-ok', text: `Prêt · ${domainsCount} module${domainsCount > 1 ? 's' : ''}` }

  const toolbar = (
    <div className="flex items-center gap-0.5">
      {messages.length > 0 && (
        <button
          type="button"
          onClick={() => {
            stopSpeaking()
            setMessages([])
          }}
          disabled={busy}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-sunken hover:text-fg disabled:opacity-40"
          title="Nouvelle discussion"
          aria-label="Nouvelle discussion"
        >
          <SquarePen className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-sunken hover:text-fg"
        aria-label="Fermer l’assistant IA"
        title="Fermer (Échap)"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )

  return (
    /* Petite fenêtre ancrée en bas à droite, ouverte par la pastille : elle ne masque pas la page. */
    <aside
      role="dialog"
      aria-label="Jappo IA — Assistant"
      data-entrance={entrance}
      data-state={state}
      className="ai-panel fixed bottom-4 right-4 z-50 flex h-[min(33rem,calc(100dvh-2rem))] w-[min(22.5rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl text-fg"
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink ${busy ? 'ai-thinking' : ''}`}
          >
            <JappoEmblem className="h-[1.125rem] w-[1.125rem] text-on-ink" pulseClassName="text-critical-on-ink" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="text-sm font-bold text-fg">Jappo IA</p>
            <p className="flex items-center gap-1.5 truncate text-2xs text-muted" role="status">
              <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />
              {status.text}
            </p>
          </div>
        </div>
        {toolbar}
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {welcome ? (
          <div className="px-4 pb-4 pt-4">
            <p
              className="ai-step text-[0.9375rem] font-semibold leading-snug text-fg"
              style={{ '--step': 0 } as React.CSSProperties}
            >
              {hasPersonalName ? `Bonjour ${rawFirst},` : 'Bonjour,'}
              <span className="block font-normal text-muted">que souhaitez-vous vérifier ?</span>
            </p>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Suggestions">
              {quickPrompts.map((item, index) => {
                const Icon = item.icon
                return (
                  <li key={item.id} className="ai-step" style={{ '--step': index + 1 } as React.CSSProperties}>
                    <button
                      type="button"
                      onClick={() => submitQuery(item.query)}
                      className="group inline-flex cursor-pointer items-center gap-2 rounded-full border border-line-strong bg-surface px-3 py-2 text-left text-xs font-semibold leading-snug text-fg transition-colors hover:border-ink hover:bg-ink hover:text-on-ink"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-on-ink" aria-hidden="true" />
                      {item.title}
                    </button>
                  </li>
                )
              })}
            </ul>
            {/* Le wolof : une question touchée se pose telle quelle, son sens est écrit dessous. */}
            <p className="ai-step mt-5 text-xs font-semibold text-muted" style={{ '--step': 5 } as React.CSSProperties}>
              En wolof
            </p>
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line" aria-label="Suggestions en wolof">
              {WOLOF_PROMPTS.filter((item) => !item.domain || access[item.domain]).map((item, index) => (
                <li key={item.wo} className="ai-step" style={{ '--step': index + 5 } as React.CSSProperties}>
                  <button
                    type="button"
                    onClick={() => submitQuery(item.wo)}
                    className="block w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-sunken"
                  >
                    <span lang="wo" className="block text-xs font-semibold leading-snug text-fg">{item.wo}</span>
                    <span className="block text-[0.6875rem] leading-snug text-muted">{item.fr}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="ai-step mt-4 text-[0.6875rem] leading-relaxed text-subtle" style={{ '--step': 8 } as React.CSSProperties}>
              {abilities?.ia
                ? 'Réponses rédigées par une IA à partir des données que vous consultez déjà, sans donnée personnelle. Elle ne modifie rien.'
                : 'Assistant à règles, sans IA générative : il lit les données de votre périmètre et cite ses sources. Il ne modifie rien.'}
            </p>
          </div>
        ) : (
          <div className="space-y-5 px-4 py-4" aria-live="polite">
            {messages.map((msg) =>
              msg.sender === 'user' ? (
                <div key={msg.id} data-question className="ai-msg flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm leading-relaxed text-on-ink">
                    {msg.prompt}
                  </p>
                </div>
              ) : (
                <AnswerView
                  key={msg.id}
                  answer={msg.answer}
                  now={now}
                  onNavigate={onClose}
                  onRetry={() => submitQuery(msg.prompt)}
                  busy={busy}
                  speaking={speaking === msg.id}
                  onSpeak={(path) => (speaking === msg.id ? stopSpeaking() : speak(msg.id, path))}
                />
              )
            )}

            {hearing && (
              <div data-question className="ai-msg flex justify-end">
                <p className="rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm text-on-ink/75">Transcription…</p>
              </div>
            )}

            {thinking && (
              <div role="status" className="ai-msg flex gap-2.5">
                <span className="ai-thinking flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink">
                  <JappoEmblem className="h-4 w-4 text-on-ink" pulseClassName="text-critical-on-ink" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">Consultation des données…</p>
                  {thinking.keys.length > 0 && (
                    <ul className="mt-2 space-y-1.5">
                      {thinking.keys.map((key, i) => {
                        const done = thinking.done.includes(key)
                        return (
                          <li
                            key={key}
                            className="ai-source-step flex items-center gap-2 text-xs text-muted"
                            style={{ '--i': i } as React.CSSProperties}
                          >
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full transition-colors ${
                                done ? 'bg-ok/15 text-ok' : 'border border-dashed border-line-strong'
                              }`}
                            >
                              {done && <Check className="h-3 w-3" aria-hidden="true" />}
                            </span>
                            {SOURCE_LABEL[key]}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Saisie */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submitQuery(input)
        }}
        className="shrink-0 bg-surface px-3 pb-3 pt-1"
      >
        {voiceError && (
          <p role="alert" className="mb-2 rounded-xl border border-warning/25 bg-warning/8 px-3 py-2 text-xs text-fg">
            {voiceError}
          </p>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface py-1.5 pl-3.5 pr-1.5 transition-[border-color,box-shadow] focus-within:border-fg/40 focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--focus)_12%,transparent)]">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submitQuery(input)
              }
            }}
            placeholder={recorder.recording ? 'Parlez, puis touchez le carré…' : 'En français ou en wolof…'}
            aria-label="Question pour l’assistant IA"
            className="max-h-24 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-sm leading-5 text-fg placeholder:text-subtle focus:outline-none"
          />
          {canSpeak && (
            <button
              type="button"
              onClick={() => {
                if (recorder.recording) return recorder.stop()
                stopSpeaking()
                setVoiceError(null)
                void recorder.start()
              }}
              disabled={busy}
              aria-pressed={recorder.recording}
              aria-label={recorder.recording ? 'Envoyer la question parlée' : 'Poser la question au micro, en wolof ou en français'}
              title={recorder.recording ? 'Envoyer' : 'Parler en wolof ou en français'}
              className={`relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                recorder.recording ? 'ping-ring bg-critical text-white' : 'text-muted hover:bg-sunken hover:text-fg'
              }`}
            >
              {recorder.recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
          <button
            type="submit"
            disabled={!input.trim() || busy || recorder.recording}
            aria-label="Envoyer la question"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-on-brand transition-[opacity,scale] duration-150 hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 px-1 text-[0.6875rem] text-subtle">Lecture seule · chiffres sourcés et datés</p>
      </form>
    </aside>
  )
}

/** Réponse : texte, chiffres clés, tableau, puis sources datées. */
const AnswerView: React.FC<{
  answer: AssistantAnswer
  now: number
  onNavigate: () => void
  onRetry: () => void
  busy: boolean
  speaking: boolean
  onSpeak: (path: string) => void
}> = ({ answer, now, onNavigate, onRetry, busy, speaking, onSpeak }) => (
  <div className="ai-msg flex gap-2.5">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink">
      <JappoEmblem className="h-4 w-4 text-on-ink" pulseClassName="text-critical-on-ink" />
    </span>
    <div className="min-w-0 flex-1 space-y-3 text-sm leading-relaxed text-fg">
      <div className="space-y-1.5">
        <p className="whitespace-pre-line" lang={answer.translation ? 'wo' : undefined}>
          {withBold(answer.summary)}
        </p>
        {answer.translation && (
          <p className="whitespace-pre-line text-xs leading-relaxed text-muted">
            <span className="font-semibold">En français : </span>
            {withBold(answer.translation)}
          </p>
        )}
        {answer.audio && (
          <button
            type="button"
            onClick={() => onSpeak(answer.audio!)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-1 text-xs font-semibold text-fg transition-colors hover:border-ink"
          >
            {speaking ? <Square className="h-3 w-3 fill-current" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {speaking ? 'Arrêter' : 'Écouter'}
          </button>
        )}
      </div>

      {answer.figures && answer.figures.length > 0 && (
        <dl className="grid grid-cols-3 gap-2">
          {answer.figures.map((f, i) => (
            <div
              key={f.label}
              className={`ai-row rounded-xl border px-3 py-2.5 ${f.alert ? 'border-critical/30 bg-critical/5' : 'border-line bg-raised'}`}
              style={{ '--i': i } as React.CSSProperties}
            >
              <dt className="truncate text-2xs text-muted">{f.label}</dt>
              <dd className="mt-0.5 flex items-baseline gap-1">
                <CountUp
                  value={f.value}
                  format={f.format === 'percent' ? (v) => formatPercent(v) : formatNumber}
                  className={`text-base font-semibold leading-none ${f.alert ? 'text-critical' : 'text-fg'}`}
                />
                {f.unit && <span className="num truncate text-2xs text-muted">{f.unit}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {answer.bullets && answer.bullets.length > 0 && (
        <ul className="space-y-1.5">
          {answer.bullets.map((b, i) => (
            <li key={i} className="ai-row flex gap-2" style={{ '--i': i + 2 } as React.CSSProperties}>
              <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-fg/60" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}

      {answer.table && answer.table.rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-raised text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">{answer.table.headers[0]}</th>
                <th className="px-3 py-2 font-medium">{answer.table.headers[1]}</th>
                <th className="px-3 py-2 text-right font-medium">{answer.table.headers[2]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {answer.table.rows.map((row, i) => (
                <tr key={`${row[0]}-${i}`} className="ai-row" style={{ '--i': i + 3 } as React.CSSProperties}>
                  <td className="px-3 py-2 font-medium text-fg">{row[0]}</td>
                  <td className="px-3 py-2 text-muted">{row[1]}</td>
                  <td className="num px-3 py-2 text-right text-fg">{row[2]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {answer.notice && (
        <p className="flex items-start justify-between gap-3 rounded-xl border border-warning/25 bg-warning/8 px-3 py-2 text-xs text-fg">
          <span>{answer.notice}</span>
          {answer.sources.some((s) => s.updatedAt === null) && (
            <button
              type="button"
              onClick={onRetry}
              disabled={busy}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-semibold text-fg hover:underline disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Réessayer
            </button>
          )}
        </p>
      )}

      {answer.action && (
        <Link
          to={answer.action.to}
          onClick={onNavigate}
          className="inline-flex items-center gap-1 text-xs font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
        >
          {answer.action.label}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      )}

      {answer.sources.length > 0 && (
        <div className="border-t border-line pt-2.5">
          <p className="kicker mb-1.5 text-[0.625rem]">Sources{answer.model && ` · texte rédigé par ${answer.model}`}</p>
          <ul className="flex flex-wrap gap-1.5">
            {answer.sources.map((s) => {
              const stale = s.updatedAt !== null && now - s.updatedAt > 15 * 60_000
              return (
                <li
                  key={s.key}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.6875rem] ${
                    s.updatedAt === null
                      ? 'border-dashed border-line-strong text-subtle'
                      : stale
                        ? 'border-warning/30 bg-warning/8 text-warning'
                        : 'border-line text-muted'
                  }`}
                >
                  <span className="font-medium text-fg/85">{s.label}</span>
                  <span aria-hidden="true">·</span>
                  {s.updatedAt === null ? 'indisponible' : formatRelative(new Date(s.updatedAt), now)}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  </div>
)
