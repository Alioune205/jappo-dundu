// Environnement de test : modules natifs remplacés par leurs simulations officielles.
// Les tests couvrent toutes les fonctions, y compris celles masquées par défaut.
process.env.EXPO_PUBLIC_FULL_FEATURES = 'true'
// SDK 58 (Reanimated 4.7, Worklets 0.13) : les simulations officielles
// remplacent les modules natifs ; setUpTests() initialise le module natif.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'))
// Reanimated 4.7 lance son initialisation native (gestion des animations CSS)
// même sous Jest, où seul le moteur JS existe : on la neutralise.
jest.mock('react-native-reanimated/src/initializers.native', () => ({ initializeReanimatedModule: () => {} }))
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}))
// Lecteur audio simulé : les tests déclenchent la fin d'un morceau avec
// `player.finish()` et lisent les sources passées à `replace`.
// Enregistreur simulé (micro de l'assistant) : un seul, `uri` fixé à l'arrêt.
jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  RecordingPresets: { HIGH_QUALITY: { extension: '.m4a', sampleRate: 44100, numberOfChannels: 2, bitRate: 128000 } },
  getRecordingPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  requestRecordingPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  useAudioRecorder: jest.fn(() => {
    const audio = jest.requireMock('expo-audio')
    if (!audio.__recorder) {
      const recorder = {
        uri: null,
        prepareToRecordAsync: jest.fn(() => Promise.resolve()),
        record: jest.fn(),
        stop: jest.fn(() => {
          recorder.uri = 'file:///cache/question.m4a'
          return Promise.resolve()
        }),
      }
      audio.__recorder = recorder
    }
    return audio.__recorder
  }),
  createAudioPlayer: jest.fn(() => {
    const listeners = new Set()
    return {
      replace: jest.fn(),
      play: jest.fn(),
      pause: jest.fn(),
      seekTo: jest.fn(() => Promise.resolve()),
      remove: jest.fn(),
      addListener: jest.fn((_event, listener) => {
        listeners.add(listener)
        return { remove: () => listeners.delete(listener) }
      }),
      finish: () => listeners.forEach((listener) => listener({ didJustFinish: true })),
    }
  }),
}))
// Dessin de la vague de Jappo IA : pas de carte graphique sous Jest.
jest.mock('expo-gl', () => ({ GLView: () => null }))
