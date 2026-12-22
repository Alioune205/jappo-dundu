import React, { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ArrowUpRight, Mic, SquarePen, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { canView } from '@/lib/access'
import { api, API_BASE_URL, ApiError, type QueryParams } from '@/lib/api'
import { fetchAllPages } from '@/lib/pagination'
import { QK } from '@/lib/queryKeys'
import { useOnlineStatus } from '@/lib/useOnlineStatus'
import { useReducedMotion } from '@/components/dash/useReducedMotion'
import { AnswerView } from './AnswerView'
import { JappoEmblem } from './JappoEmblem'
import { ThinkingWave } from './ThinkingWave'
import { VoiceBar } from './VoiceBar'
import { buildAnswer, detectIntent, gatherContext, sourcesFor, type AssistantAnswer, type Intent } from './assistantEngine'
import { answerNetworkQuestion, type AssistantResponseBlock, type NetworkContext } from './networkAnswers'
import { canRecord, useRecorder } from './useRecorder'
import { STARTERS, isWolof, withFrenchHints } from './wolof'
import type { BedCapacity, BloodRequest, FacilitySummary } from '@/types/api'

interface JappoAIAssistantProps {
  isOpen: boolean
  onClose: () => void
}

/** Une question et sa réponse (absente tant que l'assistant cherche). */
interface Exchange {
  id: string
  prompt: string
  answer?: AssistantAnswer
}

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
  /** Tableau à montrer sous la réponse ; null : la phrase suffit. */
  display?: 'lits' | 'sang' | 'situation' | null
  suggestions?: string[]
  transcript?: string | null
  audio?: string | null
}

const VIEW: Record<'lits' | 'sang' | 'situation', Intent> = { lits: 'beds', sang: 'blood', situation: 'general' }

/** Clé de session : la mise en scène complète n'est jouée qu'une fois par session. */
const INTRO_KEY = 'jappo-dundu.ai-intro-seen'
/** Derniers échanges envoyés au modèle de langage, pour les questions de suivi. */
const HISTORY_EXCHANGES = 3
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

/** Réponse du modèle de langage (Gemini, Grok en secours) ; null : sans clé ou injoignable. */
async function askModel(question: string, history: { role: string; content: string }[]) {
  try {
    return await api.post<ModelAnswer>('/api/assistant/ask/', { question, history })
  } catch {
    return null
  }
}

