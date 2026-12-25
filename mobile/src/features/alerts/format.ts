/**
 * Libellés et ordre d'affichage des demandes (écran Alertes).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { Linking, Platform } from 'react-native'
import type { TextTone } from '@/components/ui/Text'
import { deadline } from '@/lib/dates'
import type { FacilitySummary, NearbyRequest, ResponseStatus, Urgency } from '@/types/api'

export const URGENCY: Record<Urgency, { label: string; tone: TextTone }> = {
  critical: { label: 'Critique', tone: 'brand' },
  urgent: { label: 'Urgente', tone: 'warning' },
  normal: { label: 'Normale', tone: 'muted' },
}

export const RESPONSE_LABEL: Partial<Record<ResponseStatus, string>> = {
  accepted: 'On vous attend',
  declined: 'Déclinée',
  cancelled: 'Désistement',
}

const RANK: Record<string, number> = { accepted: 0, none: 1, cancelled: 2, declined: 3 }

/**
 * Engagements en cours d'abord (le donneur doit s'y rendre), puis les
 * demandes sans réponse, puis celles écartées ; à rang égal, l'ordre du
 * serveur (distance) est conservé.
 */
export function sortRequests(requests: readonly NearbyRequest[]) {
  return requests
    .map((request, index) => ({ request, index }))
    .sort((a, b) => RANK[a.request.my_response ?? 'none'] - RANK[b.request.my_response ?? 'none'] || a.index - b.index)
    .map(({ request }) => request)
}

/** Intitulé de l'appel en tête de l'écran Alertes (maquette : « Appel urgent »). */
export const APPEAL: Record<Urgency, string> = {
  critical: 'Appel critique',
  urgent: 'Appel urgent',
  normal: 'Appel aux donneurs',
}

/**
 * Demande mise en avant en tête de l'écran : la première de la liste triée
 * (engagement en cours, sinon la plus proche sans réponse), jamais une demande
 * déclinée. Les autres suivent dans « Autres appels ».
 */
export function splitFeatured(sorted: readonly NearbyRequest[]) {
  const first = sorted[0]
  if (!first || first.my_response === 'declined') return { featured: null, others: [...sorted] }
  return { featured: first, others: sorted.slice(1) }
}

/** Échéance à la française : « avant 15 h », « avant demain 8 h 30 », « avant le 14 mars ». */
export function spokenDeadline(value: string, now = new Date()) {
  return deadline(value, now).replace(/(\d{2}):(\d{2})/, (_, h: string, m: string) => `${Number(h)} h${m === '00' ? '' : ` ${m}`}`)
}

/** Sigles d'usage des centres hospitaliers (« Centre Hospitalier Universitaire de Fann » → « CHU de Fann »). */
const HOSPITAL_ACRONYMS: [RegExp, string][] = [
  [/^Centre Hospitalier Universitaire\s+/i, 'CHU'],
  [/^Centre Hospitalier National\s+/i, 'CHN'],
  [/^Centre Hospitalier Régional\s+/i, 'CHR'],
]

/**
 * Nom court d'un établissement : « Centre … (CNTS) » à Dakar devient « CNTS de Dakar »,
 * « Centre Hospitalier Universitaire de Fann » devient « CHU de Fann ».
 */
export function shortFacilityName(facility: { name: string; city?: string | null }, separator = ' ') {
  const acronym = facility.name.match(/\(([A-ZÉÈ]{2,8})\)\s*$/)?.[1]
  if (acronym) return facility.city ? `${acronym}${separator}de ${facility.city}` : acronym
  for (const [prefix, short] of HOSPITAL_ACRONYMS) {
    if (prefix.test(facility.name)) return `${short}${separator}${facility.name.replace(prefix, '')}`
  }
  return facility.name
}

/** Quartier d'un établissement (dernière partie de l'adresse : « …, Fann »), sinon la ville. */
export function facilityDistrict(facility: { address?: string | null; city?: string | null }) {
  const last = facility.address?.split(',').pop()?.trim()
  return last || facility.city || ''
}

/** Demandes qui attendent une réponse (badge de l'onglet). */
export const pendingCount = (requests: readonly NearbyRequest[] | undefined) =>
  requests?.filter((request) => !request.my_response || request.my_response === 'cancelled').length ?? 0

export const units = (n: number) => `${n} poche${n > 1 ? 's' : ''}`

/** Lieu à rejoindre : un établissement de santé ou un centre de don. */
export type Place = Pick<FacilitySummary, 'name' | 'latitude' | 'longitude'> & { city?: string }

/** Itinéraire dans l'application de cartes du téléphone. */
export function openDirections(place: Place) {
  const label = encodeURIComponent(place.name)
  const { latitude: lat, longitude: lon } = place
  const url =
    lat == null || lon == null
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.city ?? ''}`.trim())}`
      : Platform.OS === 'ios'
        ? `maps:?daddr=${lat},${lon}&q=${label}`
        : Platform.OS === 'android'
          ? `geo:${lat},${lon}?q=${lat},${lon}(${label})`
          : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`
  Linking.openURL(url).catch(() => undefined)
}

export function callFacility(phone: string) {
  Linking.openURL(`tel:${phone.replace(/\s/g, '')}`).catch(() => undefined)
}
