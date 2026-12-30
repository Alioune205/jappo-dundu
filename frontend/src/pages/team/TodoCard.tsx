import React, { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { TeamDashboard } from '@/types/api'
import { URGENCY, byUrgency, daysSince, forDays, shortFacilityName } from './figures'

const minus = (group: string) => group.replace('-', '−')

/** À traiter : ce qui bloque aujourd'hui, le plus grave en premier. */
export const TodoCard: React.FC<{ data: TeamDashboard; onSilent: (on: boolean) => void }> = ({ data, onSilent }) => {
  const [open, setOpen] = useState(false)
  const requests = [...data.open_requests].sort(byUrgency)
  const silent = data.facilities.filter((f) => !f.last_seen && (data.facility === null || f.id === data.facility))
  const oldest = requests.reduce((max, r) => Math.max(max, daysSince(r.since, data.today)), 0)
  const done = data.requests.fulfilled + data.requests.open + data.requests.cancelled
  const [first] = requests

  if (open && requests.length)
    return (
      <section className="tm-card tm-todo" aria-labelledby="tm-todo">
        <h2 id="tm-todo">
          <button type="button" className="tm-back" onClick={() => setOpen(false)}>
            <ChevronLeft aria-hidden="true" /> Demandes ouvertes
          </button>
          <small>poches reçues</small>
        </h2>
        <ul className="tm-open">
          {requests.map((r) => (
            <li key={r.id} data-level={r.urgency}>
              <span className="tm-n">{minus(r.blood_group)}</span>
              <span>
                <b>{shortFacilityName(r.facility_name)}</b> <small>{daysSince(r.since, data.today)} j</small>
              </span>
              <b>
                {r.collected} sur {r.needed}
              </b>
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <section className="tm-card tm-todo" aria-labelledby="tm-todo">
      <h2 id="tm-todo">À traiter</h2>
      {first && (
        <button type="button" className="tm-first" data-level={first.urgency} onClick={() => setOpen(true)}>
          <span className="tm-n">{minus(first.blood_group)}</span>
          <span>
            <b>{shortFacilityName(first.facility_name)}</b>
            <small>
              {URGENCY[first.urgency] || 'Ouverte'} {forDays(daysSince(first.since, data.today))}
            </small>
          </span>
          <span className="tm-got">
            <b>
              {first.collected} sur {first.needed}
            </b>
            <small>poches</small>
          </span>
        </button>
      )}
      <ul>
        {requests.length > 0 && (
          <li>
            <button type="button" onClick={() => setOpen(true)}>
              <span className="tm-n">{requests.length}</span>
              <span>
                demande{requests.length > 1 ? 's' : ''} ouverte{requests.length > 1 ? 's' : ''}
                <small>{requests.length > 1 ? 'la plus ancienne ' : ''}{forDays(oldest)}</small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          </li>
        )}
        {silent.length > 0 && (
          <li onPointerEnter={() => onSilent(true)} onPointerLeave={() => onSilent(false)}>
            {data.facility === null ? (
              <>
                <span className="tm-n">{silent.length}</span>
                <span>
                  établissement{silent.length > 1 ? 's' : ''}
                  <small>jamais connecté{silent.length > 1 ? 's' : ''}</small>
                </span>
              </>
            ) : silent[0].accounts > 0 ? (
              <>
                <span className="tm-n">{silent[0].accounts}</span>
                <span>
                  compte{silent[0].accounts > 1 ? 's' : ''} créé{silent[0].accounts > 1 ? 's' : ''}
                  <small>jamais connecté{silent[0].accounts > 1 ? 's' : ''}</small>
                </span>
              </>
            ) : (
              'Aucun compte créé'
            )}
          </li>
        )}
        {!requests.length && !silent.length && <li className="tm-calm">Rien à traiter.</li>}
      </ul>
      {done > 0 && (
        <p className="tm-done">
          <span aria-hidden="true">
            <i style={{ width: `${(data.requests.fulfilled / done) * 100}%` }} />
          </span>
          <b>{Math.round((data.requests.fulfilled / done) * 100)} %</b> des demandes satisfaites
        </p>
      )}
    </section>
  )
}
