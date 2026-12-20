import {
  answeredTurn,
  canRetry,
  conversationLanguage,
  exchanges,
  failedTurn,
  pendingTurn,
  pendingVoiceTurn,
  replyVoice,
  spoken,
  tappedTurn,
  TYPED_CAPTION,
  voiceAsked,
} from '@/features/assistant/conversation'
import { FRENCH_LINES } from '@/features/assistant/answers'
import {
  askByText,
  contextFields,
  forgetMemory,
  getAssistantLanguage,
  getMemory,
  MAX_EXCHANGES,
  setAssistantLanguage,
  setMemoryActive,
  type VoiceAnswer,
} from '@/features/assistant/voiceQuestion'
import { WOLOF_CLIPS } from '@/features/voice/clips'

jest.mock('@/lib/session', () => ({ session: { getAccess: () => 'jeton', getRefresh: () => null } }))

const ALL = ['where', 'eligibility', 'prepare', 'alerts'] as const

const answer = (fields: Partial<VoiceAnswer>): VoiceAnswer => ({
  transcript: 'Ba kañ lay ubbi ?',
  carte: null,
  centre: null,
  enregistree: false,
  reponse: null,
  suggestions: [],
  source: 'gemini',
  retenu: [],
  ...fields,
})

const HOURS = {
  langue: 'fr' as const,
  wolof: 'Dafa ubbi ba juróom ñetti waxtu.',
  francais: 'Ouvert jusqu’à 17 h.',
  audio: 'http://api/voix/audio/abc/',
  clip: null,
}
const NEXT = [{ fr: 'Comment me préparer ?', wo: 'Naka laay waajalu ?' }]

