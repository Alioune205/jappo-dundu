import { formatDate, fromIsoDate } from '@/lib/dates'
import type { DonorProfile } from '@/types/api'

type Status = Pick<DonorProfile, 'is_eligible' | 'next_eligible_date' | 'ineligibility_reasons'>

/** Phrase de « Ma carte » : le donneur peut-il donner, et sinon quand (accent en rouge) ou pourquoi. */
export function donationStatus(donor: Status, now = new Date()): { lead: string; accent: string; reason?: string } {
  if (donor.is_eligible) return { lead: 'Vous pouvez donner', accent: 'aujourd’hui.' }
  const next = donor.next_eligible_date ? fromIsoDate(donor.next_eligible_date) : null
  if (next && next > now) return { lead: 'Prochain don', accent: `le ${formatDate(next)}.` }
  return { lead: 'Pas de don', accent: 'pour le moment.', reason: donor.ineligibility_reasons[0] }
}
