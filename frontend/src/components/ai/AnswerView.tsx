import React, { useState } from 'react'
import { ArrowRight, Languages, RotateCcw, Square, Volume2 } from 'lucide-react'
import { Link } from 'react-router'
import { formatNumber, formatPercent, formatRelative } from '@/lib/format'
import type { AssistantAnswer } from './assistantEngine'

/** Lignes montrées sous une réponse ; la suite est sur la page. */
const MAX_ROWS = 3

/** Gras des réponses du modèle de langage (« **texte** ») ; le reste reste du texte brut. */
const withBold = (text: string) =>
  text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part))

interface AnswerViewProps {
  answer: AssistantAnswer
  now: number
  /** Dernière réponse : ses suggestions restent proposées. */
  latest: boolean
  busy: boolean
  speaking: boolean
  onNavigate: () => void
  onRetry: () => void
  onAsk: (question: string) => void
  onSpeak: (path: string) => void
}

/** Une réponse : la phrase d'abord, puis un seul tableau s'il est utile, et la date des données. */
export const AnswerView: React.FC<AnswerViewProps> = ({ answer, now, latest, busy, speaking, onNavigate, onRetry, onAsk, onSpeak }) => {
  const [translated, setTranslated] = useState(false)
  const dates = answer.sources.map((s) => s.updatedAt).filter((at) => at !== null)
  const oldest = dates.length ? Math.min(...dates) : null
  const unreachable = answer.sources.some((s) => s.updatedAt === null)
  const rows = answer.table?.rows ?? []
  const card = !!answer.figures?.length || rows.length > 0

  return (
    <div className="ai-msg text-[0.9375rem] leading-relaxed text-fg">
      <p className="whitespace-pre-line text-pretty" lang={answer.translation ? 'wo' : undefined}>
        {withBold(answer.summary)}
      </p>
      {translated && answer.translation && (
        <p className="ai-msg mt-2 whitespace-pre-line border-l-2 border-line-strong pl-3 text-sm text-muted">{withBold(answer.translation)}</p>
      )}
      {answer.bullets && answer.bullets.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-4 text-sm marker:text-subtle">
          {answer.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}

      {(answer.audio || answer.translation) && (
        <div className="-ml-2.5 mt-1.5 flex flex-wrap items-center gap-1">
          {answer.audio && (
            <button type="button" onClick={() => onSpeak(answer.audio!)} className="ai-tool">
              {speaking ? <Square className="h-3 w-3 fill-current" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
              {speaking ? 'Arrêter' : 'Écouter'}
            </button>
          )}
          {answer.translation && (
            <button type="button" onClick={() => setTranslated((v) => !v)} aria-expanded={translated} className="ai-tool">
              <Languages className="h-4 w-4" aria-hidden="true" />
              {translated ? 'Masquer le français' : 'Voir en français'}
            </button>
          )}
        </div>
      )}

      {card && (
        <div className="mt-3 overflow-hidden rounded-2xl bg-raised">
          {answer.figures && answer.figures.length > 0 && (
            <dl className="flex flex-wrap gap-x-7 gap-y-3 px-4 py-3.5">
              {answer.figures.map((f) => (
                <div key={f.label}>
                  <dt className="text-xs text-muted">{f.label}</dt>
                  <dd className="num mt-0.5 flex items-baseline gap-1">
                    <span className={`text-xl font-semibold leading-tight ${f.alert ? 'text-critical' : 'text-fg'}`}>
                      {f.format === 'percent' ? formatPercent(f.value) : formatNumber(f.value)}
                    </span>
                    {f.unit && <span className="text-xs text-muted">{f.unit}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {rows.length > 0 && (
            <ul className="divide-y divide-line border-t border-line first:border-t-0">
              {rows.slice(0, MAX_ROWS).map((row, i) => (
                <li key={`${row[0]}-${i}`} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
                  <span className="min-w-0 truncate" title={`${row[0]} · ${row[1]}`}>
                    <span className="font-medium text-fg">{row[0]}</span>
                    <span className="ml-2 text-xs text-muted">{row[1]}</span>
                  </span>
                  <span className="num shrink-0 text-xs text-fg">{row[2]}</span>
                </li>
              ))}
            </ul>
          )}
          {answer.action && (
            <Link
              to={answer.action.to}
              onClick={onNavigate}
              className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs font-semibold text-fg transition-colors hover:bg-sunken"
            >
              {answer.action.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}

      {answer.notice && (
        <p className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-warning/8 px-3 py-2 text-xs text-fg">
          <span>{answer.notice}</span>
          {unreachable && (
            <button
              type="button"
              onClick={onRetry}
              disabled={busy}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-semibold hover:underline disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Réessayer
            </button>
          )}
        </p>
      )}

      {oldest !== null && (
        <p className="mt-2 text-xs text-subtle" title={answer.sources.map((s) => s.label).join(' · ')}>
          Données lues {formatRelative(new Date(oldest), now)}
          {answer.model && ` · rédigé par ${answer.model}`}
        </p>
      )}

      {latest && !busy && !!answer.suggestions?.length && (
        <ul className="mt-3.5 flex flex-wrap gap-2" aria-label="Questions à poser ensuite">
          {answer.suggestions.map((question) => (
            <li key={question}>
              <button
                type="button"
                onClick={() => onAsk(question)}
                className="cursor-pointer rounded-full border border-line-strong px-3 py-1.5 text-left text-[0.8125rem] leading-snug text-fg transition-colors hover:bg-sunken"
              >
                {question}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
