/**
 * Historique : dons effectués et réponses aux demandes, fusionnés et
 * regroupés par année, le plus récent d'abord.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { fromIsoDate, monthLabel } from '@/lib/dates'
import type { History } from '@/lib/queries'
import type { BloodGroup, FacilitySummary, ResponseStatus } from '@/types/api'

export interface TimelineItem {
  key: string
  kind: 'donation' | 'response'
  /** Date affichée et triée (ISO, jour ou horodatage). */
  date: string
  facility: FacilitySummary
  status: ResponseStatus
  bloodGroup?: BloodGroup
  /** Don fait en réponse à un appel (sinon don spontané). */
  fromRequest?: boolean
}

export interface TimelineSection {
  title: string
  data: TimelineItem[]
}

/** Ce que montre la liste : tout, les dons seuls ou les réponses aux appels seules. */
export type TimelineFilter = 'all' | 'donations' | 'responses'

const toTime = (iso: string) => (iso.length > 10 ? new Date(iso) : fromIsoDate(iso))?.getTime() ?? 0

export function buildTimeline({ donations, responses }: History, filter: TimelineFilter = 'all'): TimelineSection[] {
  // Un don lié à une demande et la réponse « don effectué » décrivent le même geste : on garde le don.
  const donatedRequests = new Set(donations.map((d) => d.blood_request).filter((id): id is number => id !== null))
  const items: TimelineItem[] = [
    ...(filter === 'responses' ? [] : donations).map((d) => ({
      key: `d${d.id}`,
      kind: 'donation' as const,
      date: d.donated_on,
      facility: d.facility,
      status: 'donated' as const,
      fromRequest: d.blood_request !== null,
    })),
    ...(filter === 'donations' ? [] : responses)
      .filter((r) => !(r.status === 'donated' && donatedRequests.has(r.blood_request.id)))
      .map((r) => ({
        key: `r${r.id}`,
        kind: 'response' as const,
        date: r.updated_at,
        facility: r.blood_request.facility,
        status: r.status,
        bloodGroup: r.blood_request.blood_group,
      })),
  ].sort((a, b) => toTime(b.date) - toTime(a.date))

  const sections: TimelineSection[] = []
  for (const item of items) {
    const title = String(new Date(toTime(item.date)).getFullYear())
    const last = sections[sections.length - 1]
    if (last?.title === title) last.data.push(item)
    else sections.push({ title, data: [item] })
  }
  return sections
}

/** « avril 2025 » : mois du premier don enregistré, ou null sans don. */
export function firstDonationMonth(donations: History['donations']) {
  const first = donations.reduce<string | null>((min, d) => (min === null || d.donated_on < min ? d.donated_on : min), null)
  const date = fromIsoDate(first)
  return date ? monthLabel(date).toLowerCase() : null
}
