import React from 'react'
import { Text } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useSharedValue } from 'react-native-reanimated'
import { ONBOARDING_KEY, OnboardingProvider, useOnboarding } from '@/context/OnboardingContext'
import { Controls } from '@/features/onboarding/Controls'
import { SLIDES } from '@/features/onboarding/content'
import { OnboardingScreen } from '@/features/onboarding/OnboardingScreen'

const mockReplace = jest.fn()
// Démontage explicite entre les tests (rendu asynchrone de Testing Library 14).
afterEach(async () => {
  await cleanup()
})
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }))

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
}

describe('OnboardingContext', () => {
  beforeEach(() => AsyncStorage.clear())

  function Probe() {
    const { done, complete } = useOnboarding()
    return (
      <>
        <Text testID="done">{String(done)}</Text>
        <Text onPress={complete}>terminer</Text>
      </>
    )
  }

  it('premier lancement : onboarding à montrer, puis mémorisé une fois terminé', async () => {
    await render(
      <OnboardingProvider>
        <Probe />
      </OnboardingProvider>
    )
    await waitFor(() => expect(screen.getByTestId('done')).toHaveTextContent('false'))
    await act(async () => await fireEvent.press(screen.getByText('terminer')))
    expect(screen.getByTestId('done')).toHaveTextContent('true')
    expect(await AsyncStorage.getItem(ONBOARDING_KEY)).toBe('done')
  })

  it('lancements suivants : onboarding déjà vu', async () => {
    await AsyncStorage.setItem(ONBOARDING_KEY, 'done')
    await render(
      <OnboardingProvider>
        <Probe />
      </OnboardingProvider>
    )
    await waitFor(() => expect(screen.getByTestId('done')).toHaveTextContent('true'))
  })
})

describe('Controls', () => {
  function Harness(props: Partial<React.ComponentProps<typeof Controls>>) {
    const progress = useSharedValue(props.isLast ? 2 : 0)
    return (
      <Controls
        progress={progress}
        count={3}
        isLast={false}
        onNext={jest.fn()}
        onSelect={jest.fn()}
        onStart={jest.fn()}
        {...props}
      />
    )
  }

  it('avant le dernier écran : « Suivant » passe à l’écran suivant', async () => {
    const onNext = jest.fn()
    const onStart = jest.fn()
    await render(<Harness onNext={onNext} onStart={onStart} />)
    expect(screen.getByText('Suivant')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Écran suivant'))
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('dernier écran : « Commencer » mène à l’inscription', async () => {
    const onStart = jest.fn()
    await render(<Harness isLast onStart={onStart} />)
    expect(screen.getByText('Commencer')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Commencer : créer mon compte'))
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('chaque point de pagination mène à son écran', async () => {
    const onSelect = jest.fn()
    await render(<Harness onSelect={onSelect} />)
    await fireEvent.press(screen.getByLabelText('Écran 3 sur 3'))
    expect(onSelect).toHaveBeenCalledWith(2)
  })
})

describe('OnboardingScreen', () => {
  const renderScreen = () =>
    act(() =>
      render(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <OnboardingProvider>
            <OnboardingScreen />
          </OnboardingProvider>
        </SafeAreaProvider>
      )
    )

  it('trois affiches : l’appel, le don, le merci', async () => {
    await renderScreen()
    expect(SLIDES.map((s) => s.title)).toEqual(['L’APPEL', 'LE DON', 'LE MERCI'])
    SLIDES.forEach((slide) => {
      expect(screen.getByText(slide.title, { includeHiddenElements: true })).toBeTruthy()
      expect(screen.getByText(slide.body, { includeHiddenElements: true })).toBeTruthy()
    })
  })

  it('expose seulement l’écran affiché au lecteur d’écran ; les autres restent masqués', async () => {
    await renderScreen()
    expect(screen.getByLabelText(/^Écran 1 sur 3\. L’APPEL/)).toBeTruthy()
    expect(screen.queryByLabelText(/^Écran 2 sur 3\. /)).toBeNull()
    expect(screen.queryByLabelText(/^Écran 3 sur 3\. /)).toBeNull()
  })
})
