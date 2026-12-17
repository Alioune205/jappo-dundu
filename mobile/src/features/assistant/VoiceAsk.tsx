/**
 * Micro de l'assistant : le donneur pose sa question de vive voix. Il reste
 * en bas de l'écran (comme une messagerie), sous la conversation.
 *
 * - Maintenir le bouton enregistre, le relâcher envoie (comme un vocal
 *   WhatsApp). Un simple toucher marche aussi : l'écoute continue jusqu'au
 *   toucher suivant. Arrêt automatique après MAX_MS.
 * - Première fois : accord du donneur (sa voix part chez ElevenLabs pour être
 *   transcrite, sa question chez l'IA du serveur pour la réponse), puis
 *   autorisation du micro par le téléphone.
 * - La lecture en cours est coupée avant d'enregistrer : l'assistant ne
 *   s'entend pas lui-même.
 *
 * Le résultat (réponse de l'IA, question de base reconnue, rien compris,
 * panne) remonte à l'écran, qui l'ajoute à la conversation.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import {
  getRecordingPermissionsAsync,
  type RecordingOptions,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio'
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { stopVoice } from '@/features/voice/player'
import { SoundBars } from '@/features/voice/SoundBars'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { ApiError } from '@/lib/api'
import { openSettings } from '@/lib/location'
import { space, useTheme } from '@/theme'
import { consentVoice } from './answers'
import { askByVoice, type AskContext, giveVoiceConsent, hasVoiceConsent, type VoiceAnswer } from './voiceQuestion'

/** Voix seule : mono, 64 kb/s (une question de 5 s pèse environ 40 Ko). */
const RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64_000,
  web: { mimeType: 'audio/webm', bitsPerSecond: 64_000 },
}

/** Appui plus court : simple toucher, l'écoute continue jusqu'au toucher suivant. */
export const HOLD_MS = 600
/** Enregistrement plus court : ignoré (appui involontaire). */
export const MIN_MS = 700
/** Arrêt automatique de l'écoute. */
export const MAX_MS = 15_000

const CONSENT_ID = 'assistant-accord'

export const VOICE_MESSAGES = {
  offline: 'Connexion impossible. Vérifiez votre accès à Internet, ou touchez une image.',
  unavailable: 'Assistant vocal indisponible pour le moment. Touchez une image pour poser votre question.',
  micError: 'Le micro ne répond pas. Touchez une image pour poser votre question.',
  tooShort: 'Maintenez le bouton pendant que vous parlez.',
  allowed: 'Micro autorisé. Maintenez le bouton et parlez.',
}

type Phase = 'idle' | 'consent' | 'starting' | 'recording' | 'sending' | 'denied'

interface VoiceAskProps {
  /** Début d'une nouvelle question : l'écran efface le message précédent. */
  onStart: () => void
  onAnswer: (answer: VoiceAnswer) => void
  onFailure: (message: string) => void
  /** Conversation et position jointes à la question, lues au moment de l'envoi. */
  context?: () => AskContext
}

