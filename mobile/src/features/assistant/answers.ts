/**
 * Assistant vocal : quatre questions, posées en touchant une image ou de vive
 * voix (micro, voir voiceQuestion.ts), réponses lues avec les enregistrements
 * wolof (écrites en français si le donneur a choisi le français). Aucune
 * réponse n'est inventée : chacune vient des données de l'application (centre
 * le plus proche, aptitude calculée par le serveur, alertes) et de phrases
 * enregistrées.
 *
 * Une question n'apparaît que si sa voix est enregistrée (comme le bouton 🔊
 * des alertes) : un donneur qui ne lit pas n'a pas d'image muette.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import type { AudioSource } from 'expo-audio'
import type { IconName } from '@/components/ui/Icon'
import { WOLOF_CLIPS } from '@/features/voice/clips'
import { ASSISTANT_CLIP, CENTER_CLIP, ELIGIBILITY_CLIPS, URGENCY_CLIP } from '@/features/voice/keys'
import { alertVoice, type Clips, eligibilityClip, facilityClip, playable } from '@/features/voice/messages'
import type { DonorProfile, NearbyFacility, NearbyRequest, Urgency } from '@/types/api'

export type Question = 'where' | 'eligibility' | 'prepare' | 'alerts'

export const QUESTIONS: readonly { id: Question; icon: IconName; label: string; wolof: string }[] = [
  { id: 'where', icon: 'pin', label: 'Où donner ?', wolof: 'Fan laa mën joxe ?' },
  { id: 'eligibility', icon: 'check', label: 'Puis-je donner ?', wolof: 'Ndax mën naa joxe ?' },
  { id: 'prepare', icon: 'glass', label: 'Me préparer', wolof: 'Naka laay waajalee ?' },
  { id: 'alerts', icon: 'bell', label: 'Alertes', wolof: 'Ana alerte yi ?' },
]

/**
 * Phrases des messages fixes, écrites dans les bulles de l'assistant : mêmes
 * mots que les enregistrements (voir assets/audio/wo/TEXTES_A_ENREGISTRER.md).
 * L'accueil n'affiche que sa première phrase ; la voix donne le mode d'emploi.
 */
export const ASSISTANT_LINES = {
  greeting: { wolof: 'Salaam aleekum ! Lan nga bëgg xam ?', french: 'Bonjour ! Que voulez-vous savoir ?' },
  notUnderstood: {
    wolof: 'Baal ma, dégguma la bu baax. Téyeel micro bi te waxaat, walla bësal benn ci image yi.',
    french: 'Pardon, je ne vous ai pas bien compris. Maintenez le micro et répétez, ou touchez une des images.',
  },
  unavailable: { wolof: 'Léegi, mënuma dégg sa baat. Bësal benn ci image yi.' },
} as const

/**
 * Le donneur a choisi le français : l'assistant écrit en français (aucun
 * enregistrement wolof n'est lu). Réponses des images : mêmes phrases que le
 * serveur (BASE_FRENCH dans backend/assistant/donor_assistant.py), la carte
 * donne le détail.
 */
export const FRENCH_LINES = {
  greeting: { text: 'Bonjour ! Que voulez-vous savoir ?', hint: 'Parlez au micro, écrivez votre question ou touchez une image.' },
  notUnderstood: 'Pardon, je ne vous ai pas bien compris. Reformulez votre question, ou touchez une image.',
  nothingHeard: 'Je n’ai rien entendu. Maintenez le micro et parlez, ou écrivez votre question.',
  answers: {
    where: 'Voici le centre le plus proche de vous.',
    eligibility: 'Voici où vous en êtes pour le don.',
    prepare: 'Voici comment vous préparer au don.',
    alerts: 'Voici les alertes près de vous.',
  } satisfies Record<Question, string>,
} as const

const has = (clips: Clips, key: keyof Clips) => clips[key] != null

/**
 * À l'ouverture, la question mise en avant (« Pour vous ») d'après la situation
 * du donneur : apte et une demande urgente près de lui → Alertes ; apte →
 * Où donner ? ; pas encore apte → Puis-je donner ? (date du prochain don).
 */
export function featuredQuestion(
  donor: Pick<DonorProfile, 'is_eligible'>,
  urgent: Pick<NearbyRequest, 'urgency'> | null,
  available: readonly Question[]
): Question | null {
  const pick: Question = donor.is_eligible ? (urgent && urgent.urgency !== 'normal' ? 'alerts' : 'where') : 'eligibility'
  return available.includes(pick) ? pick : null
}

/** Une question est proposée quand sa réponse peut être dite. */
export function isAvailable(question: Question, clips: Clips = WOLOF_CLIPS) {
  switch (question) {
    case 'where':
      // « Le centre le plus proche est à l'écran » : vaut pour tous les centres.
      return has(clips, ASSISTANT_CLIP.otherCenter)
    case 'eligibility':
      return ELIGIBILITY_CLIPS.some((key) => has(clips, key))
    case 'prepare':
      return has(clips, ASSISTANT_CLIP.prepare)
    case 'alerts':
      return has(clips, ASSISTANT_CLIP.noAlert) || Object.values(URGENCY_CLIP).some((key) => has(clips, key))
  }
}

export const availableQuestions = (clips: Clips = WOLOF_CLIPS) => QUESTIONS.filter((q) => isAvailable(q.id, clips))

