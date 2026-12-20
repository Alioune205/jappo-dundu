/**
 * Barre de l'assistant, en bas de l'écran comme dans une messagerie : le
 * bouton des images, un champ pour écrire la question et le micro (qui devient
 * « Envoyer » dès que le donneur écrit).
 *
 * - Micro : maintenir le bouton enregistre, le relâcher envoie (comme un vocal
 *   WhatsApp). Un simple toucher marche aussi : l'écoute continue jusqu'au
 *   toucher suivant. Arrêt automatique après MAX_MS.
 * - Écrire : pour ceux qui ne peuvent pas parler ou préfèrent le français
 *   écrit. Le texte part à l'écran, qui l'envoie au serveur.
 * - Première fois : accord du donneur (sa voix part chez ElevenLabs pour être
 *   transcrite, sa question chez l'IA du serveur pour la réponse), puis, pour
 *   le micro, autorisation du téléphone. Une question écrite part juste après
 *   l'accord.
 * - La lecture en cours est coupée avant d'enregistrer : l'assistant ne
 *   s'entend pas lui-même.
 *
 * Le résultat (réponse de l'IA, question de base reconnue, rien compris,
 * panne) remonte à l'écran avec l'enregistrement, qui ajoute l'échange à la
 * conversation.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native'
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
import { space, type as typography, useTheme } from '@/theme'
import { consentVoice } from './answers'
import type { Recording } from './conversation'
import { askByVoice, type AskContext, giveVoiceConsent, hasVoiceConsent, type Language, type VoiceAnswer } from './voiceQuestion'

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
/** Question écrite : même limite que le serveur (DonorQuestionSerializer). */
export const MAX_TEXT = 300

const CONSENT_ID = 'assistant-accord'

export const VOICE_MESSAGES = {
  offline: 'Connexion impossible. Vérifiez votre accès à Internet, ou touchez une image.',
  unavailable: 'Assistant indisponible pour le moment. Touchez une image pour poser votre question.',
  micError: 'Le micro ne répond pas. Écrivez votre question ou touchez une image.',
  tooShort: 'Maintenez le bouton pendant que vous parlez.',
  allowed: 'Micro autorisé. Maintenez le bouton et parlez.',
}

export const PLACEHOLDER: Record<Language, string> = {
  wo: 'Bindal walla waxal…',
  fr: 'Écrivez votre question…',
}

type Phase = 'idle' | 'consent' | 'starting' | 'recording' | 'sending' | 'denied'

interface VoiceAskProps {
  /** Début d'une nouvelle question : l'écran coupe la lecture en cours. */
  onStart: () => void
  /** La note vocale part au serveur : l'écran l'affiche aussitôt, en attente de la réponse. */
  onSending?: (recording: Recording) => void
  onAnswer: (answer: VoiceAnswer, recording: Recording) => void
  /** `recording` : la question était enregistrée (elle reste dans la conversation). */
  onFailure: (message: string, recording?: Recording) => void
  /** Question écrite, à envoyer (l'accord du donneur est déjà donné). */
  onText: (text: string) => void
  /** Conversation, position et langue jointes à la question, lues au moment de l'envoi. */
  context?: () => AskContext
  /** Micro disponible (transcription par le serveur) ; sinon le donneur écrit. */
  micOn?: boolean
  language?: Language
  /** Bouton des images (questions de base) ; absent : pas de bouton. */
  onImages?: () => void
  imagesOpen?: boolean
  /**
   * Une question attend sa réponse : rien ne part avant elle (deux réponses
   * mêlées dans la conversation et l'historique envoyé à l'IA).
   */
  blocked?: boolean
  /** Le micro prépare, écoute ou envoie : l'écran retient ses propres envois pendant ce temps. */
  onBusyChange?: (busy: boolean) => void
}