export function VoiceAsk(props: VoiceAskProps) {
  const { colors } = useTheme()
  const recorder = useAudioRecorder(RECORDING)
  const [phase, setPhase] = useState<Phase>('idle')
  const [tapMode, setTapMode] = useState(false)
  const [hint, setHint] = useState<string | null>(null)

  // Valeurs lues par les fonctions asynchrones (l'état React y serait périmé).
  const phaseRef = useRef<Phase>('idle')
  const consent = useRef<boolean | null>(null)
  const mode = useRef<'hold' | 'tap'>('hold')
  const pressedAt = useRef(0)
  const recordingSince = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(true)
  const handlers = useRef(props)
  useEffect(() => {
    handlers.current = props
  })

  const go = (next: Phase) => {
    phaseRef.current = next
    if (mounted.current) setPhase(next)
  }

  useEffect(() => {
    mounted.current = true
    hasVoiceConsent().then((value) => {
      consent.current = value
    })
    return () => {
      mounted.current = false
      if (timer.current) clearTimeout(timer.current)
      if (phaseRef.current === 'recording' || phaseRef.current === 'starting') {
        // Écran quitté en pleine écoute : rien n'est envoyé.
        phaseRef.current = 'idle'
        try {
          recorder.stop().catch(() => undefined)
        } catch {
          // Enregistreur déjà libéré avec l'écran.
        }
        resetAudioMode()
      }
    }
  }, [recorder])

  async function start() {
    go('starting')
    setHint(null)
    handlers.current.onStart()
    stopVoice()
    try {
      const permission = await getRecordingPermissionsAsync()
      if (!permission.granted) {
        // La fenêtre d'autorisation interrompt l'appui : on attend le suivant.
        const asked = await requestRecordingPermissionsAsync()
        if (asked.granted) setHint(VOICE_MESSAGES.allowed)
        return go(asked.granted ? 'idle' : 'denied')
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      if (phaseRef.current !== 'starting') return
      recorder.record()
      recordingSince.current = Date.now()
      go('recording')
      timer.current = setTimeout(() => void finish(), MAX_MS)
    } catch {
      resetAudioMode()
      go('idle')
      handlers.current.onFailure(VOICE_MESSAGES.micError)
    }
  }

  async function finish() {
    if (phaseRef.current !== 'recording') return
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const duration = Date.now() - recordingSince.current
    go('sending')
    let uri: string | null = null
    try {
      await recorder.stop()
      uri = recorder.uri
    } catch {
      uri = null
    }
    resetAudioMode()
    if (!uri || duration < MIN_MS) {
      setHint(VOICE_MESSAGES.tooShort)
      return go('idle')
    }
    try {
      const answer = await askByVoice(uri, handlers.current.context?.())
      if (mounted.current) handlers.current.onAnswer(answer)
    } catch (error) {
      if (mounted.current)
        handlers.current.onFailure(error instanceof ApiError && error.status === 0 ? VOICE_MESSAGES.offline : VOICE_MESSAGES.unavailable)
    } finally {
      go('idle')
    }
  }

  const pressIn = () => {
    const current = phaseRef.current
    if (current === 'recording' && mode.current === 'tap') return void finish()
    if (current !== 'idle' && current !== 'denied') return
    if (consent.current !== true) {
      stopVoice()
      return go('consent')
    }
    pressedAt.current = Date.now()
    mode.current = 'hold'
    setTapMode(false)
    void start()
  }

  const pressOut = () => {
    const current = phaseRef.current
    if (mode.current !== 'hold' || (current !== 'recording' && current !== 'starting')) return
    if (current === 'recording' && Date.now() - pressedAt.current >= HOLD_MS) return void finish()
    mode.current = 'tap'
    setTapMode(true)
  }

  const accept = async () => {
    stopVoice(CONSENT_ID)
    consent.current = true
    await giveVoiceConsent()
    try {
      const permission = await requestRecordingPermissionsAsync()
      setHint(permission.granted ? VOICE_MESSAGES.allowed : null)
      go(permission.granted ? 'idle' : 'denied')
    } catch {
      go('idle')
      handlers.current.onFailure(VOICE_MESSAGES.micError)
    }
  }

  const decline = () => {
    stopVoice(CONSENT_ID)
    go('idle')
  }

  if (phase === 'consent') return <Consent onAccept={() => void accept()} onDecline={decline} />

  const recording = phase === 'recording'
  const sending = phase === 'sending'
  const { title, wolof } = TITLES[recording ? (tapMode ? 'recordingTap' : 'recording') : phase]

  return (
    <View style={styles.dock}>
      <View style={styles.stage}>
        <SoundBars active={recording} color={colors.brand} mirrored />
        <View style={styles.micArea}>
          <Rings active={recording} color={colors.brand} />
          <Pressable
            onPressIn={pressIn}
            onPressOut={pressOut}
            // Sans onPress, le web ignore un toucher de moins de 50 ms (ni pressIn, ni pressOut).
            onPress={ignorePress}
            // Jamais désactivé pendant un appui : le relâchement doit toujours arriver.
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Envoyer ma question' : 'Parler à l’assistant'}
            accessibilityHint="Maintenez le bouton et posez votre question, en wolof ou en français."
            accessibilityState={{ busy: sending }}
            style={({ pressed }) => [
              styles.mic,
              { backgroundColor: colors.brand, transform: [{ scale: pressed && !recording ? 0.96 : 1 }] },
            ]}
          >
            {sending ? (
              <ActivityIndicator color={colors.onBrand} />
            ) : (
              <Icon name={recording ? 'stop' : 'mic'} size={recording ? 28 : 34} color="onBrand" strokeWidth={2.2} />
            )}
          </Pressable>
        </View>
        <SoundBars active={recording} color={colors.brand} />
      </View>
      <View style={styles.texts} accessibilityLiveRegion="polite">
        <Text variant="bodyStrong" style={styles.center}>
          {title}
        </Text>
        <Text variant="caption" tone="muted" style={styles.center}>
          {hint && phase === 'idle' ? hint : wolof}
        </Text>
      </View>
      <Countdown active={recording} color={colors.brand} track={colors.raised} />
      {phase === 'denied' ? (
        <View style={styles.denied}>
          <Text variant="body" tone="muted" style={styles.center}>
            Le micro est bloqué. Autorisez-le dans les réglages du téléphone, ou touchez une image.
          </Text>
          <Button label="Ouvrir les réglages" variant="secondary" onPress={openSettings} />
        </View>
      ) : null}
    </View>
  )
}

const TITLES: Record<Exclude<Phase, 'consent'> | 'recordingTap', { title: string; wolof: string }> = {
  idle: { title: 'Maintenez et parlez', wolof: 'Bësal te wax · wolof walla français' },
  denied: { title: 'Micro désactivé', wolof: 'Bësal te wax' },
  starting: { title: 'Un instant…', wolof: 'Xaaral tuuti' },
  recording: { title: 'Je vous écoute… relâchez pour envoyer', wolof: 'Maa ngi lay déglu' },
  recordingTap: { title: 'Je vous écoute… touchez pour envoyer', wolof: 'Maa ngi lay déglu' },
  sending: { title: 'Je cherche la réponse…', wolof: 'Xaaral tuuti' },
}

/** Accord du donneur avant le premier envoi de sa voix (à la place du micro, en bas de l'écran). */
function Consent({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  const { colors } = useTheme()
  return (
    <View style={styles.consent}>
      <View style={styles.row}>
        <View style={[styles.consentIcon, { backgroundColor: colors.brandSoft }]}>
          <Icon name="mic" size={22} color="brand" />
        </View>
        <Text variant="heading" style={styles.flex}>
          Parler à l’assistant
        </Text>
        <VoiceButton id={CONSENT_ID} sources={consentVoice()} />
      </View>
      <Text variant="body" tone="muted">
        Pour comprendre votre question, votre voix est envoyée à ElevenLabs, qui la transforme en texte. Pour y
        répondre, ce texte part chez un service d’IA (Google Gemini, ou Grok en secours) avec votre prénom, votre
        aptitude au don et les centres proches. Jappo Dundu ne garde pas votre enregistrement ; la conversation
        reste sur votre téléphone. L’assistant peut retenir vos préférences (centre, jours libres), jamais votre
        santé : vous les voyez et les effacez dans « Ce que l’assistant retient ».
      </Text>
      <Button label="J’accepte" onPress={onAccept} />
      <Button label="Non merci" variant="ghost" onPress={onDecline} />
    </View>
  )
}

/** Deux anneaux autour du micro (comme la maquette) ; ils battent pendant l'écoute, sauf si le téléphone limite les animations. */
function Rings({ active, color }: { active: boolean; color: string }) {
  const reduced = useReducedMotion()
  const beat = useSharedValue(0)
  useEffect(() => {
    if (active && !reduced) {
      beat.value = withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true)
    } else {
      cancelAnimation(beat)
      beat.value = 0
    }
  }, [active, reduced, beat])
  const outer = useAnimatedStyle(() => ({ transform: [{ scale: 1 + beat.value * 0.14 }], opacity: 1 - beat.value * 0.3 }))
  const inner = useAnimatedStyle(() => ({ transform: [{ scale: 1 + beat.value * 0.07 }] }))
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.ring, ring(OUTER), { backgroundColor: tint(color, active ? 0.12 : 0.07) }, outer]} />
      <Animated.View pointerEvents="none" style={[styles.ring, ring(INNER), { backgroundColor: tint(color, active ? 0.2 : 0.12) }, inner]} />
    </>
  )
}