describe('échanges de la conversation', () => {
  it('image touchée : la réponse enregistrée, sans serveur', () => {
    const turn = tappedTurn(1, 'where')
    expect(turn).toMatchObject({ status: 'done', card: 'where', recorded: true, reply: null })
    expect(turn.asked).toEqual({ question: 'Où donner ? (Fan laa mën joxe ?)', text: 'Où donner ?', caption: 'Fan laa mën joxe ?', voice: false })
  })

  it('image touchée en français : une phrase écrite et la même carte, aucun enregistrement wolof', () => {
    const turn = tappedTurn(1, 'prepare', 'fr')
    expect(turn).toMatchObject({ status: 'done', card: 'prepare', recorded: false })
    expect(turn.reply).toEqual({ langue: 'fr', wolof: '', francais: FRENCH_LINES.answers.prepare, audio: null, clip: null })
    expect(replyVoice(turn.reply)).toEqual([])
    expect(conversationLanguage([turn])).toBe('fr')
  })

  it('question parlée : la note vocale du donneur reste dans sa bulle', () => {
    const recording = { uri: 'file:///cache/recording-1.m4a', durationMs: 3200 }
    expect(voiceAsked('Fan laa mën joxe ?', recording)).toEqual({
      question: 'Fan laa mën joxe ?',
      text: '« Fan laa mën joxe ? »',
      caption: 'Message vocal',
      voice: true,
      audio: recording,
    })
    // Rien entendu, mais la note existe : la bulle la garde, sans texte ; elle ne part pas dans l'historique.
    const silent = voiceAsked('  ', recording)
    expect(silent).toMatchObject({ question: '', text: '', audio: recording })
    expect(exchanges([answeredTurn(1, answer({ reponse: HOURS }), ALL, silent)])).toEqual([])
  })

  it('question écrite : légende « Message écrit », suggestion touchée : « Suggestion »', () => {
    expect(pendingTurn(1, 'Puis-je donner ?', true).asked).toEqual({
      question: 'Puis-je donner ?',
      text: 'Puis-je donner ?',
      caption: TYPED_CAPTION,
      voice: false,
    })
    expect(pendingTurn(2, 'Et demain ?').asked?.caption).toBe('Suggestion')
  })

  it('chaque échange garde la langue choisie au moment de la question', () => {
    expect(tappedTurn(1, 'where').language).toBe('wo')
    expect(tappedTurn(2, 'where', 'fr').language).toBe('fr')
    expect(pendingTurn(3, 'Où donner ?', true, 'fr').language).toBe('fr')
    expect(answeredTurn(4, answer({ transcript: 'Salaam' }), ALL, null, 'fr')).toMatchObject({ status: 'missed', language: 'fr' })
    expect(failedTurn(5, null, 'Hors ligne', 'fr').language).toBe('fr')
    expect(failedTurn(6, null, 'Hors ligne').language).toBe('wo')
  })

  it('note vocale envoyée : la bulle du donneur, en attente de la réponse', () => {
    const recording = { uri: 'file:///cache/recording-2.m4a', durationMs: 2100 }
    expect(pendingVoiceTurn(7, recording, 'fr')).toMatchObject({
      status: 'pending',
      language: 'fr',
      asked: { question: '', text: '', voice: true, audio: recording },
    })
  })

  it('« Réessayer » : seulement une panne dont la question peut repartir', () => {
    const recording = { uri: 'file:///cache/recording-3.m4a', durationMs: 1800 }
    expect(canRetry(failedTurn(1, voiceAsked(null, recording), 'Hors ligne'))).toBe(true)
    expect(canRetry(failedTurn(2, pendingTurn(2, 'Et demain ?', true).asked, 'Hors ligne'))).toBe(true)
    // Micro en panne avant l'envoi : rien à renvoyer.
    expect(canRetry(failedTurn(3, null, 'Le micro ne répond pas.'))).toBe(false)
    // Une réponse arrivée, même « pas comprise », ne se réessaie pas.
    expect(canRetry(answeredTurn(4, answer({ transcript: 'Salaam' }), ALL, voiceAsked('Salaam', recording)))).toBe(false)
  })

  it('réponse de l’IA : texte, carte et suggestions', () => {
    const turn = answeredTurn(2, answer({ reponse: HOURS, carte: 'where', suggestions: NEXT }), ALL, voiceAsked('Ba kañ lay ubbi ?'))
    expect(turn).toMatchObject({ status: 'done', card: 'where', center: null, recorded: false, reply: HOURS, suggestions: NEXT })
    // Centre nommé par l'IA (son centre préféré, par exemple) : la carte le montre.
    expect(answeredTurn(9, answer({ reponse: HOURS, carte: 'where', centre: 12 }), ALL, null).center).toBe(12)
    expect(turn.asked).toMatchObject({ text: '« Ba kañ lay ubbi ? »', caption: 'Message vocal', voice: true })
  })

  it('préférence retenue par l’assistant : gardée avec l’échange, rien sinon', () => {
    const turn = answeredTurn(6, answer({ reponse: HOURS, retenu: ['Préfère donner au CNTS.'] }), ALL, voiceAsked('Maa ngi bëgg CNTS'))
    expect(turn.remembered).toEqual(['Préfère donner au CNTS.'])
    expect(tappedTurn(7, 'where').remembered).toEqual([])
    expect(failedTurn(8, null, 'Hors ligne').remembered).toEqual([])
  })

  it('question de base en wolof : l’enregistrement, avec la question comprise', () => {
    const turn = answeredTurn(3, answer({ carte: 'prepare', enregistree: true, suggestions: NEXT }), ALL, voiceAsked('Naka laay waajalu ?'))
    expect(turn).toMatchObject({ status: 'done', card: 'prepare', recorded: true, suggestions: NEXT })
    expect(turn.asked?.caption).toBe('Compris : Me préparer')
  })

  it('pas compris : question inconnue, ou réponse enregistrée absente du téléphone', () => {
    expect(answeredTurn(4, answer({ transcript: 'Salaam' }), ALL, voiceAsked('Salaam'))).toMatchObject({ status: 'missed', note: 'Salaam' })
    const withoutClip = answeredTurn(5, answer({ carte: 'alerts', enregistree: true }), ['where'], null)
    expect(withoutClip.status).toBe('missed')
    // Rien entendu : pas de bulle du donneur.
    expect(voiceAsked('  ')).toBeNull()
    expect(voiceAsked(null)).toBeNull()
  })

  it('seuls les échanges aboutis partent avec la question suivante', () => {
    const turns = [
      tappedTurn(1, 'eligibility'),
      answeredTurn(2, answer({ reponse: { ...HOURS, langue: 'wo' } }), ALL, voiceAsked('Ba kañ lay ubbi ?')),
      answeredTurn(3, answer({ reponse: HOURS }), ALL, pendingTurn(3, 'Et demain ?').asked),
      answeredTurn(4, answer({ transcript: 'Salaam' }), ALL, voiceAsked('Salaam')),
      failedTurn(5, null, 'Assistant indisponible.'),
      pendingTurn(6, 'Comment me préparer ?'),
    ]
    expect(exchanges(turns)).toEqual([
      { question: 'Puis-je donner ? (Ndax mën naa joxe ?)', reponse: '(Réponse de l\'application : carte « Puis-je donner ? »)' },
      { question: 'Ba kañ lay ubbi ?', reponse: `${HOURS.wolof} (${HOURS.francais})` },
      { question: 'Et demain ?', reponse: HOURS.francais },
    ])
  })

  it('la langue de la conversation suit la dernière réponse de l’IA', () => {
    expect(conversationLanguage([])).toBe('wo')
    expect(conversationLanguage([answeredTurn(1, answer({ reponse: HOURS }), ALL, null), tappedTurn(2, 'where')])).toBe('fr')
  })

  it('texte dit dans la langue du donneur, traduction dessous, voix si disponible', () => {
    expect(spoken(HOURS)).toEqual({ text: HOURS.francais, translation: HOURS.wolof })
    expect(spoken({ ...HOURS, langue: 'wo' })).toEqual({ text: HOURS.wolof, translation: HOURS.francais })
    expect(spoken({ ...HOURS, langue: 'wo', wolof: '' })).toEqual({ text: HOURS.francais, translation: '' })
    expect(replyVoice(HOURS)).toEqual([{ uri: HOURS.audio }])
    expect(replyVoice({ ...HOURS, audio: null })).toEqual([])
    expect(replyVoice(null)).toEqual([])
  })

  it('réponse fréquente : son enregistrement de l’application plutôt que la voix générée', () => {
    const douleur = { ...HOURS, langue: 'wo' as const, clip: 'assistant_douleur' }
    expect(replyVoice(douleur, { assistant_douleur: 42 })).toEqual([42])
    // Enregistrement absent de cette version de l’application : la voix générée.
    expect(replyVoice(douleur, {})).toEqual([{ uri: HOURS.audio }])
    // Nom inconnu (pas une réponse fréquente) : jamais lu comme un enregistrement.
    expect(replyVoice({ ...HOURS, clip: 'peut_donner' }, { peut_donner: 7 })).toEqual([{ uri: HOURS.audio }])
  })

  it('hors sujet : la phrase enregistrée, sans voix générée', () => {
    const offTopic = { ...HOURS, langue: 'wo' as const, clip: 'assistant_hors_sujet', audio: null }
    expect(replyVoice(offTopic)).toEqual([WOLOF_CLIPS.assistant_hors_sujet])
  })
})

