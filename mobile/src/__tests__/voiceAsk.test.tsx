import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio'
import { MAX_MS, PLACEHOLDER, VOICE_MESSAGES, VoiceAsk } from '@/features/assistant/VoiceAsk'
import { voiceLevel } from '@/features/assistant/voiceMeter'
import { askByVoice, giveVoiceConsent, hasVoiceConsent } from '@/features/assistant/voiceQuestion'
import { ApiError } from '@/lib/api'

jest.mock('@/features/assistant/voiceQuestion', () => ({
  ...jest.requireActual('@/features/assistant/voiceQuestion'),
  askByVoice: jest.fn(),
  hasVoiceConsent: jest.fn(() => Promise.resolve(true)),
  giveVoiceConsent: jest.fn(() => Promise.resolve()),
}))

jest.setTimeout(20_000)

const recorder = () => (useAudioRecorder as jest.Mock).mock.results[0].value
const askMock = askByVoice as jest.Mock

/** Laisse passer les étapes asynchrones (autorisation, préparation, envoi). */
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms))
const mic = () => screen.getByLabelText(/Parler à l’assistant|Envoyer ma question/)
const pressIn = async () => {
  await fireEvent(mic(), 'pressIn')
  await flush()
}
const pressOut = async () => {
  await fireEvent(mic(), 'pressOut')
  await flush()
}

const CONTEXT = {
  historique: [{ question: 'Fan laa mën a joxe ?', reponse: "(Réponse de l'application : carte « Où donner ? »)" }],
  position: { latitude: 14.69, longitude: -17.45 },
}
const ANSWER = {
  transcript: 'Fan laa mën a joxe deret ?',
  carte: 'where',
  enregistree: true,
  reponse: null,
  suggestions: [],
  source: 'gemini',
}

/** Enregistrement remonté à l'écran avec la réponse (réécoute dans la bulle du donneur). */
const RECORDING = { uri: 'file:///cache/question.m4a', durationMs: expect.any(Number) }

async function setup(extra: Partial<React.ComponentProps<typeof VoiceAsk>> = {}) {
  const props = {
    onStart: jest.fn(),
    onSending: jest.fn(),
    onAnswer: jest.fn(),
    onFailure: jest.fn(),
    onText: jest.fn(),
    onPhaseChange: jest.fn(),
    context: jest.fn(() => CONTEXT),
    ...extra,
  }
  await render(<VoiceAsk {...props} />)
  await flush()
  return props
}

const input = () => screen.getByLabelText('Écrire votre question')
const type = async (text: string) => {
  await fireEvent.changeText(input(), text)
  await flush()
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  const audio = jest.requireMock('expo-audio')
  if (audio.__recorder) audio.__recorder.uri = null
  askMock.mockResolvedValue(ANSWER)
})

afterEach(async () => {
  await cleanup()
  jest.useRealTimers()
})

