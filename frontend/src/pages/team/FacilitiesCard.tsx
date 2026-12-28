import React, { useState } from 'react'
import type { TeamDashboard } from '@/types/api'
import { AVENUES, COAST, HIGHWAYS, project } from './dakarOutline'
import { plural, shortDate, shortFacilityName } from './figures'

/** Établissements : la liste et le plan de Dakar se répondent au survol. */
export const FacilitiesCard: React.FC<{ facilities: TeamDashboard['facilities'] }> = ({ facilities }) => {
  const [active, setActive] = useState<number | null>(null)
  const rows = facilities
    .map((facility) => ({ ...facility, short: shortFacilityName(facility.name) }))
    .sort((a, b) => b.sessions - a.sessions || (b.last_seen ?? '').localeCompare(a.last_seen ?? '') || a.short.localeCompare(b.short))
  // Points dessinés du moins au plus important : un établissement connecté n'est jamais caché par un voisin.
  const dots = [...rows].sort((a, b) => Number(a.id === active) - Number(b.id === active) || Number(!!a.last_seen) - Number(!!b.last_seen))

  return (
    <section className="tm-card tm-places" aria-labelledby="tm-places" onPointerLeave={() => setActive(null)}>
      <div>
        <h2 id="tm-places">
          Établissements{' '}
          <small>
            {rows.filter((row) => row.last_seen).length} sur {rows.length} connectés
          </small>
        </h2>
        <ul>
          {rows.map((row) => (
            <li
              key={row.id}
              title={row.name}
              data-on={row.id === active || undefined}
              data-never={!row.last_seen || undefined}
              onPointerEnter={() => setActive(row.id)}
            >
              <b>{row.short}</b>
              <span>{row.last_seen ? `${plural(row.sessions, 'session')}, ${shortDate(row.last_seen)}` : 'jamais connecté'}</span>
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
              <circle
                key={row.id}
                cx={x}
                cy={y}
                r={row.id === active ? 4 : 2.1}
                data-seen={!!row.last_seen || undefined}
                onPointerEnter={() => setActive(row.id)}
              >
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
