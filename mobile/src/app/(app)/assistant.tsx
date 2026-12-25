import React, { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import {
  answerFor,
  ASSISTANT_LINES,
  availableQuestions,
  FRENCH_LINES,
  mostUrgent,
  notUnderstoodVoice,
  orderedQuestions,
  QUESTIONS,
  type Question,
  recordedLine,
  unavailableVoice,
} from '@/features/assistant/answers'
import { AlertsAnswer, EligibilityAnswer, PrepareAnswer, WhereAnswer } from '@/features/assistant/cards'
import {
  answeredTurn,
  type Asked,
  canRetry,
  conversationLanguage,
  exchanges,
  failedTurn,
  pendingTurn,
  pendingVoiceTurn,
  type Recording,
  replyVoice,
  speaksAloud,
  spoken,
  SUGGESTED_CAPTION,
  tappedTurn,
  type Turn,
  TYPED_CAPTION,
  voiceAsked,
} from '@/features/assistant/conversation'
import { ListenButton, Said } from '@/features/assistant/Said'
import { Thinking } from '@/features/assistant/Thinking'
import { VOICE_MESSAGES, VoiceAsk } from '@/features/assistant/VoiceAsk'
import { VoiceNote } from '@/features/assistant/VoiceNote'
import {
  askByText,
  askByVoice,
  type AskContext,
  getAssistantLanguage,
  type Language,
  setAssistantLanguage,
  type Suggestion,
  type VoiceAnswer,
} from '@/features/assistant/voiceQuestion'
import { Welcome } from '@/features/assistant/Welcome'
import { playVoice, stopVoice } from '@/features/voice/player'
import { ApiError } from '@/lib/api'
import { useDeviceLocation } from '@/lib/location'
import { QK, useDonor, useNearby, useNearbyCenters, useSharedOrigin, useVoiceAssistant } from '@/lib/queries'
import { editorial, motion, radius, space, useTheme } from '@/theme'
import type { DonorProfile } from '@/types/api'

/** Note vocale de chaque réponse de la conversation. */
const voiceId = (turn: Pick<Turn, 'id'>) => `assistant-reponse-${turn.id}`
/** Note vocale de la question parlée du donneur. */
const questionId = (turn: Pick<Turn, 'id'>) => `assistant-question-${turn.id}`

/** La carte puis les questions suivantes laissent la phrase commencer. */
const AFTER_WORDS_MS = 350

/** Bulle du donneur : le papier crème, un ton plus soutenu. */
const USER_LIGHT = '#F0E9DD'

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'wo', label: 'Wolof' },
  { id: 'fr', label: 'Français' },
]