/** Question parlée, mise en texte : elle s'affiche aussitôt, la réponse est demandée ensuite. */
function transcribe(audio: File) {
  const form = new FormData()
  form.append('audio', audio)
  form.append('transcribe_only', 'true')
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
 * Panneau ancré à droite, ouvert par la pastille (voir AssistantLauncher) ou par
 * Ctrl K. On lui parle ou on lui écrit, en français ou en wolof ; il répond dans
 * la même langue, en une à trois phrases. Un modèle de langage rédige la réponse
 * quand le serveur en a un, à partir des données que l'utilisateur consulte déjà ;
 * sinon un moteur à règles la calcule (assistantEngine, networkAnswers).
 * Un tableau n'apparaît que s'il répond à la question. La conversation s'écrit
 * juste au-dessus du champ, là où l'on regarde : l'attente (ThinkingWave), puis
 * la réponse à la même place. Une réponse plus haute que le panneau se lit
 * depuis sa question.
 */
export const JappoAIAssistant: React.FC<JappoAIAssistantProps> = ({ isOpen, onClose }) => {
  const { user, roles } = useAuth()
  const queryClient = useQueryClient()
  const online = useOnlineStatus()
  const reduced = useReducedMotion()
  const [input, setInput] = useState('')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [starterLanguage, setStarterLanguage] = useState<'fr' | 'wo'>('fr')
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
  const latestRef = useRef<HTMLElement>(null)
  const idRef = useRef(0)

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

  // Le dernier échange reste entier sous les yeux pendant qu'il grandit : calé en bas,
  // au-dessus du champ, ou sur sa question s'il est plus haut que le panneau.
  const latestKey = hearing ? 'hearing' : exchanges.at(-1)?.id
  useEffect(() => {
    const thread = scrollRef.current
    const latest = latestRef.current
    if (!thread || !latest || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      thread.scrollTop = Math.min(thread.scrollHeight - thread.clientHeight, latest.offsetTop)
    })
    observer.observe(latest)
    // La barre du micro n'a pas la hauteur du champ : le fil change de taille avec elle.
    observer.observe(thread)
    return () => observer.disconnect()
  }, [latestKey])

  const thinking = exchanges.at(-1)?.answer === undefined && exchanges.length > 0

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
    exchanges.slice(-HISTORY_EXCHANGES).flatMap(({ prompt, answer }) =>
      answer ? [{ role: 'user', content: prompt }, { role: 'assistant', content: answer.summary }] : []
    )

  /** `aloud` : question dite au micro ; la réponse est dite aussi. */
  const submitQuery = async (queryText: string, aloud = false) => {
    const trimmed = queryText.trim()
    if (!trimmed || thinking) return

    stopSpeaking()
    setVoiceError(null)
    const wolof = isWolof(trimmed)
    const understood = wolof ? withFrenchHints(trimmed) : trimmed
    const intent = detectIntent(understood)
    idRef.current += 1
    const id = `e-${idRef.current}`
    setExchanges((prev) => [...prev, { id, prompt: trimmed }])
    setInput('')

    const chat = intent === 'chat'
    // Les données du site ne servent qu'à un tableau ou sans modèle : une phrase ne les attend pas.
    const figures = Promise.all([
      gatherContext(chat ? [] : sourcesFor('general', access), queryClient, user?.facility),
      chat || user?.facility ? undefined : networkAnswer(understood),
    ])
    const remote = asksModel ? await askModel(trimmed, recentHistory()) : null
    const [context, precise] = remote?.answer && !remote.display ? [null, undefined] : await figures
    const local = (view: Intent) => buildAnswer(view, sourcesFor(view, access), context!)

    let answer: AssistantAnswer
    if (remote?.answer) {
      // Le modèle dit quel tableau aide à lire sa réponse ; sinon la phrase suffit.
      const view = remote.display ? VIEW[remote.display] : null
      const shown = view ? (precise ? fromNetwork(precise, local(view)) : local(view)) : null
      answer = {
        summary: remote.answer,
        translation: remote.translation ?? undefined,
        audio: remote.audio ?? undefined,
        suggestions: remote.suggestions,
        figures: shown?.figures,
        table: shown?.table,
        action: shown?.action,
        notice: shown?.notice,
        sources: shown?.sources ?? [],
        model: remote.provider ? (remote.provider === 'grok' ? 'Grok' : 'Gemini') : undefined,
      }
    } else {
      answer = precise ? fromNetwork(precise, local(intent)) : local(intent)
      if (wolof) answer = inWolof(answer)
    }

    setNow(Date.now())
    setExchanges((prev) => prev.map((e) => (e.id === id ? { ...e, answer } : e)))
    // Question dite à voix haute : la réponse l'est aussi.
    if (aloud && answer.audio && openRef.current) speak(id, answer.audio)
  }

  /** Question parlée : mise en texte par le serveur, puis traitée comme une question écrite. */
  const submitAudio = async (audio: File) => {
    setHearing(true)
    setVoiceError(null)
    try {
      const transcript = (await transcribe(audio)).transcript?.trim()
      if (!transcript) {
        setVoiceError('Je n’ai rien entendu. Rapprochez-vous du micro et réessayez.')
        return
      }
      setHearing(false)
      await submitQuery(transcript, true)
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

  const busy = thinking || hearing
  const canSpeak = !!abilities?.micro && canRecord()
  const welcome = exchanges.length === 0 && !hearing
  const status = online ? 'Lits et sang, en français ou en wolof' : 'Hors ligne'

  const startRecording = () => {
    stopSpeaking()
    setVoiceError(null)
    void recorder.start()
  }

  return (
    <aside
      role="dialog"
      aria-label="Jappo IA — Assistant"
      data-entrance={entrance}
      data-state={closing ? 'closing' : 'open'}
      className="ai-panel fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden text-fg sm:inset-y-3 sm:right-3 sm:w-[27rem] sm:rounded-3xl"
    >
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 pl-5 pr-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink ${busy || speaking ? 'ai-thinking' : ''}`}>
            <JappoEmblem className="h-5 w-5 text-on-ink" pulseClassName="text-critical-on-ink" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="text-[0.9375rem] font-semibold text-fg">Jappo IA</p>
            <p className="truncate text-xs text-muted" role="status">{status}</p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          {exchanges.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopSpeaking()
                setExchanges([])
              }}
              disabled={busy}
              className="ai-icon"
              title="Nouvelle discussion"
              aria-label="Nouvelle discussion"
            >
              <SquarePen className="h-4.5 w-4.5" />
            </button>
          )}
          <button type="button" onClick={onClose} className="ai-icon" aria-label="Fermer l’assistant IA" title="Fermer (Échap)">
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="ai-thread relative min-h-0 flex-1 overflow-y-auto px-5">
        {welcome ? (
          <div className="flex min-h-full flex-col justify-end pb-3 pt-6">
            <h2 className="ai-step text-[1.625rem] font-semibold leading-tight tracking-tight" style={{ '--step': 0 } as React.CSSProperties}>
              {hasPersonalName ? `Bonjour ${rawFirst}.` : 'Bonjour.'}
              <span className="block text-muted">Que voulez-vous savoir ?</span>
            </h2>
            <div
              role="group"
              aria-label="Langue des exemples"
              className="ai-step mt-8 inline-flex self-start rounded-full bg-sunken p-0.5"
              style={{ '--step': 1 } as React.CSSProperties}
            >
              {(['fr', 'wo'] as const).map((language) => (
                <button
                  key={language}
                  type="button"
                  aria-pressed={starterLanguage === language}
                  onClick={() => setStarterLanguage(language)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    starterLanguage === language ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'
                  }`}
                >
                  {language === 'fr' ? 'Français' : 'Wolof'}
                </button>
              ))}
            </div>
            <ul className="mt-2 divide-y divide-line" aria-label="Exemples de questions">
              {STARTERS.filter((item) => !item.domain || access[item.domain]).map((item, index) => (
                <li key={item.fr} className="ai-step" style={{ '--step': index + 2 } as React.CSSProperties}>
                  <button
                    type="button"
                    lang={starterLanguage}
                    onClick={() => submitQuery(item[starterLanguage])}
                    className="group flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left text-[0.9375rem] text-fg"
                  >
                    {item[starterLanguage]}
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-subtle transition-[translate,color] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div aria-live="polite" className="flex min-h-full flex-col justify-end">
            {exchanges.map((exchange, index) => {
              const latest = index === exchanges.length - 1 && !hearing
              return (
                <section key={exchange.id} ref={latest ? latestRef : undefined} className="space-y-4 pb-5 pt-3">
                  <div className="ai-msg flex justify-end">
                    <p className="max-w-[85%] rounded-3xl rounded-br-lg bg-brand-soft px-4 py-2.5 text-[0.9375rem] leading-snug text-fg">
                      {exchange.prompt}
                    </p>
                  </div>
                  {exchange.answer ? (
                    <AnswerView
                      answer={exchange.answer}
                      now={now}
                      latest={latest}
                      busy={busy}
                      speaking={speaking === exchange.id}
                      onNavigate={onClose}
                      onRetry={() => submitQuery(exchange.prompt)}
                      onAsk={submitQuery}
                      onSpeak={(path) => (speaking === exchange.id ? stopSpeaking() : speak(exchange.id, path))}
                    />
                  ) : (
                    <ThinkingWave label="Je réfléchis…" />
                  )}
                </section>
              )
            })}
            {hearing && (
              <section ref={latestRef} className="pb-5 pt-3">
                <ThinkingWave label="Je transcris…" />
              </section>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pb-3 pt-2">
        {voiceError && (
          <p role="alert" className="ai-msg mb-2 rounded-2xl bg-warning/10 px-4 py-2.5 text-xs text-fg">{voiceError}</p>
        )}
        {recorder.recording ? (
          <VoiceBar level={recorder.level} onCancel={recorder.cancel} onSend={recorder.stop} />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submitQuery(input)
            }}
            className="flex items-end gap-1.5 rounded-[1.75rem] bg-sunken p-1.5 pl-5 ring-1 ring-transparent transition-shadow focus-within:ring-line-strong"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submitQuery(input)
                }
              }}
              placeholder={canSpeak ? 'Écrivez, ou touchez le micro' : 'En français ou en wolof…'}
              aria-label="Question pour l’assistant IA"
              className="field-sizing-content max-h-32 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-[0.9375rem] leading-6 text-fg placeholder:text-subtle focus:outline-none"
            />
            {canSpeak && !input.trim() ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={busy}
                aria-label="Poser la question au micro, en wolof ou en français"
                title="Parler en wolof ou en français"
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink text-on-ink transition-[scale,opacity] hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <Mic className="h-5 w-5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || busy}
                aria-label="Envoyer la question"
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink text-on-ink transition-[scale,opacity] hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-25"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            )}
          </form>
        )}
        <p className="mt-2 text-center text-xs text-subtle">
          {recorder.recording
            ? 'Prenez votre temps, puis touchez la flèche pour envoyer'
            : abilities?.ia
              ? 'Une IA peut se tromper : vérifiez les chiffres importants'
              : 'Réponses calculées sur vos données, sans IA'}
        </p>
      </div>
    </aside>
  )
}