/** Accueil : celui qui présente le micro quand il est disponible et enregistré, sinon l'accueil des images. */
export function welcomeVoice(clips: Clips = WOLOF_CLIPS, withMic = false) {
  const key = withMic && has(clips, ASSISTANT_CLIP.welcomeMic) ? ASSISTANT_CLIP.welcomeMic : ASSISTANT_CLIP.welcome
  return playable([key], [key], clips)
}

/** Micro : demande d'accord, question non comprise, service indisponible. */
export const consentVoice = (clips: Clips = WOLOF_CLIPS) => playable([ASSISTANT_CLIP.consent], [ASSISTANT_CLIP.consent], clips)
export const notUnderstoodVoice = (clips: Clips = WOLOF_CLIPS) =>
  playable([ASSISTANT_CLIP.notUnderstood], [ASSISTANT_CLIP.notUnderstood], clips)
export const unavailableVoice = (clips: Clips = WOLOF_CLIPS) => playable([ASSISTANT_CLIP.unavailable], [ASSISTANT_CLIP.unavailable], clips)

/** « Le centre le plus proche est… » : nom enregistré de l'établissement, sinon null. */
export function centerClip(name: string) {
  const facility = facilityClip(name)
  return facility ? CENTER_CLIP[facility] : null
}

/** Centre le plus proche, puis « appuyez sur le bouton rouge pour voir le chemin ». */
export function whereVoice(center: Pick<NearbyFacility, 'name'>, clips: Clips = WOLOF_CLIPS) {
  const specific = centerClip(center.name)
  const name = specific && has(clips, specific) ? specific : ASSISTANT_CLIP.otherCenter
  return playable([name, ASSISTANT_CLIP.itinerary], [name], clips)
}

/** Position inconnue : pourquoi elle est nécessaire. */
export const locationVoice = (clips: Clips = WOLOF_CLIPS) => playable([ASSISTANT_CLIP.location], [ASSISTANT_CLIP.location], clips)

/** Aptitude seule (sans l'explication d'une minute de l'accueil). */
export function eligibilityAnswerVoice(
  donor: Pick<DonorProfile, 'is_eligible' | 'is_available' | 'ineligibility_reasons'>,
  clips: Clips = WOLOF_CLIPS
) {
  const key = eligibilityClip(donor)
  return key ? playable([key], [key], clips) : []
}

export const prepareVoice = (clips: Clips = WOLOF_CLIPS) => playable([ASSISTANT_CLIP.prepare], [ASSISTANT_CLIP.prepare], clips)

const URGENCY_RANK: Record<Urgency, number> = { critical: 0, urgent: 1, normal: 2 }

/** Demande la plus grave (à gravité égale, la plus proche : ordre du serveur), hors demandes déclinées. */
export function mostUrgent<T extends Pick<NearbyRequest, 'urgency' | 'my_response'>>(requests: readonly T[]): T | null {
  return (
    requests
      .map((request, index) => ({ request, index }))
      .filter(({ request }) => request.my_response !== 'declined')
      .sort((a, b) => URGENCY_RANK[a.request.urgency] - URGENCY_RANK[b.request.urgency] || a.index - b.index)[0]
      ?.request ?? null
  )
}

/** L'alerte la plus grave, ou « aucune alerte pour le moment ». */
export function alertsVoice(request: Pick<NearbyRequest, 'urgency' | 'blood_group' | 'facility'> | null, clips: Clips = WOLOF_CLIPS) {
  return request ? alertVoice(request, clips) : playable([ASSISTANT_CLIP.noAlert], [ASSISTANT_CLIP.noAlert], clips)
}

/** Ce que l'écran sait au moment de répondre. */
export interface AnswerContext {
  hasOrigin: boolean
  locating: boolean
  centersLoading: boolean
  nearest: Pick<NearbyFacility, 'id' | 'name'> | null
  alertsLoading: boolean
  urgent: Pick<NearbyRequest, 'id' | 'urgency' | 'blood_group' | 'facility'> | null
  donor: Pick<DonorProfile, 'is_eligible' | 'is_available' | 'ineligibility_reasons'>
}

/**
 * Réponse vocale à une question. `key` change quand la réponse change (autre
 * centre, nouvelle alerte) ; null tant que les données arrivent. L'écran lit
 * la réponse à chaque nouvelle clé, pas à chaque rafraîchissement.
 */
export function answerFor(question: Question, s: AnswerContext, clips: Clips = WOLOF_CLIPS): { key: string | null; sources: AudioSource[] } {
  const wait = { key: null, sources: [] }
  switch (question) {
    case 'where':
      if (!s.hasOrigin) return s.locating ? wait : { key: 'where:location', sources: locationVoice(clips) }
      if (s.centersLoading) return wait
      return s.nearest ? { key: `where:${s.nearest.id}`, sources: whereVoice(s.nearest, clips) } : { key: 'where:none', sources: [] }
    case 'eligibility':
      return { key: 'eligibility', sources: eligibilityAnswerVoice(s.donor, clips) }
    case 'prepare':
      return { key: 'prepare', sources: prepareVoice(clips) }
    case 'alerts':
      if (!s.hasOrigin) return s.locating ? wait : { key: 'alerts:location', sources: locationVoice(clips) }
      if (s.alertsLoading) return wait
      return { key: `alerts:${s.urgent?.id ?? 'none'}`, sources: alertsVoice(s.urgent, clips) }
  }
}
