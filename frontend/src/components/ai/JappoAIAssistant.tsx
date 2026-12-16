import React, { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ambulance, ArrowUp, BedDouble, BookOpen, ChevronRight, Droplets, LayoutGrid, RotateCcw, SquarePen, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useOnlineStatus } from '@/lib/useOnlineStatus'
import { useReducedMotion } from '@/components/dash/useReducedMotion'
import { JappoEmblem } from './JappoEmblem'
import { AnswerCard } from './AnswerCard'
import { askAssistant, fetchSuggestions, type AssistantAnswer } from './assistantApi'

interface JappoAIAssistantProps {
  isOpen: boolean
  onClose: () => void
}

type Turn =
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'assistant'; answer: AssistantAnswer }
  | { id: number; role: 'failed'; question: string }

/** Durée de l'animation de fermeture. */
const CLOSE_MS = 200
const FALLBACK_SUGGESTIONS = [
  'Fais le point de la situation',
  'Quelles demandes de sang sont vitales ?',
  'Combien de lits de réanimation sont libres ?',
  "Combien d'ambulances sont disponibles ?",
  'Qui peut donner son sang ?',
]
const GENERIC_NAMES = new Set(['responsable', 'admin', 'administrateur', 'gestionnaire', 'super', 'utilisateur', 'user'])

/** Heure de réception d'une réponse (appelée dans un gestionnaire, jamais pendant le rendu). */
const currentTime = () => Date.now()

/** Pictogramme d'une suggestion selon son sujet (repère visuel, pas de texte en plus). */
function iconFor(text: string) {
  const t = text.toLowerCase()
  if (/point|situation|priorit/.test(t)) return LayoutGrid
  if (/sang|poche|donneur|pénurie|o−|o-/.test(t)) return Droplets
  if (/lit|réa|hôpita|service/.test(t)) return BedDouble
  if (/ambulanc|mission|samu/.test(t)) return Ambulance
  return BookOpen
}

/**
 * Jappo IA : l'assistant de la salle de régulation.
 *
 * Panneau latéral pleine hauteur (plein écran sur téléphone), ouvert par la
 * pastille ou Ctrl K. La page reste visible à gauche. Les réponses viennent
 * du serveur (/api/assistant/ask/) : chiffres du périmètre de l'utilisateur,
 * fiches de procédure citées, jamais d'action ni d'avis médical.
 */
