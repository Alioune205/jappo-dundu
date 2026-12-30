/** Traduit la réponse de l'API en chiffres et courbes affichables. */
import type { TeamActivityKey, TeamDashboard, TeamMetric, TeamOpenRequest, TeamPeriod } from '@/types/api'

export const PERIODS: { value: TeamPeriod; label: string }[] = [
  { value: '7', label: '7 jours' },
  { value: '30', label: '30 jours' },
  { value: 'all', label: 'Tout' },
]

export interface Curve {
  /** Ce que compte la courbe, au singulier : « session », « compte »… */
  unit: string
  points: { tick: string; label: string; total: number; parts?: [number, number] }[]
  groups: [string, string]
  previous: number[] | null
  /** Courbe cumulée : le point mis en avant est le dernier, pas le plus haut. */
  cumulative?: boolean
}

export interface Figure {
  id: 'peak' | 'users' | 'active' | 'sessions' | 'actions'
  name: string
  value: number | null
  suffix?: string
  change: number | null
  curve: Curve
}

export const ACTIVITIES: Record<TeamActivityKey, { label: string; unit: string }> = {
  responses: { label: 'Réponses', unit: 'réponse' },
  requests: { label: 'Demandes', unit: 'demande' },
  orders: { label: 'Poches', unit: 'commande' },
  reservations: { label: 'Lits réservés', unit: 'réservation' },
  signups: { label: 'Inscriptions', unit: 'inscription' },
  donations: { label: 'Dons', unit: 'don' },
}

export const ACCOUNT_LABELS: Record<TeamDashboard['accounts'][number]['role'], string> = {
  donor: 'Donneurs',
  blood_manager: 'Équipes sang',
  bed_manager: 'Équipes lits',
  hospital_staff: 'Hôpitaux',
  admin: 'Ministère',
  other: 'Sans rôle',
}

const number = (value: number) => value.toLocaleString('fr-FR')
export const plural = (value: number, word: string) => `${number(value)} ${word}${value > 1 ? 's' : ''}`
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** Midi : la date ne change pas, quel que soit le fuseau du poste. */
const noon = (day: string) => new Date(`${day}T12:00:00`)
export const shortDate = (day: string) => noon(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const PEOPLE: [string, string] = ['donneurs', 'personnel']

function toCurve(metric: TeamMetric, unit: string, groups: [string, string] = PEOPLE, cumulative = false): Curve {
  const monthly = metric.unit === 'month'
  return {
    unit,
    groups,
    cumulative,
    previous: metric.previous,
    points: metric.points.map(({ date, value, parts }) => {
      const day = noon(date)
      return {
        tick: day.toLocaleDateString('fr-FR', monthly ? { month: 'short' } : { day: 'numeric', month: 'short' }),
        label: capital(day.toLocaleDateString('fr-FR', monthly ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' })),
        total: value,
        parts,
      }
    }),
  }
}

export function toFigures(data: TeamDashboard, activity: TeamActivityKey | null): Figure[] {
  const hours: Curve = {
    unit: 'session',
    groups: PEOPLE,
    previous: null,
    points: data.hours.map(({ hour, value, parts }) => ({ tick: `${hour} h`, label: `Entre ${hour} h et ${hour === 23 ? 'minuit' : `${hour + 1} h`}`, total: value, parts })),
  }
  const busiest = highlight(hours)
  const chosen = activity ? data.activity[activity] : data.actions
  return [
    { id: 'peak', name: 'Heure de pointe', value: hours.points[busiest]?.total ? data.hours[busiest].hour : null, suffix: ' h', change: null, curve: hours },
    { id: 'users', name: 'Utilisateurs', value: data.users.total, change: data.users.change, curve: toCurve(data.users, 'compte', PEOPLE, true) },
    { id: 'active', name: 'Actifs', value: data.active.total, change: data.active.change, curve: toCurve(data.active, 'personne') },
    { id: 'sessions', name: 'Sessions', value: data.sessions.total, change: data.sessions.change, curve: toCurve(data.sessions, 'session') },
    {
      id: 'actions',
      name: activity ? ACTIVITIES[activity].label : 'Actions',
      value: chosen.total,
      change: chosen.change,
      curve: toCurve(chosen, activity ? ACTIVITIES[activity].unit : 'action', ['sang', 'lits']),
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

export function activityRows(activity: TeamDashboard['activity']) {
  const rows = (Object.keys(ACTIVITIES) as TeamActivityKey[]).map((key) => ({ key, label: ACTIVITIES[key].label, value: activity[key].total })).sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...rows.map((row) => row.value))
  return rows.map((row) => ({ ...row, share: row.value / max }))
}

export const BEFORE: Record<TeamPeriod, string> = { '7': '7 jours d’avant', '30': '30 jours d’avant', all: '' }
/** « +16 » ou « −3 ». */
export const signed = (change: number) => `${change > 0 ? '+' : change < 0 ? '−' : ''}${number(Math.abs(change))}`

const RANK = { critical: 0, urgent: 1, normal: 2 }
export const URGENCY = { critical: 'Critique', urgent: 'Urgente', normal: '' }
/** Les plus graves d'abord, puis les plus anciennes. */
export const byUrgency = (a: TeamOpenRequest, b: TeamOpenRequest) => RANK[a.urgency] - RANK[b.urgency] || a.since.localeCompare(b.since)
export const daysSince = (day: string, today: string) => Math.round((noon(today).getTime() - noon(day).getTime()) / 864e5)
export const forDays = (days: number) => (days < 1 ? 'aujourd’hui' : `depuis ${days} jour${days > 1 ? 's' : ''}`)