/**
 * Assistant « Jappo IA ». Il s'ouvre en silence sur une seule question et
 * quatre réponses possibles ; le donneur parle (micro), écrit ou touche une
 * question. La réponse est posée sur la page, sans décor.
 *
 * - Voix : la réponse n'est lue d'elle-même que si le donneur a parlé ou
 *   touché une question en wolof ; sinon « Écouter » la lit.
 * - Langue : wolof par défaut, ou français (choix gardé sur le téléphone). En
 *   français, la voix est transcrite en français et l'assistant répond en
 *   français, écrit et dit par la voix du serveur ; aucun enregistrement wolof
 *   n'est lu.
 * - Avec l'IA du serveur (Gemini), la réponse est rédigée d'après ses données
 *   (aptitude, centres et alertes proches), suivie de deux ou trois questions
 *   à poser ensuite. Les quatre questions de base posées en wolof gardent
 *   leurs enregistrements.
 * - Sans IA, la question est reconnue parmi les quatre questions de base ;
 *   elles restent toujours disponibles à l'écran.
 *
 * Le micro n'apparaît que si le serveur peut transcrire (clé ElevenLabs) ;
 * écrire reste toujours possible. La conversation reste sur le téléphone et
 * s'efface en quittant l'écran ; seules les préférences dites par le donneur
 * (centre, jours libres…) sont gardées par le serveur, visibles et effaçables
 * dans « Ce que l'assistant retient ». À l'ouverture, la question la plus utile
 * au donneur vient en premier. Mêmes données que les écrans Centres et
 * Alertes (mêmes requêtes, même cache).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function AssistantScreen() {
  const { data: donor } = useDonor()
  return donor ? <Assistant donor={donor} /> : null
}

function Assistant({ donor }: { donor: DonorProfile }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { colors, scheme } = useTheme()
  const { paper } = editorial(scheme, colors)
  const [turns, setTurns] = useState<Turn[]>([])
  const [chosen, setChosen] = useState<Language | null>(null)
  /** Le micro prépare, écoute ou envoie : aucune autre question ne part pendant ce temps. */
  const [micBusy, setMicBusy] = useState(false)
  const nextId = useRef(1)
  // Change à chaque nouvelle conversation : une réponse arrivée après coup est ignorée.
  const generation = useRef(0)
  const alive = useRef(true)
  /** Échange dont la réponse est attendue (garde-fou contre deux envois rapprochés). */
  const asking = useRef<number | null>(null)
  /** Note vocale envoyée par la barre du bas : l'échange qui attend sa réponse. */
  const voicePending = useRef<{ id: number; round: number; language: Language } | null>(null)
  const questions = availableQuestions()
  const available = questions.map((q) => q.id)
  const status = useVoiceAssistant()
  const micOn = status.data?.enabled === true && questions.length > 0
  const queryClient = useQueryClient()
  const language: Language = chosen ?? 'wo'
  const french = language === 'fr'

  // Origine des distances : position du téléphone, sinon celle du profil (comme Centres et Alertes).
  const location = useDeviceLocation()
  const device = useSharedOrigin(location.coords)
  const profile = donor.latitude != null && donor.longitude != null ? { latitude: donor.latitude, longitude: donor.longitude } : null
  const origin = device ?? profile
  const centers = useNearbyCenters(origin, null)
  const nearest = centers.data?.[0] ?? null
  const nearby = useNearby(location.coords, { enabled: origin !== null, live: false })
  const urgent = useMemo(() => mostUrgent(nearby.data ?? []), [nearby.data])

  const known = {
    hasOrigin: origin !== null,
    locating: location.status === 'checking' || location.locating,
    centersLoading: centers.isLoading,
    nearest,
    alertsLoading: nearby.isLoading,
    urgent,
    donor,
  }
  const last = turns.at(-1) ?? null
  /** Une question attend sa réponse : rien d'autre ne part au serveur avant elle. */
  const waiting = turns.some((item) => item.status === 'pending')
  // Questions proposées : en français si le donneur l'a choisi, sinon dans la langue de la dernière réponse.
  const conversation = french ? 'fr' : conversationLanguage(turns)
  // Réponse enregistrée en cours : celle du dernier échange.
  const current = last?.status === 'done' && last.recorded && last.card ? { turn: last, answer: answerFor(last.card, known) } : null

  useEffect(() => {
    alive.current = true
    getAssistantLanguage().then((value) => {
      if (alive.current) setChosen(value)
    })
    return () => {
      alive.current = false
      stopVoice()
    }
  }, [])

  // La réponse enregistrée est lue quand elle est prête (sauf question écrite), et relue seulement si
  // elle change (autre centre, nouvelle alerte), pas à chaque rafraîchissement.
  const speak = useEffectEvent(() => {
    if (current?.answer.key && speaksAloud(current.turn)) playVoice(voiceId(current.turn), current.answer.sources)
  })
  const answerKey = current?.answer.key ? `${current.turn.id}:${current.answer.key}` : null
  useEffect(() => {
    speak()
  }, [answerKey])

  // Nouvel échange (ou réponse arrivée) : la conversation descend jusqu'au début de cet
  // échange, pour lire la question et le début de la réponse sans remonter.
  const scroll = useRef<ScrollViewInstance>(null)
  const reveal = useRef<number | null>(null)
  const onTurnLayout = (id: number, y: number) => {
    if (reveal.current !== id) return
    reveal.current = null
    scroll.current?.scrollTo({ y: Math.max(y - space.md, 0), animated: true })
  }

  const newId = () => nextId.current++
  const add = (turn: Turn) => {
    reveal.current = turn.id
    setTurns((list) => [...list, turn])
  }
  /** Remplace l'échange `id` : réponse arrivée, ou question en panne qui repart. */
  const replace = (id: number, turn: Turn) => {
    reveal.current = id
    setTurns((list) => list.map((item) => (item.id === id ? turn : item)))
  }
  /** Lit la réponse qui vient d'arriver, si le donneur a parlé ou touché une question (les réponses enregistrées sont lues par l'effet ci-dessus). */
  const say = (turn: Turn) => {
    if (!speaksAloud(turn)) return
    if (turn.status === 'done' && turn.reply) playVoice(voiceId(turn), replyVoice(turn.reply))
    // En français, pas d'enregistrement wolof pour « pas compris » ni pour la panne.
    else if (turn.language === 'fr') return
    else if (turn.status === 'missed') playVoice(voiceId(turn), notUnderstoodVoice())
    else if (turn.status === 'error') playVoice(voiceId(turn), unavailableVoice())
  }
  const context = (langue: Language): AskContext => ({ historique: exchanges(turns), position: location.coords, langue })
  /** L'assistant vient de retenir une préférence : l'écran « Ce que l'assistant retient » se met à jour. */
  const recall = (turn: Turn) => {
    if (turn.remembered.length > 0) void queryClient.invalidateQueries({ queryKey: QK.memory })
  }
  const release = (id: number) => {
    if (asking.current === id) asking.current = null
  }
  /** La réponse du serveur prend la place de l'échange en attente (sauf nouvelle conversation entre-temps). */
  const settle = (id: number, round: number, turn: Turn) => {
    release(id)
    if (!alive.current || round !== generation.current) return
    replace(id, turn)
    say(turn)
    recall(turn)
  }
  const failure = (error: unknown) => (error instanceof ApiError && error.status === 0 ? VOICE_MESSAGES.offline : VOICE_MESSAGES.unavailable)

  const ask = (question: Question) => {
    stopVoice()
    add(tappedTurn(newId(), question, language))
  }

  /** Question écrite (tapée par le donneur) ou suggestion touchée ; `retried` : l'échange en panne qu'elle remplace. */
  const askText = async (text: string, typed: boolean, retried?: Turn) => {
    if (asking.current !== null || micBusy) return
    stopVoice()
    const lang = retried?.language ?? language
    const id = retried?.id ?? newId()
    const pending = pendingTurn(id, text, typed, lang)
    const sent = context(lang)
    const round = generation.current
    asking.current = id
    if (retried) replace(id, pending)
    else add(pending)
    let turn: Turn
    try {
      turn = answeredTurn(id, await askByText(text, sent), available, pending.asked, lang)
    } catch (error) {
      turn = failedTurn(id, pending.asked, failure(error), lang)
    }
    settle(id, round, turn)
  }

  /** La barre du bas envoie une note vocale : la bulle du donneur s'affiche aussitôt, en attente. */
  const onVoiceSending = (recording: Recording) => {
    stopVoice()
    const id = newId()
    voicePending.current = { id, round: generation.current, language }
    asking.current = id
    add(pendingVoiceTurn(id, recording, language))
  }
  const onVoiceAnswer = (answer: VoiceAnswer, recording: Recording) => {
    const slot = voicePending.current
    voicePending.current = null
    const asked = voiceAsked(answer.transcript, recording)
    if (slot) return settle(slot.id, slot.round, answeredTurn(slot.id, answer, available, asked, slot.language))
    const turn = answeredTurn(newId(), answer, available, asked, language)
    add(turn)
    say(turn)
    recall(turn)
  }
  const onVoiceFailure = (message: string, recording?: Recording) => {
    const slot = recording ? voicePending.current : null
    voicePending.current = null
    if (slot) return settle(slot.id, slot.round, failedTurn(slot.id, voiceAsked(null, recording), message, slot.language))
    // Micro en panne avant l'envoi : rien à réécouter ni à renvoyer.
    const turn = failedTurn(newId(), null, message, language)
    add(turn)
    say(turn)
  }
  /** Réessayer après une panne : la même question repart, à la place de l'échange en panne. */
  const retry = async (failed: Turn) => {
    const audio = failed.asked?.audio
    if (!audio) return askText(failed.asked?.question ?? '', failed.asked?.caption === TYPED_CAPTION, failed)
    if (asking.current !== null || micBusy) return
    stopVoice()
    const { id, language: lang } = failed
    const round = generation.current
    asking.current = id
    replace(id, pendingVoiceTurn(id, audio, lang))
    let turn: Turn
    try {
      const answer = await askByVoice(audio.uri, context(lang))
      turn = answeredTurn(id, answer, available, voiceAsked(answer.transcript, audio), lang)
    } catch (error) {
      turn = failedTurn(id, voiceAsked(null, audio), failure(error), lang)
    }
    settle(id, round, turn)
  }
  const restart = () => {
    generation.current += 1
    // La réponse en route sera ignorée : la nouvelle conversation peut poser sa question.
    asking.current = null
    stopVoice()
    setTurns([])
  }
  const choose = (next: Language) => {
    if (next === language) return
    stopVoice()
    setChosen(next)
    void setAssistantLanguage(next)
  }
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/home'))
  const openMemory = () => router.navigate('/assistant-memoire')

  const enter = FadeInDown.duration(motion.base).easing(motion.easeOut)

  /** `center` : l'établissement nommé par l'IA (parmi les centres chargés), sinon le plus proche. */
  const card = (question: Question, center: number | null = null) =>
    question === 'where' ? (
      <WhereAnswer
        hasOrigin={origin !== null}
        status={location.status}
        onLocate={() => void location.request()}
        loading={centers.isLoading}
        failed={centers.isError}
        onRetry={() => void centers.refetch()}
        center={(center !== null && centers.data?.find((item) => item.id === center)) || nearest}
        onAll={() => router.navigate('/centers')}
      />
    ) : question === 'eligibility' ? (
      <EligibilityAnswer donor={donor} onWhere={() => ask('where')} />
    ) : question === 'prepare' ? (
      <PrepareAnswer />
    ) : (
      <AlertsAnswer
        hasOrigin={origin !== null}
        status={location.status}
        onLocate={() => void location.request()}
        loading={nearby.isLoading}
        request={urgent}
        onOpen={(id) => router.navigate({ pathname: '/alerts', params: { request: String(id) } })}
      />
    )

  // Chaque échange s'affiche dans la langue choisie au moment de sa question.
  const answerOf = (turn: Turn) => {
    const inFrench = turn.language === 'fr'
    if (turn.status === 'pending') return <Thinking french={inFrench} />
    if (turn.status === 'missed') {
      if (inFrench) return <Said text={turn.note ? FRENCH_LINES.notUnderstood : FRENCH_LINES.nothingHeard} />
      // Le micro écoute du wolof : une question dite en français est mal entendue.
      const hint = !french && (!turn.asked || turn.asked.voice)
      return (
        <>
          <Said
            id={voiceId(turn)}
            sources={notUnderstoodVoice()}
            text={ASSISTANT_LINES.notUnderstood.wolof}
            translation={turn.note ? ASSISTANT_LINES.notUnderstood.french : NOTHING_HEARD}
            explained
          />
          {hint ? <FrenchHint onPress={() => choose('fr')} /> : null}
        </>
      )
    }
    if (turn.status === 'error') {
      // Seule la dernière question repart : la conversation garde son ordre.
      const again =
        turn.id === last?.id && canRetry(turn) ? (
          <Button label="Réessayer" variant="secondary" style={styles.retry} disabled={waiting || micBusy} onPress={() => void retry(turn)} />
        ) : null
      return (
        <>
          {inFrench ? (
            <Said text={turn.note} />
          ) : (
            <Said id={voiceId(turn)} sources={unavailableVoice()} text={ASSISTANT_LINES.unavailable.wolof} translation={turn.note} explained />
          )}
          {again}
        </>
      )
    }
    if (turn.reply) {
      const { text, translation } = spoken(turn.reply)
      return (
        <>
          <Said id={voiceId(turn)} sources={replyVoice(turn.reply)} text={text} translation={inFrench ? undefined : translation} translationLabel={turn.reply.langue === 'fr' ? 'En wolof' : undefined} />
          {turn.card ? <Panel>{card(turn.card, turn.center)}</Panel> : null}
          {turn.remembered.length > 0 ? <Remembered notes={turn.remembered} onOpen={openMemory} /> : null}
        </>
      )
    }
    if (!turn.card) return null
    const { sources } = answerFor(turn.card, known)
    const line = recordedLine(turn.card, known)
    // Aucune alerte : la phrase dit tout, une carte la répéterait.
    const plain = turn.card === 'alerts' && line !== null && known.hasOrigin
    return (
      <>
        {line ? (
          <Said id={voiceId(turn)} sources={sources} text={line.wolof} translation={line.french} explained={plain} />
        ) : sources.length > 0 ? (
          <View style={styles.start}>
            <ListenButton id={voiceId(turn)} sources={sources} />
          </View>
        ) : null}
        {plain ? null : <Panel>{card(turn.card)}</Panel>}
      </>
    )
  }

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: paper }]} behavior="padding">
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={8} style={styles.round}>
          <Icon name="back" size={24} />
        </Pressable>
        <LanguageSwitch language={language} onChange={choose} />
        {turns.length > 0 ? (
          <Pressable
            onPress={restart}
            accessibilityRole="button"
            accessibilityLabel="Nouvelle conversation"
            hitSlop={8}
            style={({ pressed }) => [styles.round, pressed ? styles.pressed : null]}
          >
            <Icon name="edit" size={20} />
          </Pressable>
        ) : (
          <View style={styles.round} />
        )}
      </View>

      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {turns.length === 0 ? (
          <Welcome
            key={language}
            language={language}
            questions={orderedQuestions(questions, donor, urgent)}
            micOn={micOn}
            offline={status.isError}
            onAsk={ask}
            onMemory={openMemory}
          />
        ) : null}

        {turns.map((turn) => (
          <Animated.View key={turn.id} entering={enter} style={styles.thread} onLayout={(event) => onTurnLayout(turn.id, event.nativeEvent.layout.y)}>
            {turn.asked ? <UserBubble id={questionId(turn)} asked={turn.asked} language={turn.language} /> : null}
            <View style={styles.answer}>{answerOf(turn)}</View>
          </Animated.View>
        ))}

        {last && last.status !== 'pending' ? (
          <FollowUps
            key={last.id}
            suggestions={last.suggestions}
            // Les questions de l'IA reprennent souvent celles de l'accueil : jamais les deux à la fois.
            questions={last.suggestions.length > 0 ? [] : questions.filter((q) => q.id !== last.card)}
            language={conversation}
            // Le micro écoute ou envoie : la suggestion attendra (une question à la fois).
            busy={micBusy}
            onSuggest={(text) => void askText(text, false)}
            onAsk={ask}
          />
        ) : null}
      </ScrollView>

      <View style={[styles.dock, { paddingBottom: insets.bottom + space.md }]}>
        <VoiceAsk
          onStart={() => stopVoice()}
          onSending={onVoiceSending}
          onAnswer={onVoiceAnswer}
          onFailure={onVoiceFailure}
          onText={(text) => void askText(text, true)}
          context={() => context(language)}
          micOn={micOn}
          language={language}
          blocked={waiting}
          onBusyChange={setMicBusy}
        />
      </View>
    </KeyboardAvoidingView>
  )
}