export const JappoAIAssistant: React.FC<JappoAIAssistantProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth()
  const online = useOnlineStatus()
  const reduced = useReducedMotion()
  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const seq = useRef(0)

  const suggestions = useQuery({
    queryKey: ['assistant', 'suggestions', user?.id],
    queryFn: fetchSuggestions,
    enabled: isOpen,
    staleTime: 10 * 60_000,
  })

  // Montage, ouverture et fermeture animée (état dérivé, sans effet).
  const [rendered, setRendered] = useState(isOpen)
  const [closing, setClosing] = useState(false)
  if (isOpen && !rendered) {
    setRendered(true)
    setClosing(false)
  }
  if (isOpen && closing) setClosing(false)
  if (!isOpen && rendered && !closing) setClosing(true)

  useEffect(() => {
    if (!closing) return
    const timer = setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, reduced ? 0 : CLOSE_MS)
    return () => clearTimeout(timer)
  }, [closing, reduced])

  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => inputRef.current?.focus(), 40)
    const clock = setInterval(() => setNow(Date.now()), 30_000)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      clearInterval(clock)
      document.removeEventListener('keydown', onKey)
    }
  }, [isOpen, onClose])

  useEffect(() => {
    const el = scrollRef.current
    if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
  }, [turns, pending, reduced])

  // Zone de saisie qui grandit avec le texte (jusqu'à 5 lignes).
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [input])

  if (!rendered) return null

  const ask = async (text: string) => {
    const question = text.trim()
    if (!question || pending) return
    seq.current += 1
    setTurns((prev) => [...prev, { id: seq.current, role: 'user', text: question }])
    setInput('')
    setPending(question)
    try {
      const answer = await askAssistant(question)
      seq.current += 1
      setNow(currentTime())
      setTurns((prev) => [...prev, { id: seq.current, role: 'assistant', answer }])
    } catch {
      seq.current += 1
      setTurns((prev) => [...prev, { id: seq.current, role: 'failed', question }])
    } finally {
      setPending(null)
    }
  }

  const retry = (question: string) => {
    setTurns((prev) => prev.filter((t) => !(t.role === 'failed' && t.question === question)).slice(0, -1))
    void ask(question)
  }

  const first = (user?.first_name || user?.full_name?.split(' ')[0] || '').trim()
  const greeting = first.length > 1 && !GENERIC_NAMES.has(first.toLowerCase()) ? `Bonjour ${first}` : 'Bonjour'
  const starters = suggestions.data?.length ? suggestions.data : FALLBACK_SUGGESTIONS
  const lastAnswer = [...turns].reverse().find((t) => t.role === 'assistant') as Extract<Turn, { role: 'assistant' }> | undefined
  const followUps = !pending && turns.at(-1)?.role === 'assistant' ? (lastAnswer?.answer.follow_ups ?? []) : []
  const status = !online
    ? { dot: 'bg-critical', text: 'Hors ligne' }
    : pending
      ? { dot: 'bg-warning live-pulse', text: 'Consultation des données…' }
      : { dot: 'bg-ok', text: 'Données en direct · lecture seule' }

  return (
    <aside
      role="dialog"
      aria-label="Jappo IA, assistant"
      data-entrance="intro"
      data-state={closing ? 'closing' : 'open'}
      className="ai-panel fixed inset-0 z-50 flex flex-col text-fg sm:inset-y-3 sm:left-auto sm:right-3 sm:w-[30rem] sm:rounded-2xl print:hidden"
    >
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink ${pending ? 'ai-thinking' : ''}`}>
            <JappoEmblem className="h-5 w-5 text-on-ink" pulseClassName="text-critical-on-ink" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="text-[0.9375rem] font-bold text-fg">Jappo IA</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted" role="status">
              <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />
              {status.text}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => setTurns([])}
              disabled={pending !== null}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-muted transition-colors hover:bg-sunken hover:text-fg disabled:opacity-40"
            >
              <SquarePen className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Nouvelle</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-sunken hover:text-fg"
            aria-label="Fermer Jappo IA"
            title="Fermer (Échap)"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain">
        {turns.length === 0 ? (
          <div className="px-5 pb-6 pt-7">
            <h2 className="ai-step text-xl font-semibold tracking-tight text-fg" style={{ '--step': 0 } as React.CSSProperties}>
              {greeting}.
            </h2>
            <p className="ai-step mt-1.5 text-sm leading-relaxed text-muted" style={{ '--step': 1 } as React.CSSProperties}>
              Posez votre question en une phrase. Je réponds avec les chiffres du moment, leur source et leur date.
            </p>
            <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line" aria-label="Questions suggérées">
              {starters.map((text, i) => {
                const Icon = iconFor(text)
                return (
                  <li key={text} className="ai-step" style={{ '--step': i + 2 } as React.CSSProperties}>
                    <button
                      type="button"
                      onClick={() => ask(text)}
                      className="group flex w-full cursor-pointer items-center gap-3 bg-surface px-4 py-3.5 text-left text-sm font-medium text-fg transition-colors hover:bg-raised"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sunken text-muted transition-colors group-hover:bg-ink group-hover:text-on-ink">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="flex-1">{text}</span>
                      <ChevronRight className="h-4 w-4 text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
            <p className="ai-step mt-5 text-xs leading-relaxed text-subtle" style={{ '--step': 9 } as React.CSSProperties}>
              Jappo IA lit les données de votre périmètre et les fiches de procédure. Il ne modifie rien et ne donne pas
              d’avis médical.
            </p>
          </div>
        ) : (
          <div className="space-y-6 px-5 py-5" aria-live="polite">
            {turns.map((turn) =>
              turn.role === 'user' ? (
                <div key={turn.id} className="ai-msg flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm leading-relaxed text-on-ink">
                    {turn.text}
                  </p>
                </div>
              ) : turn.role === 'assistant' ? (
                <AnswerCard key={turn.id} answer={turn.answer} now={now} onNavigate={onClose} />
              ) : (
                <div key={turn.id} className="ai-msg rounded-xl bg-raised px-4 py-3 text-sm ring-1 ring-line">
                  <p className="text-fg">Jappo IA est injoignable pour le moment. Vérifiez la connexion puis réessayez.</p>
                  <button
                    type="button"
                    onClick={() => retry(turn.question)}
                    className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-fg hover:underline"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Réessayer
                  </button>
                </div>
              )
            )}

            {pending && (
              <div role="status" className="ai-msg space-y-2.5">
                <p className="text-sm font-medium text-muted">Je consulte les données…</p>
                <span className="skeleton block h-4 w-11/12 rounded-md" />
                <span className="skeleton block h-4 w-2/3 rounded-md" />
                <span className="skeleton block h-14 w-full rounded-xl" />
              </div>
            )}

            {followUps.length > 0 && (
              <div className="ai-msg flex flex-wrap gap-2" aria-label="Questions de relance">
                {followUps.map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => ask(text)}
                    className="cursor-pointer rounded-full bg-sunken px-3.5 py-1.5 text-left text-xs font-medium text-fg transition-colors hover:bg-ink hover:text-on-ink"
                  >
                    {text}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void ask(input)
        }}
        className="shrink-0 border-t border-line px-4 pb-4 pt-3"
      >
        <div className="flex items-end gap-2 rounded-2xl bg-sunken py-2 pl-4 pr-2 ring-1 ring-transparent transition-shadow focus-within:bg-surface focus-within:ring-line-strong">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            maxLength={500}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void ask(input)
              }
            }}
            placeholder="Ex. : lits de réanimation libres à Dakar"
            aria-label="Votre question pour Jappo IA"
            className="max-h-[7.5rem] min-h-9 flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-fg placeholder:text-subtle focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || pending !== null}
            aria-label="Envoyer la question"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-on-brand transition-[opacity,scale] duration-150 hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 px-1 text-[0.6875rem] text-subtle">Entrée pour envoyer · chiffres sourcés et datés</p>
      </form>
    </aside>
  )
}
