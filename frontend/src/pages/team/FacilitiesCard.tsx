import React, { useState } from 'react'
import { AVENUES, COAST, HIGHWAYS, project } from './dakarOutline'
import type { TeamDashboard } from '@/types/api'
import { plural, shortDate, shortFacilityName } from './figures'

interface Props {
  data: TeamDashboard
  /** Met en avant ceux qui ne se sont jamais connectés. */
  silent: boolean
  onSelect: (id: number | null) => void
}

/** Établissements : toucher un nom ou un point ouvre ses propres chiffres. */
export const FacilitiesCard: React.FC<Props> = ({ data, silent, onSelect }) => {
  const [hover, setHover] = useState<number | null>(null)
  const rows = data.facilities
    .map((facility) => ({ ...facility, short: shortFacilityName(facility.name) }))
    .sort((a, b) => b.sessions - a.sessions || (b.last_seen ?? '').localeCompare(a.last_seen ?? '') || a.short.localeCompare(b.short))
  const active = hover ?? data.facility
  const marked = (row: (typeof rows)[number]) => row.id === active || (silent && !row.last_seen)
  const dots = [...rows].sort((a, b) => Number(marked(a)) - Number(marked(b)) || Number(!!a.last_seen) - Number(!!b.last_seen))
  const toggle = (id: number) => onSelect(id === data.facility ? null : id)

  return (
    <section className="tm-card tm-places" aria-labelledby="tm-places" onPointerLeave={() => setHover(null)} data-chosen={data.facility !== null || undefined}>
      <div>
        <h2 id="tm-places">Établissements</h2>
        <ul>
          {rows.map((row) => (
            <li key={row.id} data-on={marked(row) || undefined} data-never={!row.last_seen || undefined}>
              <button type="button" title={row.last_seen ? `${row.name}, vu le ${shortDate(row.last_seen)}` : row.name} aria-pressed={row.id === data.facility} onPointerEnter={() => setHover(row.id)} onClick={() => toggle(row.id)}>
                <b>{row.short}</b>
                <span>{row.last_seen ? plural(row.sessions, 'session') : 'aucune'}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="tm-map">
        <svg viewBox="30 5 74 91" role="img" aria-label="Plan de Dakar et position des établissements">
          <path d={AVENUES} strokeOpacity={0.17} strokeWidth={1} />
          <path d={HIGHWAYS} strokeOpacity={0.34} strokeWidth={1.3} />
          <path d={COAST} strokeOpacity={0.75} strokeWidth={1.4} />
          {dots.map((row) => {
            const { x, y } = project(row.latitude, row.longitude)
            return (
              <circle key={row.id} cx={x} cy={y} r={marked(row) ? 4 : 2.2} data-seen={!!row.last_seen || undefined} data-on={marked(row) || undefined} onPointerEnter={() => setHover(row.id)} onClick={() => toggle(row.id)}>
                <title>{row.name}</title>
              </circle>
            )
          })}
        </svg>
      </div>
      <span className="tm-source">© OpenStreetMap</span>
    </section>
  )
}
