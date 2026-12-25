import {
  type AnswerContext,
  alertsVoice,
  answerFor,
  availableQuestions,
  centerClip,
  mostUrgent,
  orderedQuestions,
  QUESTIONS,
  recordedLine,
  whereVoice,
} from '@/features/assistant/answers'
import type { ClipKey } from '@/features/voice/keys'
import type { NearbyRequest } from '@/types/api'

/** Enregistrements simulés : la « source » est le nom du morceau. */
const clips = (...keys: ClipKey[]) => Object.fromEntries(keys.map((key) => [key, key])) as Record<ClipKey, string>

const request = (id: number, urgency: NearbyRequest['urgency'], my_response: NearbyRequest['my_response'] = null) => ({
  id,
  urgency,
  my_response,
  blood_group: 'O-' as const,
  facility: { id: 1, name: 'Centre Hospitalier Universitaire de Fann', city: 'Dakar', region: 'dakar' as const, latitude: null, longitude: null },
})

const context = (extra: Partial<AnswerContext> = {}): AnswerContext => ({
  hasOrigin: true,
  locating: false,
  centersLoading: false,
  nearest: { id: 7, name: 'Hôpital Principal de Dakar' },
  alertsLoading: false,
  urgent: null,
  donor: { is_eligible: true, is_available: true, ineligibility_reasons: [] },
  ...extra,
})

describe('questions proposées', () => {
  it('aucune voix enregistrée : aucune question (donc pas de bouton sur l’accueil)', () => {
    expect(availableQuestions(clips())).toEqual([])
  })

  it('une question apparaît dès que sa réponse peut être dite', () => {
    expect(availableQuestions(clips('peut_donner', 'urgent')).map((q) => q.id)).toEqual(['eligibility', 'alerts'])
    expect(availableQuestions(clips('centre_proche_autre', 'assistant_preparation')).map((q) => q.id)).toEqual(['where', 'prepare'])
  })
})

describe('« Pour vous » à l’ouverture', () => {
  const eligible = { is_eligible: true }

  it('selon la situation du donneur : alerte proche, sinon où donner, sinon quand redonner', () => {
    const first = (...args: [Parameters<typeof orderedQuestions>[1], Parameters<typeof orderedQuestions>[2]]) => orderedQuestions(QUESTIONS, ...args)[0].id
    expect(first(eligible, request(1, 'critical'))).toBe('alerts')
    expect(first(eligible, request(1, 'normal'))).toBe('where')
    expect(first(eligible, null)).toBe('where')
    expect(first({ is_eligible: false }, request(1, 'critical'))).toBe('eligibility')
    // Les autres gardent leur ordre, aucune n'est perdue.
    expect(orderedQuestions(QUESTIONS, eligible, request(1, 'critical'))).toHaveLength(QUESTIONS.length)
  })
})

describe('phrase affichée avec une réponse enregistrée', () => {
  const known = {
    hasOrigin: true,
    locating: false,
    centersLoading: false,
    nearest: { name: 'Centre Hospitalier Universitaire de Fann' },
    alertsLoading: false,
    urgent: null,
    donor: { is_eligible: true, is_available: true, ineligibility_reasons: [] },
  } as unknown as Parameters<typeof recordedLine>[1]

  it('dit la réponse, pas la question', () => {
    expect(recordedLine('where', known)?.french).toContain('Fann')
    expect(recordedLine('eligibility', known)?.french).toContain('Vous pouvez donner')
    expect(recordedLine('alerts', known)?.french).toContain('Pas d’alerte')
    expect(recordedLine('where', { ...known, hasOrigin: false })?.french).toContain('où vous êtes')
  })

  it('se tait tant que les données arrivent ou quand la carte suffit', () => {
    expect(recordedLine('alerts', { ...known, alertsLoading: true })).toBeNull()
    expect(recordedLine('alerts', { ...known, urgent: request(1, 'critical') } as typeof known)).toBeNull()
  })
})

describe('où donner', () => {
  it('reconnaît les établissements dont le nom est enregistré', () => {
    expect(centerClip('Centre Hospitalier Universitaire de Fann')).toBe('centre_proche_fann')
    expect(centerClip('Centre National de Transfusion Sanguine (CNTS)')).toBe('centre_proche_cnts')
    expect(centerClip('Clinique de la Madeleine')).toBeNull()
  })

  it('nom du centre puis le chemin ; sinon « le centre est à l’écran »', () => {
    const all = clips('centre_proche_principal', 'centre_proche_autre', 'assistant_itineraire')
    expect(whereVoice({ name: 'Hôpital Principal de Dakar' }, all)).toEqual(['centre_proche_principal', 'assistant_itineraire'])
    expect(whereVoice({ name: 'Clinique de la Madeleine' }, all)).toEqual(['centre_proche_autre', 'assistant_itineraire'])
    expect(whereVoice({ name: 'Hôpital Dalal Jamm' }, clips('centre_proche_autre'))).toEqual(['centre_proche_autre'])
    expect(whereVoice({ name: 'Hôpital Dalal Jamm' }, clips('assistant_itineraire'))).toEqual([])
  })
})

describe('alertes', () => {
  it('la plus grave d’abord, puis la plus proche (ordre du serveur), sans les demandes déclinées', () => {
    expect(mostUrgent([request(1, 'normal'), request(2, 'urgent'), request(3, 'urgent')])?.id).toBe(2)
    expect(mostUrgent([request(1, 'critical', 'declined'), request(2, 'normal')])?.id).toBe(2)
    expect(mostUrgent([request(1, 'urgent', 'declined')])).toBeNull()
  })

  it('lit l’alerte, ou « aucune alerte pour le moment »', () => {
    const all = clips('urgent', 'hopital_fann', 'groupe_O_negatif', 'action', 'assistant_aucune_alerte')
    expect(alertsVoice(request(1, 'urgent'), all)).toEqual(['urgent', 'hopital_fann', 'groupe_O_negatif', 'action'])
    expect(alertsVoice(null, all)).toEqual(['assistant_aucune_alerte'])
  })
})

describe('réponse lue', () => {
  const all = clips('centre_proche_autre', 'assistant_itineraire', 'assistant_localisation', 'peut_donner', 'assistant_aucune_alerte')

  it('attend les données avant de parler (clé nulle)', () => {
    expect(answerFor('where', context({ centersLoading: true }), all).key).toBeNull()
    expect(answerFor('where', context({ hasOrigin: false, locating: true }), all).key).toBeNull()
    expect(answerFor('alerts', context({ alertsLoading: true }), all).key).toBeNull()
  })

  it('position inconnue : explique pourquoi il la faut', () => {
    expect(answerFor('where', context({ hasOrigin: false }), all)).toEqual({ key: 'where:location', sources: ['assistant_localisation'] })
    expect(answerFor('alerts', context({ hasOrigin: false }), all).sources).toEqual(['assistant_localisation'])
  })

  it('la clé change avec la réponse (autre centre, nouvelle alerte), pas avec un simple rafraîchissement', () => {
    expect(answerFor('where', context(), all)).toEqual({ key: 'where:7', sources: ['centre_proche_autre', 'assistant_itineraire'] })
    expect(answerFor('alerts', context(), all)).toEqual({ key: 'alerts:none', sources: ['assistant_aucune_alerte'] })
    expect(answerFor('eligibility', context(), all)).toEqual({ key: 'eligibility', sources: ['peut_donner'] })
  })
})
