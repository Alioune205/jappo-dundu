/**
 * Contenus d'information du donneur. Source : Centre National de Transfusion
 * Sanguine (cnts.gouv.sn, consulté le 6 octobre 2026).
 */
import type { IconName } from '@/components/ui/Icon'

/** Un don de sang total sert jusqu'à trois patients (globules rouges, plasma, plaquettes). */
export const LIVES_PER_DONATION = 3

export const WHY_DONATE: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'heart',
    title: 'Sauver des vies',
    text: 'Un seul don peut aider jusqu’à trois patients : globules rouges, plasma et plaquettes sont séparés.',
  },
  {
    icon: 'hospital',
    title: 'Des besoins chaque jour',
    text: 'Accidents, accouchements, anémies, chirurgie, cancers : les hôpitaux ont besoin de sang tous les jours.',
  },
  {
    icon: 'clock',
    title: 'Un geste simple',
    text: 'Environ 45 minutes en tout, dont une dizaine pour le prélèvement, après un entretien médical confidentiel.',
  },
  {
    icon: 'shield',
    title: 'Sans risque pour vous',
    text: 'Le matériel est stérile et à usage unique. Votre corps reconstitue le volume prélevé en quelques jours.',
  },
]

export const DONOR_CONDITIONS = [
  'Avoir entre 18 et 60 ans',
  'Peser au moins 50 kg',
  'Être en bonne santé le jour du don',
  'Hommes : 3 mois entre deux dons, 4 dons par an au plus',
  'Femmes : 4 mois entre deux dons, 3 dons par an au plus',
]

export interface DonationDrive {
  id: string
  title: string
  date: string
  /** « 22 déc. » : ligne « Prochaine collecte » de l'accueil. */
  shortDate: string
  time: string
  location: string
  city: string
  /** Position de la collecte (carte de l'écran Centres), si le centre l'a donnée. */
  latitude: number | null
  longitude: number | null
  target: string
  organizer: string
  tag: string
}

/** Collecte publiée par un centre (GET /api/sang/drives/). */
export interface ApiBloodDrive {
  id: number
  title: string
  location: string
  city: string
  latitude: number | null
  longitude: number | null
  starts_at: string
  ends_at: string
  target_units: number | null
  notes: string
  organizer: { name: string }
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Dakar' })
const shortDayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Africa/Dakar' })
const hourFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' })

/** Collecte de l'API mise en forme pour la carte de l'accueil. */
export function toDonationDrive(drive: ApiBloodDrive): DonationDrive {
  const day = dayFormat.format(new Date(drive.starts_at))
  return {
    id: String(drive.id),
    title: drive.title,
    date: day.charAt(0).toUpperCase() + day.slice(1),
    shortDate: shortDayFormat.format(new Date(drive.starts_at)),
    time: `De ${hourFormat.format(new Date(drive.starts_at))} à ${hourFormat.format(new Date(drive.ends_at))}`,
    location: drive.location,
    city: drive.city,
    latitude: drive.latitude ?? null,
    longitude: drive.longitude ?? null,
    target: drive.target_units ? `Objectif : ${drive.target_units} poches` : drive.notes,
    organizer: `Organisé par ${drive.organizer.name}`,
    tag: 'Collecte',
  }
}

/**
 * Contenu du QR code de la carte : le code aléatoire du donneur (jamais son
 * identifiant interne, qui permettrait de parcourir l'annuaire). Le centre de
 * don le lit avec une douchette dans l'interface web (« Enregistrer un don »).
 */
export const cardQrPayload = (cardCode: string) => `JAPPODUNDU:DONNEUR:${cardCode}`