const NOTHING_HEARD = 'Je n’ai rien entendu. Maintenez le micro et parlez, ou touchez une des questions.'

/** Question dite en mode wolof et pas comprise : proposer de passer en français. */
function FrenchHint({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Vous parlez français ? Passer l’assistant en français"
      hitSlop={8}
      style={({ pressed }) => [styles.start, pressed ? styles.pressed : null]}
    >
      <Text variant="label" tone="brand">
        Vous parlez français ? Touchez ici.
      </Text>
    </Pressable>
  )
}

/** Choix de la langue, au centre de l'en-tête. */
function LanguageSwitch({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  const { colors, scheme } = useTheme()
  return (
    <View
      style={[styles.switch, { backgroundColor: scheme === 'light' ? USER_LIGHT : colors.raised }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Langue de l’assistant"
    >
      {LANGUAGES.map((item) => {
        const selected = item.id === language
        return (
          <Pressable
            key={item.id}
            onPress={() => onChange(item.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            hitSlop={{ top: 8, bottom: 8 }}
            style={[styles.switchItem, selected ? { backgroundColor: scheme === 'light' ? colors.surface : colors.lineStrong } : null]}
          >
            <Text variant="label" tone={selected ? 'fg' : 'muted'}>
              {item.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Carte sous la réponse : elle arrive juste après les premiers mots. */
function Panel({ children }: { children: ReactNode }) {
  const { colors } = useTheme()
  return (
    <Animated.View
      entering={FadeInDown.duration(motion.slow).delay(AFTER_WORDS_MS).easing(motion.easeOut)}
      style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}
    >
      {children}
    </Animated.View>
  )
}

/** Ce que le donneur a demandé : une bulle claire à droite. */
function UserBubble({ id, asked, language }: { id: string; asked: Asked; language: Language }) {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  // Question parlée : ce qui a été entendu ; question touchée : dans la langue de l'échange.
  const tapped = !asked.voice && asked.caption !== TYPED_CAPTION && asked.caption !== SUGGESTED_CAPTION
  const text = asked.voice ? asked.question : tapped && language === 'wo' ? asked.caption : asked.text
  return (
    <View style={[styles.userBubble, { backgroundColor: scheme === 'light' ? USER_LIGHT : colors.raised }]} accessibilityLiveRegion="polite">
      {text ? (
        <Text variant="body" style={{ color: ink }}>
          {text}
        </Text>
      ) : asked.audio ? (
        // Pas encore transcrite, ou mal entendue : le donneur peut se réécouter.
        <View style={styles.userNote}>
          <VoiceNote id={id} sources={[{ uri: asked.audio.uri }]} durationMs={asked.audio.durationMs} label="Réécouter ma question" />
        </View>
      ) : null}
    </View>
  )
}

/**
 * Après une réponse, à toucher : les questions proposées par l'IA
 * (dans la langue de la conversation, traduction lue par le lecteur d'écran)
 * puis les autres questions de base.
 */
function FollowUps({
  suggestions,
  questions,
  language,
  busy,
  onSuggest,
  onAsk,
}: {
  suggestions: readonly Suggestion[]
  questions: readonly (typeof QUESTIONS)[number][]
  language: Language
  /** Une question part déjà : les suggestions (envoyées au serveur) attendent. */
  busy: boolean
  onSuggest: (text: string) => void
  onAsk: (q: Question) => void
}) {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  if (suggestions.length === 0 && questions.length === 0) return null
  const chip = ({ pressed }: { pressed: boolean }) => [styles.chip, { borderColor: colors.lineStrong }, pressed ? styles.pressed : null]
  return (
    <Animated.View entering={FadeIn.duration(motion.slow).delay(2 * AFTER_WORDS_MS)} style={styles.chips}>
        {suggestions.map((suggestion) => {
          const text = language === 'wo' ? suggestion.wo : suggestion.fr
          const other = language === 'wo' ? suggestion.fr : suggestion.wo
          return (
            <Pressable
              key={`${suggestion.fr}|${suggestion.wo}`}
              onPress={() => onSuggest(text)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={text}
              accessibilityHint={other}
              accessibilityState={{ disabled: busy }}
              style={(state) => [chip(state), busy ? styles.dimmed : null]}
            >
              <Text variant="label" style={[styles.shrink, { color: ink }]}>
                {text}
              </Text>
            </Pressable>
          )
        })}
        {questions.map((q) => (
          <Pressable key={q.id} onPress={() => onAsk(q.id)} accessibilityRole="button" accessibilityLabel={q.label} style={chip}>
            <Icon name={q.icon} size={16} color="brand" strokeWidth={2} />
            <Text variant="label" style={[styles.shrink, { color: ink }]}>
              {language === 'fr' ? q.label : q.wolof}
            </Text>
          </Pressable>
        ))}
    </Animated.View>
  )
}

/** Préférence que l'assistant vient de retenir ; mène à l'écran où on l'efface. */
function Remembered({ notes, onOpen }: { notes: readonly string[]; onOpen: () => void }) {
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Retenu : ${notes.join(' ')} Voir ce que l’assistant retient`}
      style={({ pressed }) => [styles.remembered, pressed ? styles.pressed : null]}
    >
      <Icon name="sparkle" size={16} color="brand" />
      <Text variant="caption" tone="muted" style={styles.flex}>
        {`Retenu : ${notes.join(' ')}`}
      </Text>
      <Icon name="chevron" size={14} color="subtle" />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  start: { alignSelf: 'flex-start' },
  pressed: { opacity: 0.6 },
  dimmed: { opacity: 0.45 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.sm },
  round: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  switch: { flexDirection: 'row', padding: 3, borderRadius: radius.pill },
  switchItem: { minHeight: 32, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  content: { flexGrow: 1, paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.xl, gap: space.xl },
  thread: { gap: space.xl },
  userBubble: { alignSelf: 'flex-end', maxWidth: '85%', paddingVertical: space.md, paddingHorizontal: space.lg, borderRadius: 22, borderBottomRightRadius: 6 },
  userNote: { width: 230 },
  answer: { gap: space.lg },
  panel: { gap: space.lg, padding: space.lg, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  retry: { height: 48, borderRadius: radius.pill },
  remembered: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    maxWidth: '100%',
    minHeight: 44,
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: 22,
    borderWidth: 1,
  },
  dock: { paddingTop: space.sm, paddingHorizontal: space.lg },
})
