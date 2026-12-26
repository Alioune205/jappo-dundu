import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { setAudioModeAsync } from 'expo-audio'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import AssistantScreen from '@/app/(app)/assistant'
import { ASSISTANT_LINES, FRENCH_LINES } from '@/features/assistant/answers'
import { VOICE_MESSAGES } from '@/features/assistant/VoiceAsk'
import { askByText, askByVoice, getAssistantLanguage, type VoiceAnswer } from '@/features/assistant/voiceQuestion'
import { playVoice } from '@/features/voice/player'
import { ApiError } from '@/lib/api'
import type { DonorProfile, NearbyFacility } from '@/types/api'

jest.mock('@/lib/session', () => ({ session: { getAccess: () => 'jeton', getRefresh: () => null } }))
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: jest.fn(), navigate: jest.fn() }),
}))
jest.mock('@/features/voice/player', () => ({ playVoice: jest.fn(), stopVoice: jest.fn(), useVoicePlaying: () => false }))
jest.mock('@/features/assistant/voiceQuestion', () => ({
  ...jest.requireActual('@/features/assistant/voiceQuestion'),
  askByText: jest.fn(),
  askByVoice: jest.fn(),
  hasVoiceConsent: jest.fn(() => Promise.resolve(true)),
}))

// Données de l'écran : donneur apte, un centre proche, aucune alerte, IA et micro disponibles.
const mockDonor = {
  id: 1,
  latitude: 14.69,
  longitude: -17.45,
  is_eligible: true,
  is_available: true,
  next_eligible_date: null,
  ineligibility_reasons: [],
} as unknown as DonorProfile
const mockCenter = { id: 3, name: 'CNTS Fann', facility_type_display: 'Banque de sang', city: 'Dakar', distance_km: 2.4, phone_number: null } as unknown as NearbyFacility
const mockLocation = { status: 'granted', coords: { latitude: 14.69, longitude: -17.45 }, locating: false, request: jest.fn(), refresh: jest.fn() }
jest.mock('@/lib/location', () => ({ ...jest.requireActual('@/lib/location'), useDeviceLocation: () => mockLocation }))
jest.mock('@/lib/queries', () => ({
  QK: { memory: ['assistant', 'memoire'] },
  useDonor: () => ({ data: mockDonor }),
  useVoiceAssistant: () => ({ data: { enabled: true, ia: true, voix: true }, isPending: false, isError: false }),
  useSharedOrigin: (coords: unknown) => coords,
  useNearbyCenters: () => ({ data: [mockCenter], isLoading: false, isError: false, refetch: jest.fn() }),
  useNearby: () => ({ data: [], isLoading: false }),
}))

jest.setTimeout(30_000)

const SAFE_AREA = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const textMock = askByText as jest.Mock
const voiceMock = askByVoice as jest.Mock

const answer = (fields: Partial<VoiceAnswer>): VoiceAnswer => ({
  transcript: null,
  carte: null,
  centre: null,
  enregistree: false,
  reponse: null,
  suggestions: [],
  source: 'gemini',
  retenu: [],
  ...fields,
})
const DURATION = answer({
  reponse: { langue: 'fr', wolof: 'Joxe deret bi dafa am fukki minit.', francais: 'Le prélèvement dure environ dix minutes.', audio: null, clip: null },
  suggestions: [{ fr: 'Comment me préparer ?', wo: 'Naka laay waajalee ?' }],
})

const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <AssistantScreen />
      </QueryClientProvider>
    </SafeAreaProvider>
  )
  await flush()
}

const write = async (text: string) => {
  await fireEvent.changeText(screen.getByLabelText('Écrire votre question'), text)
  await flush()
  await fireEvent.press(screen.getByLabelText('Envoyer le message'))
  await flush()
}

beforeEach(async () => {
  await AsyncStorage.clear()
  jest.clearAllMocks()
})

afterEach(async () => {
  await cleanup()
  jest.useRealTimers()
})

