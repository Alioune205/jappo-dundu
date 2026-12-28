/**
 * Tableau de bord de l'équipe qui a construit Jappo Dundu (/equipe).
 *
 * Réservé aux super administrateurs : l'administrateur général (ministère)
 * supervise le réseau, cette page montre l'usage de la plateforme elle-même.
 * Uniquement des totaux, aucun nom. Données relues chaque minute.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Contrast, LogOut } from 'lucide-react'
import { CountUp } from '@/components/dash/CountUp'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/lib/api'
import { HOLD_MAX_MS, liftVeil } from '@/lib/entrance'
import { formatNumber } from '@/lib/format'
import { QK } from '@/lib/queryKeys'
import { useIdleLogout } from '@/lib/useIdleLogout'
import type { TeamDashboard, TeamPeriod } from '@/types/api'
import { FacilitiesCard } from './team/FacilitiesCard'
import { UsageChart } from './team/UsageChart'
import { ACCOUNT_LABELS, PERIODS, activityRows, plural, toFigures } from './team/figures'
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
  const [figureId, setFigureId] = useState('peak')
  const portrait = useRef<HTMLDivElement>(null)

  const { data, isError, error, refetch } = useQuery({
    queryKey: [...QK.teamDashboard, period],
    queryFn: () => api.get<TeamDashboard>('/api/team/dashboard/', { period }),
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

  const figures = useMemo(() => (data ? toFigures(data) : []), [data])
  const figure = figures.find(({ id }) => id === figureId) ?? figures[0]
  const [periodsRef, periodMarkerRef] = useMarker<HTMLDivElement>(period, true)
  const [figuresRef, figureMarkerRef] = useMarker<HTMLDivElement>(figureId, !!data)

  const online = data?.online ?? 0
  const requests = data ? [data.requests.fulfilled, data.requests.open, data.requests.cancelled] : [0, 0, 0]
  const allRequests = requests.reduce((sum, value) => sum + value, 0)
  const periodLabel = data?.period === 'all' ? 'depuis le début' : `${data?.period} jours`

  return (
    <div className="tm" data-theme={theme}>
      {idleWarning && (
        <p role="alert" className="tm-idle">
          Sans activité, vous serez déconnecté dans moins de 2 minutes. Touchez l’écran pour rester connecté.
        </p>
      )}
      <main className="tm-page">
        <header className="tm-head">
          <Link to="/" title="Ouvrir le site">
            <img src={theme === 'dark' ? '/logo-mark-dark.png' : '/logo-mark.png'} alt="Ouvrir le site Jappo Dundu" />
          </Link>
          <h1>Tableau de bord</h1>
          <p className="tm-state" role="status" data-down={isError || undefined}>
            {ready && (
              <>
                <i aria-hidden="true" />
                {isError
                  ? 'Serveur injoignable'
                  : `Serveur en marche, ${online ? `${formatNumber(online)} en ligne` : 'personne en ligne'}`}
              </>
            )}
          </p>
          <div className="tm-choice" role="group" aria-label="Période" ref={periodsRef}>
            <i ref={periodMarkerRef} aria-hidden="true" />
            {PERIODS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={value === period} onClick={() => setPeriod(value)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="tm-round" onClick={toggleTheme} title="Clair ou sombre" aria-label="Changer entre clair et sombre">
            <Contrast aria-hidden="true" />
          </button>
          <button type="button" className="tm-round" onClick={logout} title="Se déconnecter" aria-label="Se déconnecter">
            <LogOut aria-hidden="true" />
          </button>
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
                {figures.map(({ id, name, value, suffix, extra }) => (
                  <button key={id} type="button" aria-pressed={id === figure.id} onClick={() => setFigureId(id)}>
                    <span className="tm-n">{value === null ? '—' : <CountUp value={value} format={withSuffix(suffix)} />}</span>
                    {name} {extra && <em>{extra}</em>}
                  </button>
                ))}
                <i ref={figureMarkerRef} aria-hidden="true" />
              </div>
              <UsageChart id={`${figure.id}-${data.period}`} curve={figure.curve} name={figure.name} portrait={portrait} />
              <div className="tm-frame">
                <div className="tm-donor" ref={portrait}>
                  <img src="/images/team/donor-phone.webp" alt="" />
                  <div className="tm-phone" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M12 2.2c3.6 4.3 6.6 8 6.6 12a6.6 6.6 0 0 1-13.2 0c0-4 3-7.7 6.6-12z" />
                    </svg>
                    <span className="tm-n">
                      {figure.value === null ? '—' : <CountUp value={figure.value} format={withSuffix(figure.suffix)} />}
                    </span>
                    <span>{figure.caption}</span>
                  </div>
                </div>
              </div>
            </section>

            <div className="tm-row">
              <FacilitiesCard facilities={data.facilities} />

              <section className="tm-card tm-blood" aria-labelledby="tm-blood">
                <h2 id="tm-blood">Demandes de sang</h2>
                <img src="/images/team/blood-bag.webp" alt="" />
                <span className="tm-n">
                  {allRequests ? <CountUp value={Math.round((requests[0] / allRequests) * 100)} format={withSuffix('\u00a0%')} /> : '—'}
                </span>
                <div className="tm-parts" aria-hidden="true">
                  {requests.map((value, i) => value > 0 && <i key={i} style={{ flexGrow: value, background: `var(--tm-${i + 1})` }} />)}
                </div>
                <ul>
                  {['Satisfaites', 'Ouvertes', 'Annulées'].map((label, i) => (
                    <li key={label}>
                      <i aria-hidden="true" style={{ background: `var(--tm-${i + 1})` }} />
                      {label}
                      <b>{formatNumber(requests[i])}</b>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="tm-card tm-activity" aria-labelledby="tm-activity">
                <h2 id="tm-activity">
                  Activité <small>{periodLabel}</small>
                </h2>
                <ul>
                  {activityRows(data.activity).map(({ key, label, value, share }) => (
                    <li key={key}>
                      {label}
                      <i aria-hidden="true" style={{ width: `${share * 100}%`, opacity: value ? 1 : 0.25 }} />
                      <b>{formatNumber(value)}</b>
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
                      {ACCOUNT_LABELS[role]}
                      <small>{plural(active, 'actif')}</small>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
