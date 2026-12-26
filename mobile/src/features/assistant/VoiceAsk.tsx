/**
 * Barre de l'assistant, en bas de l'écran : un seul bloc arrondi, avec un
 * champ pour écrire la question et le micro (qui devient « Envoyer » dès que
 * le donneur écrit). Le fond de la barre et la vague de la voix sont dessinés
 * derrière elle (Glow) : pendant l'écoute, le champ s'efface pour la laisser voir.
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
import { ActivityIndicator, Keyboard, type LayoutChangeEvent, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import {
  getRecordingPermissionsAsync,
  type RecordingOptions,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio'
import Animated, { ZoomIn } from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { stopVoice } from '@/features/voice/player'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { ApiError } from '@/lib/api'
import { openSettings } from '@/lib/location'
import { fonts, motion, space, useTheme } from '@/theme'
import { consentVoice } from './answers'
import type { Recording } from './conversation'
import { Day } from './night'
import { useVoiceMeter } from './voiceMeter'
import { askByVoice, type AskContext, giveVoiceConsent, hasVoiceConsent, type Language, type VoiceAnswer } from './voiceQuestion'

/** Voix seule : mono, 64 kb/s (une question de 5 s pèse environ 40 Ko). */
const RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64_000,
  // Volume de la voix, suivi par l'onde d'écoute.
  isMeteringEnabled: true,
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
  offline: 'Connexion impossible. Vérifiez votre accès à Internet, ou touchez une des questions.',
  unavailable: 'Assistant indisponible pour le moment. Réessayez dans un instant, ou touchez une des questions.',
  micError: 'Le micro ne répond pas. Écrivez votre question ou touchez-en une.',
  tooShort: 'Maintenez le bouton pendant que vous parlez.',
  allowed: 'Micro autorisé. Maintenez le bouton et parlez.',
}

export const PLACEHOLDER: Record<Language, string> = {
  wo: 'Bindal walla waxal…',
  fr: 'Écrivez votre question…',
}

export type Phase = 'idle' | 'consent' | 'starting' | 'recording' | 'sending' | 'denied'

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
  /**
   * Une question attend sa réponse : rien ne part avant elle (deux réponses
   * mêlées dans la conversation et l'historique envoyé à l'IA).
   */
  blocked?: boolean
  /** Où en est le micro : l'écran retient ses propres envois et éclaire la vague. */
  onPhaseChange?: (phase: Phase) => void
  /** L'assistant parle ou cherche : le champ s'efface devant la vague. Le toucher fait taire la voix. */
  covered?: boolean
  /** Hauteur de la barre : elle grandit avec une question écrite sur plusieurs lignes. */
  onBarHeight?: (height: number) => void
}

export function VoiceAsk(props: VoiceAskProps) {
  const { micOn = true, language = 'wo', covered = false, onBarHeight } = props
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
  useVoiceMeter(recorder, recording)
  const busy = phase === 'starting' || recording || sending
  useEffect(() => {
    handlers.current.onPhaseChange?.(phase)
  }, [phase])

  if (phase === 'consent')
    return (
      <Day>
        <Consent onAccept={() => void accept()} onDecline={decline} />
      </Day>
    )

  const typed = text.trim().length > 0
  // Au repos seulement : un appui en cours doit toujours pouvoir se terminer.
  const blocked = props.blocked === true && !busy
  // L'assistant parle et rien n'est commencé dans le champ : la vague prend toute la barre.
  const faded = covered && !typed

  return (
    <View style={styles.dock}>
      {hint && !busy ? (
        <Text variant="label" tone="muted" style={styles.center} accessibilityLiveRegion="polite">
          {hint}
        </Text>
      ) : null}
      {phase === 'denied' ? (
        <View style={styles.denied}>
          <Text variant="body" tone="muted" style={styles.center}>
            Le micro est bloqué. Autorisez-le dans les réglages du téléphone, écrivez votre question ou touchez-en une.
          </Text>
          <Button label="Ouvrir les réglages" variant="secondary" style={styles.settings} onPress={openSettings} />
        </View>
      ) : null}
      <View style={styles.bar} onLayout={(event: LayoutChangeEvent) => onBarHeight?.(event.nativeEvent.layout.height)}>
        {busy ? (
          <View style={styles.field}>{recording ? <Countdown /> : null}</View>
        ) : (
          <TextInput
            value={text}
            onChangeText={setText}
            // Toucher la barre pendant que l'assistant parle : il se tait et laisse écrire.
            onFocus={() => stopVoice()}
            placeholder={PLACEHOLDER[language]}
            placeholderTextColor={colors.subtle}
            selectionColor={CARET}
            multiline
            // Le web ouvre deux lignes d'office ; le téléphone suit le texte tout seul.
            {...(Platform.OS === 'web' ? { rows: Math.min(4, Math.ceil((text.length + 1) / 26)) } : null)}
            maxLength={MAX_TEXT}
            returnKeyType="send"
            // Entrée envoie (téléphone : submitBehavior ; web : blurOnSubmit).
            submitBehavior="blurAndSubmit"
            blurOnSubmit
            onSubmitEditing={submit}
            accessibilityLabel="Écrire votre question"
            style={[styles.field, styles.input, { color: colors.fg }, faded ? styles.faded : null]}
          />
        )}

        {micOn && !typed ? (
          <Pressable
            onPressIn={pressIn}
            onPressOut={pressOut}
            // Sans onPress, le web ignore un toucher de moins de 50 ms (ni pressIn, ni pressOut).
            onPress={ignorePress}
            // Jamais désactivé pendant un appui : le relâchement doit toujours arriver.
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Envoyer ma question' : 'Parler à l’assistant'}
            accessibilityHint={
              recording
                ? tapMode
                  ? 'Touchez pour envoyer.'
                  : 'Relâchez pour envoyer.'
                : 'Maintenez le bouton et posez votre question, en wolof ou en français.'
            }
            accessibilityState={{ busy: sending, disabled: blocked }}
            style={({ pressed }) => [
              styles.round,
              // Pendant l'écoute, le bouton s'inverse : toucher ou relâcher envoie, comme pour une question écrite.
              { backgroundColor: recording ? '#FFFFFF' : colors.brand, opacity: blocked ? 0.55 : 1 },
              pressed && !recording && !blocked ? styles.pressed : null,
            ]}
          >
            {sending ? (
              <ActivityIndicator color={colors.onBrand} />
            ) : (
              <Animated.View key={recording ? 'send' : 'mic'} entering={ZoomIn.duration(motion.base)}>
                <Icon name={recording ? 'arrowUp' : 'mic'} size={27} color={recording ? 'brand' : 'onBrand'} strokeWidth={2.1} />
              </Animated.View>
            )}
          </Pressable>
        ) : (
          <Pressable
            onPress={submit}
            disabled={!typed || busy || blocked}
            accessibilityRole="button"
            accessibilityLabel="Envoyer le message"
            accessibilityState={{ disabled: !typed || busy || blocked }}
            style={({ pressed }) => [
              styles.round,
              { backgroundColor: typed ? colors.brand : colors.raised, opacity: blocked ? 0.55 : 1 },
              pressed ? styles.pressed : null,
            ]}
          >
            <Icon name="arrowUp" size={27} color={typed ? 'onBrand' : 'subtle'} strokeWidth={2.1} />
          </Pressable>
        )}
      </View>
    </View>
  )
}