/** Jauge des MAX_MS d'écoute : le donneur voit quand l'enregistrement va s'arrêter seul. */
function Countdown({ active, color, track }: { active: boolean; color: string; track: string }) {
  const progress = useSharedValue(0)
  useEffect(() => {
    if (active) {
      progress.value = 0
      // Indication de durée, pas une décoration : elle avance même si les animations sont limitées.
      progress.value = withTiming(1, { duration: MAX_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never })
    } else {
      cancelAnimation(progress)
      progress.value = 0
    }
  }, [active, progress])
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }))
  return (
    <View
      style={[styles.track, { backgroundColor: track, opacity: active ? 1 : 0 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[styles.fill, { backgroundColor: color }, fill]} />
    </View>
  )
}

const ignorePress = () => undefined

function resetAudioMode() {
  // Après l'écoute, le son repart vers le haut-parleur (et non l'écouteur de l'iPhone).
  setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined)
}

/** Couleur de marque (#RRGGBB) avec transparence, pour les anneaux. */
function tint(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const MIC = 72
const INNER = 96
const OUTER = 120
const ring = (size: number) => ({ width: size, height: size, borderRadius: size / 2 })

const styles = StyleSheet.create({
  dock: { alignItems: 'center', gap: space.xs },
  stage: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  micArea: { width: OUTER, height: OUTER, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute' },
  mic: {
    width: MIC,
    height: MIC,
    borderRadius: MIC / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7A0A10',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  texts: { alignItems: 'center', gap: 2, paddingHorizontal: space.md },
  center: { textAlign: 'center' },
  track: { width: 140, height: 4, borderRadius: 2, overflow: 'hidden', marginTop: space.sm },
  fill: { height: 4, borderRadius: 2 },
  denied: { alignSelf: 'stretch', gap: space.md, marginTop: space.sm },
  consent: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
  consentIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
})