describe('micro de l’assistant', () => {
  it('première fois : demande l’accord du donneur, puis l’autorisation du micro', async () => {
    ;(hasVoiceConsent as jest.Mock).mockResolvedValueOnce(false)
    await setup()
    await pressIn()
    // L'accord dit que la voix est envoyée, sans nommer les services utilisés.
    expect(screen.getByText(/voix est envoyée pour être transformée en texte/)).toBeTruthy()
    expect(screen.queryByText(/ElevenLabs|Gemini|Grok/)).toBeNull()
    expect(recorder().record).not.toHaveBeenCalled()

    await fireEvent.press(screen.getByText('J’accepte'))
    await flush()
    expect(giveVoiceConsent).toHaveBeenCalled()
    expect(requestRecordingPermissionsAsync).toHaveBeenCalled()
    expect(screen.getByText(VOICE_MESSAGES.allowed)).toBeTruthy()
  })

  it('maintenir puis relâcher : l’enregistrement part au serveur', async () => {
    const props = await setup()
    await pressIn()
    expect(props.onStart).toHaveBeenCalled()
    expect(recorder().record).toHaveBeenCalled()
    expect(mic().props.accessibilityHint).toBe('Relâchez pour envoyer.')

    await wait(2000)
    await pressOut()
    expect(recorder().stop).toHaveBeenCalled()
    // La conversation et la position, lues au moment de l'envoi, partent avec la question.
    expect(askByVoice).toHaveBeenCalledWith('file:///cache/question.m4a', CONTEXT)
    // La note s'affiche dès l'envoi, avant la réponse.
    expect(props.onSending).toHaveBeenCalledWith(RECORDING)
    const order = (fn: unknown) => (fn as jest.Mock).mock.invocationCallOrder[0]
    expect(order(props.onSending)).toBeLessThan(order(props.onAnswer))
    expect(props.onAnswer).toHaveBeenCalledWith(ANSWER, RECORDING)
    // L'écran sait quand le micro travaille (il retient ses propres envois).
    expect(props.onPhaseChange).toHaveBeenCalledWith('recording')
    expect(props.onPhaseChange).toHaveBeenLastCalledWith('idle')
    // De retour au repos : le champ pour écrire revient.
    expect(input()).toBeTruthy()
  })

  it('un simple toucher : écoute jusqu’au toucher suivant', async () => {
    const props = await setup()
    await pressIn()
    await wait(100)
    await pressOut()
    expect(mic().props.accessibilityHint).toBe('Touchez pour envoyer.')
    expect(recorder().stop).not.toHaveBeenCalled()

    await wait(3000)
    await pressIn()
    expect(recorder().stop).toHaveBeenCalled()
    expect(props.onAnswer).toHaveBeenCalled()
  })

  it('pendant l’écoute : dit, sur la fin, ce qui reste avant l’envoi automatique', async () => {
    await setup()
    await pressIn()
    const hidden = { includeHiddenElements: true }
    await wait(4000)
    // La vague occupe toute la barre : le temps ne s'affiche que sur la fin.
    expect(screen.queryByText(/ s$/, hidden)).toBeNull()
    await wait(8000)
    expect(screen.getByText('−3 s', hidden)).toBeTruthy()
    await wait(3000)
    await flush()
    expect(askByVoice).toHaveBeenCalled()
  })

  it('l’onde suit le volume : posée dans le silence, ample quand la voix est forte', () => {
    expect(voiceLevel(-160)).toBe(0)
    expect(voiceLevel(-31)).toBeCloseTo(0.5)
    expect(voiceLevel(0)).toBe(1)
    // Appareil qui ne donne pas le volume : l'onde reste visible.
    expect(voiceLevel(undefined)).toBeGreaterThan(0)
  })

  it('enregistrement trop court : rien n’est envoyé', async () => {
    await setup()
    await pressIn()
    await wait(100)
    await pressOut()
    await wait(200)
    await pressIn()
    expect(askByVoice).not.toHaveBeenCalled()
    expect(screen.getByText(VOICE_MESSAGES.tooShort)).toBeTruthy()
  })

  it('arrêt automatique au bout de 15 secondes', async () => {
    const props = await setup()
    await pressIn()
    await wait(MAX_MS)
    await flush()
    expect(recorder().stop).toHaveBeenCalled()
    expect(props.onAnswer).toHaveBeenCalled()
  })

  it('sans connexion ou service en panne : message adapté', async () => {
    const props = await setup()
    askMock.mockRejectedValueOnce(new ApiError(0, 'hors ligne'))
    await pressIn()
    await wait(1500)
    await pressOut()
    // L'enregistrement remonte aussi : la question reste dans la conversation.
    expect(props.onFailure).toHaveBeenLastCalledWith(VOICE_MESSAGES.offline, RECORDING)

    askMock.mockRejectedValueOnce(new ApiError(503, 'indisponible'))
    await pressIn()
    await wait(1500)
    await pressOut()
    expect(props.onFailure).toHaveBeenLastCalledWith(VOICE_MESSAGES.unavailable, RECORDING)
    expect(props.onAnswer).not.toHaveBeenCalled()
  })

  it('micro refusé par le téléphone : renvoie vers les réglages', async () => {
    ;(getRecordingPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false })
    ;(requestRecordingPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false })
    await setup()
    await pressIn()
    expect(recorder().record).not.toHaveBeenCalled()
    expect(screen.getByText('Ouvrir les réglages')).toBeTruthy()
  })
})

