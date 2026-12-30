/**
 * Tableau de bord de l'équipe qui a construit Jappo Dundu (/equipe).
 *
 * Réservé aux super administrateurs : l'administrateur général (ministère)
 * supervise le réseau, cette page montre l'usage de la plateforme elle-même.
 * Uniquement des totaux, aucun nom. Données relues chaque minute. Toucher un
 * établissement ouvre ses propres chiffres ; toucher une activité, sa courbe.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Contrast, LogOut, X } from 'lucide-react'
import { CountUp } from '@/components/dash/CountUp'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/lib/api'
import { HOLD_MAX_MS, liftVeil } from '@/lib/entrance'
import { formatNumber } from '@/lib/format'
import { QK } from '@/lib/queryKeys'
import { useIdleLogout } from '@/lib/useIdleLogout'
import type { TeamActivityKey, TeamDashboard, TeamPeriod } from '@/types/api'
import { FacilitiesCard } from './team/FacilitiesCard'
import { TodoCard } from './team/TodoCard'
import { UsageChart } from './team/UsageChart'
import { ACCOUNT_LABELS, BEFORE, PERIODS, activityRows, plural, shortDate, shortFacilityName, signed, toFigures, type Figure } from './team/figures'
import './team/team.css'

const REFRESH_MS = 60_000
const THEME_KEY = 'jappo-dundu.team-theme'
type TeamTheme = 'dark' | 'light'

/** Tenue de cette page, sombre par défaut : indépendante du thème du reste du site. */
function useTeamTheme(): [TeamTheme, () => void] {
  const [theme, setTheme] = useState<TeamTheme>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
    } catch {
      return 'dark'
    }
  })
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Stockage indisponible (navigation privée) : le choix vaut pour cette visite.
    }
  }
  return [theme, toggle]
}

/** Trait qui glisse sous (ou derrière) le bouton choisi. */
function useMarker<T extends HTMLElement>(selected: string, ready: boolean) {
  const group = useRef<T>(null)
  const marker = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const box = group.current
    if (!box || !ready) return
    const place = () => {
      const button = box.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!button || !marker.current) return
      marker.current.style.width = `${button.offsetWidth}px`
      marker.current.style.setProperty('--x', `${button.offsetLeft}px`)
      marker.current.style.setProperty('--y', `${button.offsetTop + button.offsetHeight - 2}px`)
    }
    place()
    // Les polices et les chiffres qui défilent changent la largeur des boutons.
    const observer = new ResizeObserver(place)
    box.querySelectorAll('button').forEach((button) => observer.observe(button))
    return () => observer.disconnect()
  }, [selected, ready])
  return [group, marker] as const
}

const withSuffix = (suffix = '') => (value: number) => `${formatNumber(value)}${suffix}`

