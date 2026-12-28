/** Traduit la réponse de l'API en chiffres et courbes affichables. */
import type { TeamDashboard, TeamPeriod, TeamSeries } from '@/types/api'

export const PERIODS: { value: TeamPeriod; label: string }[] = [
  { value: '7', label: '7 jours' },
  { value: '30', label: '30 jours' },
  { value: 'all', label: 'Tout' },
]

export interface Curve {
  /** Ce que compte la courbe, au singulier : « session », « compte »… */
  unit: string
  points: { tick: string; label: string; total: number; parts: [number, number] }[]
  groups: [string, string]
  /** Courbe cumulée : le point mis en avant est le dernier, pas le plus haut. */
  cumulative?: boolean
}

export interface Figure {
  id: 'peak' | 'users' | 'active' | 'sessions' | 'actions'
  name: string
  /** Libellé sous le chiffre, sur l'écran du téléphone. */
  caption: string
  value: number | null
  suffix?: string
  extra?: string
  curve: Curve
}

const number = (value: number) => value.toLocaleString('fr-FR')
export const plural = (value: number, word: string) => `${number(value)} ${word}${value > 1 ? 's' : ''}`
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** Midi : la date ne change pas, quel que soit le fuseau du poste. */
const noon = (day: string) => new Date(`${day}T12:00:00`)
export const shortDate = (day: string) => noon(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })

const PEOPLE: [string, string] = ['donneurs', 'personnel']
const DOMAINS: [string, string] = ['sang', 'lits']

function fromSeries(series: TeamSeries, unit: string, groups: [string, string], keys: [string, string], cumulative = false): Curve {
  const monthly = series.unit === 'month'
  return {
    unit,
    groups,
    cumulative,
    points: series.points.map((point) => {
      const parts: [number, number] = [Number(point[keys[0]] ?? 0), Number(point[keys[1]] ?? 0)]
      const day = noon(point.date)
      return {
        tick: monthly ? day.toLocaleDateString('fr-FR', { month: 'short' }) : shortDate(point.date),
        label: capital(
          day.toLocaleDateString('fr-FR', monthly ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' }),
        ),
        // Un compte est donneur ou personnel, jamais les deux : la somme ne compte personne deux fois.
        total: parts[0] + parts[1],
        parts,
      }
    }),
  }
}

export function toFigures(data: TeamDashboard): Figure[] {
  const hours: Curve = {
    unit: 'session',
    groups: PEOPLE,
    points: data.hours.map(({ hour, donors, staff }) => ({
      tick: `${hour} h`,
      label: `Entre ${hour} h et ${hour === 23 ? 'minuit' : `${hour + 1} h`}`,
      total: donors + staff,
      parts: [donors, staff],
    })),
  }
  const busiest = highlight(hours)
  const people: [string, string] = ['donors', 'staff']
  return [
    {
      id: 'peak',
      name: 'Heure de pointe',
      caption: 'heure de pointe',
      value: hours.points[busiest]?.total ? data.hours[busiest].hour : null,
      suffix: ' h',
      curve: hours,
    },
    {
      id: 'users',
      name: 'Utilisateurs',
      caption: data.users.total > 1 ? 'utilisateurs' : 'utilisateur',
      value: data.users.total,
      extra: data.users.new ? `+${number(data.users.new)}` : undefined,
      curve: fromSeries(data.users.series, 'compte', PEOPLE, people, true),
    },
    {
      id: 'active',
      name: 'Actifs',
      caption: data.active.total > 1 ? 'personnes actives' : 'personne active',
      value: data.active.total,
      curve: fromSeries(data.active.series, 'personne', PEOPLE, people),
    },
    {
      id: 'sessions',
      name: 'Sessions',
      caption: data.sessions.total > 1 ? 'sessions' : 'session',
      value: data.sessions.total,
      curve: fromSeries(data.sessions.series, 'session', PEOPLE, people),
    },
    {
      id: 'actions',
      name: 'Actions',
      caption: data.actions.total > 1 ? 'actions' : 'action',
      value: data.actions.total,
      curve: fromSeries(data.actions.series, 'action', DOMAINS, ['blood', 'beds']),
    },
  ]
}

/** Point mis en avant quand personne ne survole la courbe : le pic, ou le dernier d'un cumul. */
export function highlight({ points, cumulative }: Pick<Curve, 'points' | 'cumulative'>): number {
  if (cumulative) return points.length - 1
  return points.reduce((best, point, i) => (point.total > points[best].total ? i : best), 0)
}

/** Nom court d'un établissement : « Centre National de Transfusion Sanguine (CNTS) » → « CNTS ». */
export function shortFacilityName(name: string): string {
  const acronym = name.match(/\(([A-ZÉÈ]{2,})\)/)
  if (acronym) return acronym[1]
  return name
    .replace(/^Centre Hospitalier Universitaire/i, 'CHU')
    .replace(/^Centre Hospitalier National/i, 'CHN')
    .replace(/^Hôpital Général /i, 'Hôpital ')
    .replace(/ de Dakar$/i, '')
}

const ACTIVITY_LABELS: Record<keyof TeamDashboard['activity'], string> = {
  responses: 'Réponses',
  requests: 'Demandes',
  orders: 'Poches',
  reservations: 'Lits réservés',
  signups: 'Inscriptions',
  donations: 'Dons',
}

export function activityRows(activity: TeamDashboard['activity']) {
  const rows = (Object.keys(ACTIVITY_LABELS) as (keyof typeof ACTIVITY_LABELS)[])
    .map((key) => ({ key, label: ACTIVITY_LABELS[key], value: activity[key] }))
    .sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...rows.map((row) => row.value))
  return rows.map((row) => ({ ...row, share: row.value / max }))
}

export const ACCOUNT_LABELS: Record<TeamDashboard['accounts'][number]['role'], string> = {
  donor: 'Donneurs',
  blood_manager: 'Équipes sang',
  bed_manager: 'Équipes lits',
  hospital_staff: 'Hôpitaux',
  admin: 'Ministère',
  other: 'Sans rôle',
}
