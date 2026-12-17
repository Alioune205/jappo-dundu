import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio'
import { MAX_MS, VOICE_MESSAGES, VoiceAsk } from '@/features/assistant/VoiceAsk'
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

async function setup() {
  const props = { onStart: jest.fn(), onAnswer: jest.fn(), onFailure: jest.fn(), context: jest.fn(() => CONTEXT) }
  await render(<VoiceAsk {...props} />)
  await flush()
  return props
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
    // L'accord dit où partent la voix (ElevenLabs) et la question (IA du serveur).
    expect(screen.getByText(/envoyée à ElevenLabs/)).toBeTruthy()
    expect(screen.getByText(/Google Gemini/)).toBeTruthy()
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
    expect(screen.getByText(/relâchez pour envoyer/)).toBeTruthy()

    await wait(2000)
    await pressOut()
    expect(recorder().stop).toHaveBeenCalled()
    // La conversation et la position, lues au moment de l'envoi, partent avec la question.
    expect(askByVoice).toHaveBeenCalledWith('file:///cache/question.m4a', CONTEXT)
    expect(props.onAnswer).toHaveBeenCalledWith(ANSWER)
    expect(screen.getByText('Maintenez et parlez')).toBeTruthy()
  })

  it('un simple toucher : écoute jusqu’au toucher suivant', async () => {
    const props = await setup()
    await pressIn()
    await wait(100)
    await pressOut()
    expect(screen.getByText(/touchez pour envoyer/)).toBeTruthy()
    expect(recorder().stop).not.toHaveBeenCalled()

    await wait(3000)
    await pressIn()
    expect(recorder().stop).toHaveBeenCalled()
    expect(props.onAnswer).toHaveBeenCalled()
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
    expect(props.onFailure).toHaveBeenLastCalledWith(VOICE_MESSAGES.offline)

    askMock.mockRejectedValueOnce(new ApiError(503, 'indisponible'))
    await pressIn()
    await wait(1500)
    await pressOut()
    expect(props.onFailure).toHaveBeenLastCalledWith(VOICE_MESSAGES.unavailable)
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