describe('écran de l’assistant', () => {
  it('wolof par défaut ; en français, l’accueil et les images répondent en français, sans voix wolof', async () => {
    await open()
    expect(screen.getByRole('header', { name: ASSISTANT_LINES.greeting.wolof })).toBeTruthy()
    // L'assistant s'ouvre en silence : rien n'est lu avant que le donneur demande.
    expect(playVoice).not.toHaveBeenCalled()

    await fireEvent.press(screen.getByRole('radio', { name: 'Français' }))
    await flush()
    expect(await getAssistantLanguage()).toBe('fr')
    expect(screen.getByRole('header', { name: FRENCH_LINES.greeting })).toBeTruthy()

    await fireEvent.press(screen.getByLabelText('Me préparer'))
    await flush()
    expect(screen.getByText(FRENCH_LINES.answers.prepare)).toBeTruthy()
    expect(screen.getByText('Buvez beaucoup d’eau.')).toBeTruthy()
    expect(playVoice).not.toHaveBeenCalled()
  })

  it('question touchée en wolof : la réponse s’affiche et se lit', async () => {
    await open()
    await fireEvent.press(screen.getByLabelText('Me préparer'))
    await flush()
    expect(screen.getByText(/lekkal bu baax/)).toBeTruthy()
    expect(playVoice).toHaveBeenCalledTimes(1)
    await fireEvent.press(screen.getByText('En français'))
    expect(screen.getByText(/mangez bien/)).toBeTruthy()
  })

  it('question écrite : envoyée avec la langue, une seule à la fois, puis les questions proposées', async () => {
    let reply!: (value: VoiceAnswer) => void
    textMock.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)))
    await open()
    await write('Combien de temps dure un don ?')
    expect(askByText).toHaveBeenCalledWith('Combien de temps dure un don ?', expect.objectContaining({ langue: 'wo' }))
    expect(screen.getByText('Xaaral tuuti…')).toBeTruthy()

    // Pendant l'attente, la question suivante ne part pas.
    await write('Et demain ?')
    expect(askByText).toHaveBeenCalledTimes(1)

    await act(async () => reply(DURATION))
    await flush()
    expect(screen.getByText('Le prélèvement dure environ dix minutes.')).toBeTruthy()
    // Question écrite : la réponse attend « Écouter », elle ne se lit pas seule.
    expect(playVoice).not.toHaveBeenCalled()
    // Questions de l'IA seulement, sans celles de l'accueil.
    expect(screen.getByLabelText('Comment me préparer ?')).toBeTruthy()
    expect(screen.queryByLabelText('Me préparer')).toBeNull()

    // La réponse arrivée, on peut de nouveau écrire.
    textMock.mockResolvedValueOnce(DURATION)
    await write('Et demain ?')
    expect(askByText).toHaveBeenCalledTimes(2)
  })

  it('panne : « Réessayer » renvoie la même question, à la place de l’échange en panne', async () => {
    textMock.mockRejectedValueOnce(new ApiError(0, 'hors ligne')).mockResolvedValueOnce(DURATION)
    await open()
    await write('Combien de temps dure un don ?')
    expect(screen.getByText(VOICE_MESSAGES.offline)).toBeTruthy()

    await fireEvent.press(screen.getByText('Réessayer'))
    await flush()
    expect(askByText).toHaveBeenCalledTimes(2)
    expect(textMock.mock.calls[1][0]).toBe('Combien de temps dure un don ?')
    expect(screen.getByText('Le prélèvement dure environ dix minutes.')).toBeTruthy()
    expect(screen.queryByText('Réessayer')).toBeNull()
    expect(screen.queryByText(VOICE_MESSAGES.offline)).toBeNull()
    // Une seule bulle pour la question.
    expect(screen.getAllByText('Combien de temps dure un don ?')).toHaveLength(1)
  })

  it('écoute : « je vous écoute » n’apparaît que quand le micro écoute ; le retour abandonne la question', async () => {
    let ready!: () => void
    ;(setAudioModeAsync as jest.Mock).mockReturnValueOnce(new Promise<void>((resolve) => (ready = resolve)))
    await open()
    await fireEvent(screen.getByLabelText('Parler à l’assistant'), 'pressIn')
    await flush()
    // Le micro se prépare : pas encore d'écoute.
    expect(screen.queryByRole('header', { name: 'Maa ngi lay déglu' })).toBeNull()
    expect(screen.getByRole('header', { name: 'Xaaral tuuti…' })).toBeTruthy()

    await act(async () => ready())
    await flush()
    expect(screen.getByRole('header', { name: 'Maa ngi lay déglu' })).toBeTruthy()

    await fireEvent.press(screen.getByLabelText('Retour'))
    await flush()
    expect(screen.getByRole('header', { name: ASSISTANT_LINES.greeting.wolof })).toBeTruthy()
    expect(askByVoice).not.toHaveBeenCalled()
  })

  it('après une réponse, le retour ramène à la question d’accueil', async () => {
    await open()
    await fireEvent.press(screen.getByLabelText('Où donner ?'))
    await flush()
    // Le centre le plus proche, et une seule action : y aller.
    expect(screen.getByLabelText('Itinéraire')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Retour'))
    await flush()
    expect(screen.getByRole('header', { name: ASSISTANT_LINES.greeting.wolof })).toBeTruthy()
    expect(screen.queryByLabelText('Itinéraire')).toBeNull()
  })

  it('pas compris en wolof : propose le français ; l’échange garde sa langue', async () => {
    jest.useFakeTimers()
    voiceMock.mockResolvedValueOnce(answer({ transcript: 'Bonjour je voudrais donner' }))
    await open()
    const mic = () => screen.getByLabelText(/Parler à l’assistant|Envoyer ma question/)
    await fireEvent(mic(), 'pressIn')
    await flush()
    await act(() => jest.advanceTimersByTime(2000))
    await fireEvent(mic(), 'pressOut')
    await flush()
    expect(askByVoice).toHaveBeenCalledWith('file:///cache/question.m4a', expect.objectContaining({ langue: 'wo' }))
    expect(screen.getByText('Bonjour je voudrais donner')).toBeTruthy()
    expect(screen.getByText(ASSISTANT_LINES.notUnderstood.wolof)).toBeTruthy()

    await fireEvent.press(screen.getByLabelText(/Vous parlez français \?/))
    await flush()
    expect(await getAssistantLanguage()).toBe('fr')
    // Les messages déjà affichés restent en wolof ; l'indication a servi.
    expect(screen.getByText(ASSISTANT_LINES.notUnderstood.wolof)).toBeTruthy()
    expect(screen.queryByLabelText(/Vous parlez français \?/)).toBeNull()
  })
})