export function VoiceAsk(props: VoiceAskProps) {
  const { micOn = true, language = 'wo' } = props
  const { colors } = useTheme()
  const recorder = useAudioRecorder(RECORDING)
  const [phase, setPhase] = useState<Phase>('idle')
  const [tapMode, setTapMode] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [text, setText] = useState('')

  // Valeurs lues par les fonctions asynchrones (l'état React y serait périmé).
  const phaseRef = useRef<Phase>('idle')
  const consent = useRef<boolean | null>(null)
  /** Question écrite en attente de l'accord du donneur. */
  const pendingText = useRef<string | null>(null)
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
    const recording: Recording = { uri, durationMs: duration }
    if (mounted.current) handlers.current.onSending?.(recording)
    try {
      const answer = await askByVoice(uri, handlers.current.context?.())
      if (mounted.current) handlers.current.onAnswer(answer, recording)
    } catch (error) {
      if (mounted.current)
        handlers.current.onFailure(
          error instanceof ApiError && error.status === 0 ? VOICE_MESSAGES.offline : VOICE_MESSAGES.unavailable,
          recording
        )
    } finally {
      go('idle')
    }
  }

  const pressIn = () => {
    const current = phaseRef.current
    if (current === 'recording' && mode.current === 'tap') return void finish()
    if (current !== 'idle' && current !== 'denied') return
    if (handlers.current.blocked) return
    Keyboard.dismiss()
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

  const send = (value: string) => {
    setText('')
    setHint(null)
    Keyboard.dismiss()
    handlers.current.onText(value)
  }

  const submit = () => {
    const value = text.trim()
    const current = phaseRef.current
    if (!value || (current !== 'idle' && current !== 'denied') || handlers.current.blocked) return
    if (consent.current !== true) {
      pendingText.current = value
      Keyboard.dismiss()
      stopVoice()
      return go('consent')
    }
    send(value)
  }

  const accept = async () => {
    stopVoice(CONSENT_ID)
    consent.current = true
    await giveVoiceConsent()
    const pending = pendingText.current
    if (pending !== null) {
      // Accord donné en écrivant : la question part, sans demander le micro.
      pendingText.current = null
      go('idle')
      return send(pending)
    }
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
    // La question écrite reste dans le champ.
    pendingText.current = null
    go('idle')
  }

  const recording = phase === 'recording'
  const sending = phase === 'sending'
  const busy = phase === 'starting' || recording || sending
  useEffect(() => {
    handlers.current.onBusyChange?.(busy)
  }, [busy])

  if (phase === 'consent') return <Consent onAccept={() => void accept()} onDecline={decline} />

  const typed = text.trim().length > 0
  // Au repos seulement : un appui en cours doit toujours pouvoir se terminer.
  const blocked = props.blocked === true && !busy
  const status = busy ? TITLES[recording ? (tapMode ? 'recordingTap' : 'recording') : (phase as 'starting' | 'sending')] : null

  return (
    <View style={styles.dock}>
      {hint && !busy ? (
        <Text variant="caption" tone="muted" style={styles.center} accessibilityLiveRegion="polite">
          {hint}
        </Text>
      ) : null}
      <View style={styles.row}>
        {props.onImages && !busy ? (
          <Pressable
            onPress={props.onImages}
            accessibilityRole="button"
            accessibilityLabel="Questions en images"
            accessibilityState={{ expanded: props.imagesOpen === true }}
            hitSlop={4}
            style={({ pressed }) => [
              styles.images,
              {
                backgroundColor: props.imagesOpen ? colors.brandSoft : colors.surface,
                borderColor: props.imagesOpen ? colors.brand : colors.line,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon name="grid" size={22} color={props.imagesOpen ? 'brand' : 'fg'} />
          </Pressable>
        ) : null}

        {status ? (
          <View style={[styles.field, styles.status, { backgroundColor: colors.brandSoft }]} accessibilityLiveRegion="polite">
            <SoundBars active={recording} color={colors.brand} height={20} bars={4} width={3} mirrored />
            <View style={styles.flex}>
              <Text variant="label" numberOfLines={2}>
                {status.title}
              </Text>
              {language === 'wo' ? (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {status.wolof}
                </Text>
              ) : null}
            </View>
          </View>
        ) : (
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={PLACEHOLDER[language]}
            placeholderTextColor={colors.subtle}
            multiline
            maxLength={MAX_TEXT}
            returnKeyType="send"
            // Entrée envoie (téléphone : submitBehavior ; web : blurOnSubmit).
            submitBehavior="blurAndSubmit"
            blurOnSubmit
            onSubmitEditing={submit}
            accessibilityLabel="Écrire votre question"
            style={[styles.field, styles.input, { backgroundColor: colors.raised, color: colors.fg }]}
          />
        )}

        {micOn && !typed ? (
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
              accessibilityState={{ busy: sending, disabled: blocked }}
              style={({ pressed }) => [
                styles.round,
                { backgroundColor: colors.brand, opacity: blocked ? 0.45 : 1, transform: [{ scale: pressed && !recording && !blocked ? 0.96 : 1 }] },
              ]}
            >
              {sending ? (
                <ActivityIndicator color={colors.onBrand} />
              ) : (
                <Icon name={recording ? 'stop' : 'mic'} size={recording ? 24 : 28} color="onBrand" strokeWidth={2.2} />
              )}
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={submit}
            disabled={!typed || busy || blocked}
            accessibilityRole="button"
            accessibilityLabel="Envoyer le message"
            accessibilityState={{ disabled: !typed || busy || blocked }}
            style={({ pressed }) => [
              styles.round,
              { backgroundColor: typed ? colors.brand : colors.raised, opacity: blocked ? 0.45 : pressed ? 0.85 : 1 },
            ]}
          >
            <Icon name="send" size={24} color={typed ? 'onBrand' : 'subtle'} strokeWidth={2} />
          </Pressable>
        )}
      </View>
      <Countdown active={recording} color={colors.brand} track={colors.raised} />
      {phase === 'denied' ? (
        <View style={styles.denied}>
          <Text variant="body" tone="muted" style={styles.center}>
            Le micro est bloqué. Autorisez-le dans les réglages du téléphone, écrivez votre question ou touchez une image.
          </Text>
          <Button label="Ouvrir les réglages" variant="secondary" onPress={openSettings} />
        </View>
      ) : null}
    </View>
  )
}

const TITLES: Record<'starting' | 'recording' | 'recordingTap' | 'sending', { title: string; wolof: string }> = {
  starting: { title: 'Un instant…', wolof: 'Xaaral tuuti' },
  recording: { title: 'Je vous écoute… relâchez pour envoyer', wolof: 'Maa ngi lay déglu' },
  recordingTap: { title: 'Je vous écoute… touchez pour envoyer', wolof: 'Maa ngi lay déglu' },
  sending: { title: 'Je cherche la réponse…', wolof: 'Xaaral tuuti' },
}

/** Accord du donneur avant sa première question (à la place de la barre, en bas de l'écran). */
function Consent({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  const { colors } = useTheme()
  return (
    <View style={styles.consent}>
      <View style={styles.consentHead}>
        <View style={[styles.consentIcon, { backgroundColor: colors.brandSoft }]}>
          <Icon name="mic" size={22} color="brand" />
        </View>
        <Text variant="heading" style={styles.flex}>
          Parler à l’assistant
        </Text>
        <VoiceButton id={CONSENT_ID} sources={consentVoice()} />
      </View>
      <Text variant="body" tone="muted">
        Pour comprendre une question parlée, votre voix est envoyée à ElevenLabs, qui la transforme en texte. Pour y
        répondre, votre question (dite ou écrite) part chez un service d’IA (Google Gemini, ou Grok en secours) avec
        votre prénom, votre aptitude au don et les centres proches. Jappo Dundu ne garde pas votre enregistrement ; la
        conversation reste sur votre téléphone. L’assistant peut retenir vos préférences (centre, jours libres), jamais
        votre santé : vous les voyez et les effacez dans « Ce que l’assistant retient ».
      </Text>
      <Button label="J’accepte" onPress={onAccept} />
      <Button label="Non merci" variant="ghost" onPress={onDecline} />
    </View>
  )
}

/** Anneau autour du micro ; il bat pendant l'écoute, sauf si le téléphone limite les animations. */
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
  if (!active) return null
  return <Animated.View pointerEvents="none" style={[styles.ring, ring(RING), { backgroundColor: tint(color, 0.18) }, outer]} />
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
  if (!active) return null
  return (
    <View style={[styles.track, { backgroundColor: track }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.fill, { backgroundColor: color }, fill]} />
    </View>
  )
}

const ignorePress = () => undefined

function resetAudioMode() {
  // Après l'écoute, le son repart vers le haut-parleur (et non l'écouteur de l'iPhone).
  setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined)
}

/** Couleur de marque (#RRGGBB) avec transparence, pour l'anneau. */
function tint(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** Micro et bouton d'envoi : grands, faciles à toucher. */
const ROUND = 56
const RING = 76
const ring = (size: number) => ({ width: size, height: size, borderRadius: size / 2, left: (ROUND - size) / 2, top: (ROUND - size) / 2 })

const styles = StyleSheet.create({
  dock: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  images: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  field: { flex: 1, minHeight: ROUND, borderRadius: ROUND / 2 },
  input: {
    ...typography.body,
    maxHeight: 132,
    paddingHorizontal: space.lg + 2,
    paddingTop: 16,
    paddingBottom: 16,
    textAlignVertical: 'center',
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  micArea: { width: ROUND, height: ROUND },
  ring: { position: 'absolute' },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: ROUND / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { alignSelf: 'center', width: 160, height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  denied: { gap: space.md },
  consent: { gap: space.md },
  consentHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  consentIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
})
