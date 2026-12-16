import React, { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Database, FileText, Info, ThumbsDown, ThumbsUp } from 'lucide-react'
import { formatRelative } from '@/lib/format'
import { isFraming, sendFeedback, type AnswerBlock, type AssistantAnswer, type Tone } from './assistantApi'

const TONE_TEXT: Record<Tone, string> = {
  critical: 'text-critical',
  warning: 'text-warning',
  ok: 'text-ok',
  neutral: 'text-fg',
}
const TONE_DOT: Record<Tone, string> = {
  critical: 'bg-critical',
  warning: 'bg-warning',
  ok: 'bg-ok',
  neutral: 'bg-line-strong',
}
const TABLE_PREVIEW = 6

/**
 * Une réponse de Jappo IA : la phrase qui répond, puis ce qui la prouve
 * (chiffres, tableau, liste ou étapes), puis d'où ça vient et quand.
 */
export const AnswerCard: React.FC<{
  answer: AssistantAnswer
  now: number
  onNavigate: () => void
}> = ({ answer, now, onNavigate }) => {
  const framing = isFraming(answer.kind)
  return (
    <article className="ai-msg space-y-3.5" aria-label="Réponse de Jappo IA">
      <p className={`text-[0.9375rem] leading-relaxed ${framing ? 'text-fg' : 'font-semibold text-fg'}`}>{answer.headline}</p>

      {answer.blocks.map((block, i) => (
        <Block key={i} block={block} index={i} />
      ))}

      {answer.notice && (
        <p className="flex gap-2 rounded-xl bg-tint-amber-soft px-3 py-2.5 text-xs leading-relaxed text-fg">
          <Info className="mt-px h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>{answer.notice}</span>
        </p>
      )}

      {answer.actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {answer.actions.map((action) => (
            <Link
              key={action.to}
              to={action.to}
              onClick={onNavigate}
              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-ink hover:bg-ink hover:text-on-ink"
            >
              {action.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      {answer.sources.length > 0 && <Sources answer={answer} now={now} />}
      {!framing && answer.id > 0 && <Feedback id={answer.id} />}
    </article>
  )
}

const Block: React.FC<{ block: AnswerBlock; index: number }> = ({ block, index }) => {
  const style = { '--i': index } as React.CSSProperties
  switch (block.type) {
    case 'figures':
      return (
        <dl className="ai-row grid grid-cols-3 gap-2" style={style}>
          {block.items.map((item) => {
            const tone = item.tone ?? 'neutral'
            return (
              <div key={item.label} className="min-w-0 rounded-xl bg-raised px-3 py-2.5 ring-1 ring-line">
                <dt className="flex items-center gap-1.5 truncate text-[0.6875rem] text-muted">
                  {tone !== 'neutral' && <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[tone]}`} />}
                  {item.label}
                </dt>
                <dd className="mt-1 flex min-w-0 items-baseline gap-1">
                  <span className={`num text-xl font-semibold leading-none tracking-tight ${TONE_TEXT[tone]}`}>{item.value}</span>
                  {item.unit && <span className="num truncate text-[0.6875rem] text-muted">{item.unit}</span>}
                </dd>
              </div>
            )
          })}
        </dl>
      )
    case 'table':
      return <Table block={block} style={style} />
    case 'list':
      return (
        <div className="ai-row" style={style}>
          {block.title && <p className="mb-1.5 text-xs font-semibold text-fg">{block.title}</p>}
          <ul className="space-y-1.5 text-sm leading-relaxed text-fg">
            {block.items.map((item, i) => (
              <li key={i} className="flex gap-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-[0.55rem] h-1.5 w-1.5 shrink-0 rounded-full ${block.tone === 'critical' ? 'bg-critical' : 'bg-fg/45'}`}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'steps':
      return (
        <div className="ai-row" style={style}>
          {block.title && <p className="mb-2 text-xs font-semibold text-fg">{block.title}</p>}
          <ol className="space-y-2 text-sm leading-relaxed text-fg">
            {block.items.map((item, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sunken text-[0.6875rem] font-semibold text-muted">
                  {i + 1}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ol>
        </div>
      )
    case 'text':
      return (
        <div className="ai-row text-sm leading-relaxed text-muted" style={style}>
          {block.title && <p className="mb-1 text-xs font-semibold text-fg">{block.title}</p>}
          <p>{block.text}</p>
        </div>
      )
  }
}

const Table: React.FC<{ block: Extract<AnswerBlock, { type: 'table' }>; style: React.CSSProperties }> = ({ block, style }) => {
  const [expanded, setExpanded] = useState(false)
  const rows = expanded ? block.rows : block.rows.slice(0, TABLE_PREVIEW)
  const last = block.columns.length - 1
  return (
    <div className="ai-row" style={style}>
      {block.title && <p className="mb-1.5 text-xs font-semibold text-fg">{block.title}</p>}
      <div className="overflow-x-auto rounded-xl ring-1 ring-line">
        <table className="w-full text-left text-xs">
          <thead className="bg-raised text-muted">
            <tr>
              {block.columns.map((column, i) => (
                <th key={column} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium ${i === last && i > 0 ? 'text-right' : ''}`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, r) => {
              const tone = block.tones?.[r] ?? 'neutral'
              return (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      className={`px-3 py-2 align-top ${c === 0 ? 'font-medium text-fg' : 'text-muted'} ${
                        c === last && c > 0 ? `num whitespace-nowrap text-right ${tone === 'neutral' ? 'text-fg' : TONE_TEXT[tone]}` : ''
                      }`}
                    >
                      {c === 0 && tone !== 'neutral' ? (
                        <span className="flex items-start gap-2">
                          <span aria-hidden="true" className={`mt-[0.35rem] h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[tone]}`} />
                          {cell}
                        </span>
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {block.rows.length > TABLE_PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1.5 cursor-pointer text-xs font-semibold text-muted hover:text-fg"
        >
          {expanded ? 'Réduire' : `Voir les ${block.rows.length} lignes`}
        </button>
      )}
    </div>
  )
}

const Sources: React.FC<{ answer: AssistantAnswer; now: number }> = ({ answer, now }) => (
  <div className="border-t border-line pt-3">
    <p className="mb-1.5 text-[0.6875rem] font-semibold text-muted">Sources</p>
    <ul className="space-y-1">
      {answer.sources.map((source, i) => {
        const Icon = source.kind === 'document' ? FileText : Database
        return (
          <li key={i} className="flex items-start gap-2 text-[0.75rem] leading-snug text-muted" title={source.reference}>
            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden="true" />
            <span className="min-w-0">
              <span className="font-medium text-fg/85">{source.label}</span>
              {source.detail && <span> · {source.detail === 'national' ? 'national' : source.detail}</span>}
              {source.kind === 'data' && source.updated_at && (
                <span className={source.stale ? 'font-semibold text-warning' : ''}>
                  {' '}
                  · {source.stale ? 'à vérifier, ' : ''}
                  {formatRelative(source.updated_at, now)}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  </div>
)

const Feedback: React.FC<{ id: number }> = ({ id }) => {
  const [sent, setSent] = useState<boolean | null>(null)
  const send = (helpful: boolean) => {
    setSent(helpful)
    sendFeedback(id, helpful).catch(() => {
      // Avis non enregistré : sans conséquence pour l'utilisateur.
    })
  }
  if (sent !== null) return <p className="text-[0.6875rem] text-subtle">Merci, votre avis améliore Jappo IA.</p>
  return (
    <div className="flex items-center gap-1 text-[0.6875rem] text-subtle">
      <span className="mr-1">Réponse utile ?</span>
      {[
        { helpful: true, Icon: ThumbsUp, label: 'Oui, réponse utile' },
        { helpful: false, Icon: ThumbsDown, label: 'Non, réponse pas utile' },
      ].map(({ helpful, Icon, label }) => (
        <button
          key={label}
          type="button"
          onClick={() => send(helpful)}
          aria-label={label}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-sunken hover:text-fg"
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  )
}