/** Sur la fin de l'écoute, le temps qui reste avant l'envoi automatique ; rien avant. */
function Countdown() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const since = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 250)
    return () => clearInterval(timer)
  }, [])
  const left = Math.max(0, Math.round(MAX_MS / 1000) - seconds)
  if (left > ENDING_S) return null
  return <Text variant="heading" style={styles.countdown}>{`−${left} s`}</Text>
}

/** Accord du donneur avant sa première question (à la place de la barre, en bas de l'écran). */
function Consent({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  const { colors } = useTheme()
  return (
    <View style={[styles.consent, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={styles.consentHead}>
        <View style={[styles.consentIcon, { backgroundColor: colors.brandSoft }]}>
          <Icon name="mic" size={22} color="brand" />
        </View>
        <Text variant="heading" style={styles.flex}>
          Parler à l’assistant
        </Text>
        <VoiceButton id={CONSENT_ID} sources={consentVoice()} />
      </View>
      <Text variant="caption" tone="muted">
        Vous pouvez poser votre question à voix haute ou l’écrire. Votre voix est envoyée pour être transformée en texte.
        Pour vous répondre, l’assistant tient compte de votre prénom, de votre aptitude au don et des centres proches.
        Jappo Dundu ne garde pas votre enregistrement ; la conversation reste sur votre téléphone. L’assistant peut
        retenir vos préférences (centre, jours libres), jamais votre santé : vous les voyez et les effacez dans « Ce que
        l’assistant retient ».
      </Text>
      <Button label="J’accepte" style={styles.accept} onPress={onAccept} />
      <Button label="Non merci" variant="ghost" onPress={onDecline} />
    </View>
  )
}

const ignorePress = () => undefined

function resetAudioMode() {
  // Après l'écoute, le son repart vers le haut-parleur (et non l'écouteur de l'iPhone).
  setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined)
}

/** Micro et bouton d'envoi : grands, faciles à toucher. */
const ROUND = 56
const ENDING_S = 5
const CARET = '#FF8A80'
/** Le navigateur entoure le champ actif d'un trait : la barre suffit. */
const NO_OUTLINE = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null

const styles = StyleSheet.create({
  dock: { gap: space.md },
  bar: { flexDirection: 'row', alignItems: 'flex-end', minHeight: 76, paddingVertical: 10, paddingLeft: 28, paddingRight: 10, gap: space.sm },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  field: { flex: 1, minHeight: ROUND, justifyContent: 'center' },
  input: {
    fontFamily: fonts.regular,
    fontSize: 18,
    lineHeight: 26,
    maxHeight: 134,
    paddingHorizontal: 0,
    paddingTop: 15,
    paddingBottom: 15,
    textAlignVertical: 'center',
    ...NO_OUTLINE,
  },
  faded: { opacity: 0 },
  countdown: { color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: ROUND / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.95 }] },
  settings: { height: 50, borderRadius: 25 },
  denied: { gap: space.md },
  consent: { gap: space.md, padding: space.lg, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth },
  accept: { height: 50, borderRadius: 25 },
  consentHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  consentIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
})