export const Team: React.FC = () => {
  const { logout } = useAuth()
  const idleWarning = useIdleLogout(logout)
  const [theme, toggleTheme] = useTeamTheme()
  const [period, setPeriod] = useState<TeamPeriod>('30')
  const [facility, setFacility] = useState<number | null>(null)
  const [activity, setActivity] = useState<TeamActivityKey | null>(null)
  const [figureId, setFigureId] = useState<Figure['id']>('peak')
  /** Survol de « jamais connectés » : leurs points ressortent sur le plan. */
  const [silent, setSilent] = useState(false)

  const { data, isError, error, refetch } = useQuery({
    queryKey: [...QK.teamDashboard, period, facility],
    queryFn: () => api.get<TeamDashboard>('/api/team/dashboard/', { period, facility }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  })

  // Après la connexion, le voile bordeaux attend que les chiffres soient là (lib/entrance).
  const ready = !!data || isError
  useEffect(() => {
    if (ready) return liftVeil()
    const timer = window.setTimeout(liftVeil, HOLD_MAX_MS)
    return () => window.clearTimeout(timer)
  }, [ready])

  const figures = useMemo(() => (data ? toFigures(data, activity) : []), [data, activity])
  const figure = figures.find(({ id }) => id === figureId) ?? figures[0]
  const [periodsRef, periodMarkerRef] = useMarker<HTMLDivElement>(period, true)
  const [figuresRef, figureMarkerRef] = useMarker<HTMLDivElement>(figureId, !!data)

  const place = data?.facilities.find(({ id }) => id === facility)
  const choose = (id: Figure['id']) => {
    setFigureId(id)
    if (id !== 'actions' || figureId === 'actions') setActivity(null)
  }
  const follow = (key: TeamActivityKey) => {
    setActivity(activity === key ? null : key)
    setFigureId('actions')
  }

  return (
    <div className="tm" data-theme={theme}>
      {idleWarning && (
        <p role="alert" className="tm-idle">
          Sans activité, vous serez déconnecté dans moins de 2 minutes. Touchez l’écran pour rester connecté.
        </p>
      )}
      <main className="tm-page">
        <img key={theme} className="tm-duo" src={`/images/team/doctors-${theme}.webp`} alt="" />
        <header className="tm-head">
          <Link to="/" title="Ouvrir le site">
            <img src={theme === 'dark' ? '/logo-mark-dark.png' : '/logo-mark.png'} alt="Ouvrir le site Jappo Dundu" />
          </Link>
          <h1 key={facility}>{place ? shortFacilityName(place.name) : 'Tableau de bord'}</h1>
          {facility !== null && (
            <button type="button" className="tm-all" onClick={() => setFacility(null)}>
              <X aria-hidden="true" /> Tout voir
            </button>
          )}
          {(facility === null || isError) && (
            <p className="tm-state" role="status" data-down={isError || undefined}>
              {ready && (
                <>
                  <i aria-hidden="true" />
                  {isError ? 'Serveur injoignable' : data?.online ? `${formatNumber(data.online)} en ligne` : 'personne en ligne'}
                </>
              )}
            </p>
          )}
          <div className="tm-choice" role="group" aria-label="Période" ref={periodsRef}>
            <i ref={periodMarkerRef} aria-hidden="true" />
            {PERIODS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={value === period} onClick={() => setPeriod(value)}>
                {label}
              </button>
            ))}
          </div>
          <div className="tm-tools">
            <button type="button" className="tm-round" onClick={toggleTheme} aria-label="Changer entre clair et sombre" title="Clair ou sombre">
              <Contrast aria-hidden="true" />
            </button>
            <button type="button" className="tm-round" onClick={logout} aria-label="Se déconnecter" title="Se déconnecter">
              <LogOut aria-hidden="true" />
            </button>
          </div>
        </header>

        {!data && isError && (
          <div className="tm-notice" role="alert">
            <p>{error instanceof Error ? error.message : 'Les chiffres sont indisponibles.'}</p>
            <button type="button" onClick={() => refetch()}>
              Réessayer
            </button>
          </div>
        )}

        {data && figure && (
          <>
            <section className="tm-hero" aria-label="Utilisation">
              <div className="tm-figures" role="group" aria-label="Chiffre affiché" ref={figuresRef}>
                {figures.map(({ id, name, value, suffix, change }) => (
                  <button key={id} type="button" aria-pressed={id === figure.id} onClick={() => choose(id)}>
                    <span className="tm-n">{value === null ? '—' : <CountUp value={value} format={withSuffix(suffix)} />}</span>
                    <span>
                      {name} {!!change && <em title={`${signed(change)} par rapport aux ${BEFORE[data.period]}`}>{signed(change)}</em>}
                    </span>
                  </button>
                ))}
                <i ref={figureMarkerRef} aria-hidden="true" />
              </div>
              <UsageChart id={`${figure.id}-${activity}-${data.period}-${data.facility}`} curve={figure.curve} name={figure.name} before={BEFORE[data.period]} split={data.facility === null} />
              {figure.curve.previous && (
                <p className="tm-legend" key={figure.name}>
                  <i aria-hidden="true" /> {BEFORE[data.period]}
                </p>
              )}
            </section>

            <div className="tm-row">
              <TodoCard key={facility} data={data} onSilent={setSilent} />
              <FacilitiesCard data={data} silent={silent} onSelect={setFacility} />
              <section className="tm-card tm-activity" aria-labelledby="tm-activity">
                <h2 id="tm-activity">Activité</h2>
                <ul>
                  {activityRows(data.activity).map(({ key, label, value, share }) => (
                    <li key={key} data-on={key === activity || undefined}>
                      <button type="button" aria-pressed={key === activity} onClick={() => follow(key)}>
                        <span>{label}</span>
                        <b>{formatNumber(value)}</b>
                        <i aria-hidden="true" style={{ width: `${share * 100}%` }} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="tm-card tm-roles" aria-labelledby="tm-roles">
                <h2 id="tm-roles">Comptes</h2>
                <ul>
                  {data.accounts.map(({ role, total, active }) => (
                    <li key={role}>
                      <span className="tm-n">{formatNumber(total)}</span>
                      <span>
                        {data.facility === null ? ACCOUNT_LABELS[role] : ACCOUNT_LABELS[role].replace('Équipes', 'Équipe')}
                        <small>{active ? plural(active, 'actif') : 'aucun actif'}</small>
                      </span>
                    </li>
                  ))}
                  {place && (
                    <li className="tm-seen">
                      <span className="tm-n">{place.last_seen ? shortDate(place.last_seen) : 'Jamais'}</span>
                      <small>{place.last_seen ? 'dernière connexion' : 'connecté à ce jour'}</small>
                    </li>
                  )}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