describe('question écrite', () => {
  it('dès qu’on écrit, « Envoyer » remplace le micro ; le texte part à l’écran', async () => {
    const props = await setup()
    expect(screen.getByPlaceholderText(PLACEHOLDER.wo)).toBeTruthy()
    await type('  Où est le centre le plus proche ?  ')
    expect(screen.queryByLabelText(/Parler à l’assistant/)).toBeNull()

    await fireEvent.press(screen.getByLabelText('Envoyer le message'))
    await flush()
    expect(props.onText).toHaveBeenCalledWith('Où est le centre le plus proche ?')
    expect(input().props.value).toBe('')
    // Champ vide : le micro revient.
    expect(mic()).toBeTruthy()
    expect(askByVoice).not.toHaveBeenCalled()
  })

  it('première question écrite : l’accord, puis l’envoi, sans demander le micro', async () => {
    ;(hasVoiceConsent as jest.Mock).mockResolvedValueOnce(false)
    const props = await setup()
    await type('Ndax mën naa joxe ?')
    await fireEvent.press(screen.getByLabelText('Envoyer le message'))
    await flush()
    expect(screen.getByText(/à voix haute ou l’écrire/)).toBeTruthy()
    expect(props.onText).not.toHaveBeenCalled()

    await fireEvent.press(screen.getByText('J’accepte'))
    await flush()
    expect(giveVoiceConsent).toHaveBeenCalled()
    expect(props.onText).toHaveBeenCalledWith('Ndax mën naa joxe ?')
    expect(requestRecordingPermissionsAsync).not.toHaveBeenCalled()
  })

  it('« Non merci » : rien n’est envoyé, la question reste dans le champ', async () => {
    ;(hasVoiceConsent as jest.Mock).mockResolvedValueOnce(false)
    const props = await setup()
    await type('Combien de temps dure le don ?')
    await fireEvent.press(screen.getByLabelText('Envoyer le message'))
    await flush()
    await fireEvent.press(screen.getByText('Non merci'))
    await flush()
    expect(props.onText).not.toHaveBeenCalled()
    expect(input().props.value).toBe('Combien de temps dure le don ?')
  })

  it('sans transcription : pas de micro, on écrit (en français si le donneur l’a choisi)', async () => {
    const props = await setup({ micOn: false, language: 'fr' })
    expect(screen.queryByLabelText(/Parler à l’assistant/)).toBeNull()
    expect(screen.getByPlaceholderText(PLACEHOLDER.fr)).toBeTruthy()
    // Champ vide : « Envoyer » ne fait rien.
    await fireEvent.press(screen.getByLabelText('Envoyer le message'))
    await flush()
    expect(props.onText).not.toHaveBeenCalled()

    await type('Puis-je donner après un tatouage ?')
    await fireEvent(input(), 'submitEditing')
    await flush()
    expect(props.onText).toHaveBeenCalledWith('Puis-je donner après un tatouage ?')
  })

  it('une question attend sa réponse : ni micro ni envoi, mais on peut écrire la suivante', async () => {
    const props = await setup({ blocked: true })
    await pressIn()
    expect(props.onStart).not.toHaveBeenCalled()
    expect(recorder().record).not.toHaveBeenCalled()

    await type('Et demain ?')
    expect(input().props.value).toBe('Et demain ?')
    await fireEvent.press(screen.getByLabelText('Envoyer le message'))
    await fireEvent(input(), 'submitEditing')
    await flush()
    expect(props.onText).not.toHaveBeenCalled()
  })
})