describe('envoi de la question', () => {
  const history = Array.from({ length: MAX_EXCHANGES + 2 }, (_, index) => ({ question: `Q${index}`, reponse: `R${index}` }))

  it('formulaire de la question parlée : derniers échanges en JSON et position', () => {
    expect(contextFields()).toEqual({})
    expect(contextFields({ historique: [], position: null })).toEqual({})
    const fields = contextFields({ historique: history, position: { latitude: 14.69, longitude: -17.45 } })
    expect(JSON.parse(fields.historique)).toEqual(history.slice(-MAX_EXCHANGES))
    expect([fields.latitude, fields.longitude]).toEqual(['14.69', '-17.45'])
  })

  it('suggestion touchée : envoyée en JSON avec la conversation', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(answer({ reponse: HOURS })) }))
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await expect(askByText('Et demain ?', { historique: history, position: { latitude: 14.69, longitude: -17.45 } })).resolves.toMatchObject({
      reponse: HOURS,
    })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/api\/assistant\/voix\/$/)
    expect(JSON.parse(init.body as string)).toEqual({
      texte: 'Et demain ?',
      historique: history.slice(-MAX_EXCHANGES),
      latitude: 14.69,
      longitude: -17.45,
    })
  })

  it('français choisi : la langue part avec la question parlée ou écrite', async () => {
    expect(contextFields({ historique: [], position: null, langue: 'fr' })).toEqual({ langue: 'fr' })
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(answer({ reponse: HOURS })) }))
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await askByText('Où donner ?', { historique: [], position: null, langue: 'fr' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({ texte: 'Où donner ?', historique: [], langue: 'fr' })
  })

  it('la langue choisie est gardée sur le téléphone (wolof par défaut)', async () => {
    expect(await getAssistantLanguage()).toBe('wo')
    await setAssistantLanguage('fr')
    expect(await getAssistantLanguage()).toBe('fr')
    await setAssistantLanguage('wo')
    expect(await getAssistantLanguage()).toBe('wo')
  })
})

describe('ce que l’assistant retient', () => {
  const STATE = { actif: true, souvenirs: [{ id: 'a1', texte: 'Préfère donner au CNTS.', date: '2026-12-17' }] }

  it('lit, coupe et efface la mémoire du donneur', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(STATE) }))
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await expect(getMemory()).resolves.toEqual(STATE)
    await setMemoryActive(false)
    await forgetMemory('a1')
    await forgetMemory()
    const calls = (fetchMock.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [
      init.method ?? 'GET',
      url.replace(/^.*\/api\//, '/api/'),
      init.body ?? null,
    ])
    expect(calls).toEqual([
      ['GET', '/api/assistant/voix/memoire/', null],
      ['PATCH', '/api/assistant/voix/memoire/', JSON.stringify({ actif: false })],
      ['DELETE', '/api/assistant/voix/memoire/a1/', null],
      ['DELETE', '/api/assistant/voix/memoire/', null],
    ])
  })
})
