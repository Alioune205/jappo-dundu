import React, { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, useWindowDimensions, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import Animated, { FadeInDown } from 'react-native-reanimated'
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
  type Question,
  recordedLine,
  unavailableVoice,
  welcomeVoice,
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
import { type BarFrame, Glow, type GlowMode } from '@/features/assistant/Glow'
import { type Idea, Ideas } from '@/features/assistant/Ideas'
import { Day, Night } from '@/features/assistant/night'
import { Opening } from '@/features/assistant/Opening'
import { ListenButton, Said } from '@/features/assistant/Said'
import { Thinking } from '@/features/assistant/Thinking'
import { type Phase, VOICE_MESSAGES, VoiceAsk } from '@/features/assistant/VoiceAsk'
import { VoiceNote } from '@/features/assistant/VoiceNote'
import {
  askByText,
  askByVoice,
  type AskContext,
  getAssistantLanguage,
  type Language,
  setAssistantLanguage,
  type VoiceAnswer,
} from '@/features/assistant/voiceQuestion'
import { type Moment, Welcome } from '@/features/assistant/Welcome'
import { playVoice, stopVoice, useVoicePlaying } from '@/features/voice/player'
import { ApiError } from '@/lib/api'
import { useDeviceLocation } from '@/lib/location'
import { QK, useDonor, useNearby, useNearbyCenters, useSharedOrigin, useVoiceAssistant } from '@/lib/queries'
import { editorial, motion, palettes, radius, space } from '@/theme'
import type { DonorProfile } from '@/types/api'

/** Note vocale de chaque réponse de la conversation. */
const voiceId = (turn: Pick<Turn, 'id'>) => `assistant-reponse-${turn.id}`
/** Note vocale de la question parlée du donneur. */
const questionId = (turn: Pick<Turn, 'id'>) => `assistant-question-${turn.id}`

/** La carte laisse la phrase commencer. */
const AFTER_WORDS_MS = 350
/** Lecture de la question d'accueil (mode d'emploi en wolof). */
const WELCOME_ID = 'assistant-accueil'
/** Dernière des questions à toucher : l'écran où le donneur voit et efface ses préférences. */
const MEMORY = 'memoire'
/** Marge de la barre, à gauche et à droite. */
const SIDE = 20
/** Hauteur de la barre avant sa première mesure. */
const BAR = 76

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'wo', label: 'Wolof' },
  { id: 'fr', label: 'Français' },
]

/**
 * Assistant « Jappo IA ». Il s'ouvre en silence sur une seule question : le
 * donneur parle (micro), écrit, ou touche une des questions au-dessus de la
 * barre. Un échange à la fois occupe l'écran, en grands mots ; les précédents
 * se retrouvent en remontant. Le retour ramène à la question d'accueil, puis à
 * l'écran d'où l'on vient.
 *
 * - Lumière : la vague de la barre suit la voix du donneur, respire pendant la
 *   recherche et bat pendant la réponse (Glow).
 * - Voix : la réponse n'est lue d'elle-même que si le donneur a parlé ou
 *   touché une question en wolof ; le haut-parleur, en haut, la relit.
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
  return donor ? (
    <Night>
      <Assistant donor={donor} />
    </Night>
  ) : null
}

function Assistant({ donor }: { donor: DonorProfile }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [turns, setTurns] = useState<Turn[]>([])
  const [chosen, setChosen] = useState<Language | null>(null)
  /** Où en est le micro. Tant qu'il prépare, écoute ou envoie, aucune autre question ne part. */
  const [phase, setPhase] = useState<Phase>('idle')
  const micBusy = phase === 'starting' || phase === 'recording' || phase === 'sending'
  const listening = phase === 'starting' || phase === 'recording'
  /** Change à chaque nouvelle conversation : la barre repart de zéro (écoute en cours abandonnée). */
  const [round, setRound] = useState(0)
  const [barHeight, setBarHeight] = useState(BAR)
  /** Place de la conversation : le dernier échange l'occupe toute. */
  const [page, setPage] = useState(0)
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

  // Nouvel échange (ou réponse arrivée) : la page se cale sur le début du dernier échange, et y reste
  // si sa hauteur change (la barre se replie, une carte arrive), tant que le donneur ne la fait pas défiler.
  const scroll = useRef<ScrollViewInstance>(null)
  const pinned = useRef(false)
  const lastTop = useRef(0)
  const align = () => {
    if (pinned.current) scroll.current?.scrollTo({ y: lastTop.current, animated: true })
  }
  const onTurnLayout = (id: number, y: number) => {
    if (id !== last?.id) return
    lastTop.current = y
    align()
  }
  const unpin = () => {
    pinned.current = false
  }

  const newId = () => nextId.current++
  const add = (turn: Turn) => {
    pinned.current = true
    setTurns((list) => [...list, turn])
  }
  /** Remplace l'échange `id` : réponse arrivée, ou question en panne qui repart. */
  const replace = (id: number, turn: Turn) => {
    pinned.current = true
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
    voicePending.current = null
    setRound((value) => value + 1)
    setPhase('idle')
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
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'))
  /** Le retour abandonne d'abord la conversation (ou l'écoute), puis quitte l'assistant. */
  const goBack = () => (turns.length > 0 || listening ? restart() : leave())
  const openMemory = () => router.navigate('/assistant-memoire')

  const enter = FadeInDown.duration(motion.base).easing(motion.easeOut)

  /** `center` : l'établissement nommé par l'IA (parmi les centres chargés), sinon le plus proche. */
  const card = (question: Question, center: number | null = null): ReactNode =>
    question === 'where' ? (
      <WhereAnswer
        hasOrigin={origin !== null}
        status={location.status}
        onLocate={() => void location.request()}
        loading={centers.isLoading}
        failed={centers.isError}
        onRetry={() => void centers.refetch()}
        center={(center !== null && centers.data?.find((item) => item.id === center)) || nearest}
      />
    ) : question === 'eligibility' && donor.is_eligible && nearest ? (
      // Le donneur peut donner : la carte dit déjà où aller.
      card('where', center)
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

  /** Ce que la voix peut lire d'un échange ; en français, aucun enregistrement wolof. */
  const voiceOf = (turn: Turn): readonly AudioSource[] => {
    if (turn.status === 'done') return turn.reply ? replyVoice(turn.reply) : turn.card ? answerFor(turn.card, known).sources : []
    if (turn.language === 'fr') return []
    return turn.status === 'missed' ? notUnderstoodVoice() : turn.status === 'error' ? unavailableVoice() : []
  }
  const lastVoice = last ? voiceOf(last) : []
  const speaking = useVoicePlaying(last ? voiceId(last) : WELCOME_ID)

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
          {inFrench ? <Said text={turn.note} /> : <Said id={voiceId(turn)} text={ASSISTANT_LINES.unavailable.wolof} translation={turn.note} explained />}
          {again}
        </>
      )
    }
    if (turn.reply) {
      const { text, translation } = spoken(turn.reply)
      return (
        <>
          <Said id={voiceId(turn)} text={text} translation={inFrench ? undefined : translation} translationLabel={turn.reply.langue === 'fr' ? 'En wolof' : undefined} />
          {turn.card ? <Panel>{card(turn.card, turn.center)}</Panel> : null}
          {turn.remembered.length > 0 ? <Remembered notes={turn.remembered} onOpen={openMemory} /> : null}
        </>
      )
    }
    if (!turn.card) return null
    const line = recordedLine(turn.card, known)
    // La phrase dit déjà tout (se préparer, aucune alerte) : une carte la répéterait.
    const plain = line !== null && (turn.card === 'prepare' || (turn.card === 'alerts' && known.hasOrigin))
    return (
      <>
        {line ? <Said id={voiceId(turn)} text={line.wolof} translation={line.french} explained={plain && turn.card === 'alerts'} /> : null}
        {plain ? null : <Panel>{card(turn.card)}</Panel>}
      </>
    )
  }

  // Questions à toucher : celles de l'accueil, puis celles que l'IA propose après sa réponse. Les
  // questions de l'IA reprennent souvent celles de l'accueil : jamais les deux à la fois.
  const basic = (list: typeof questions): Idea[] =>
    list.map((q) => ({ key: q.id, text: conversation === 'fr' ? q.label : q.wolof, label: q.label, question: q.id }))
  const ideas: Idea[] = !last
    ? [
        ...basic(orderedQuestions(questions, donor, urgent)),
        { key: MEMORY, text: 'Ce que l’assistant retient' },
      ]
    : last.suggestions.length > 0
      ? last.suggestions.map((item) => {
          const [text, hint] = conversation === 'wo' ? [item.wo, item.fr] : [item.fr, item.wo]
          return { key: `${item.fr}|${item.wo}`, text, hint }
        })
      : basic(questions.filter((q) => q.id !== last.card))
  const pick = (idea: Idea) => {
    if (idea.question) ask(idea.question)
    else if (idea.key === MEMORY) openMemory()
    else void askText(idea.text, false)
  }

  const mode: GlowMode = phase === 'recording' ? 'listen' : phase === 'starting' || waiting || phase === 'sending' ? 'think' : speaking ? 'speak' : 'rest'
  const moment: Moment = phase === 'recording' ? 'listening' : phase === 'starting' ? 'starting' : 'open'
  const bottom = Math.max(insets.bottom + space.sm, 28)
  const bar: BarFrame | null = phase === 'consent' ? null : { x: SIDE, bottom, width: width - 2 * SIDE, height: barHeight }

  return (
    <Opening width={width} height={height}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <View style={styles.flex}>
          <Glow mode={mode} bar={bar} width={width} />

          <View style={[styles.header, { paddingTop: insets.top + space.lg }]}>
            <Pressable
              onPress={goBack}
              accessibilityRole="button"
              accessibilityLabel="Retour"
              hitSlop={8}
              style={({ pressed }) => [styles.round, pressed ? styles.pressed : null]}
            >
              <Icon name="back" size={22} strokeWidth={2} />
            </Pressable>
            <LanguageSwitch language={language} onChange={choose} />
            {listening ? (
              <View style={styles.space} />
            ) : lastVoice.length > 0 && last ? (
              <ListenButton key={last.id} id={voiceId(last)} sources={lastVoice} label="Écouter la réponse" />
            ) : !last && !french ? (
              <ListenButton id={WELCOME_ID} sources={welcomeVoice(undefined, micOn)} label="Écouter en wolof" />
            ) : (
              <View style={styles.space} />
            )}
          </View>

          <View style={styles.flex} onLayout={(event) => setPage(event.nativeEvent.layout.height)}>
            {turns.length > 0 ? (
              <ScrollView
                ref={scroll}
                // Pendant l'écoute, seul le grand titre reste à l'écran ; la conversation revient ensuite.
                style={[styles.flex, listening ? styles.away : null]}
                onContentSizeChange={align}
                onScrollBeginDrag={unpin}
                onTouchMove={unpin}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {turns.map((turn) => (
                  <Animated.View
                    key={turn.id}
                    entering={enter}
                    style={[styles.thread, turn.id === last?.id ? { minHeight: page } : null]}
                    onLayout={(event) => onTurnLayout(turn.id, event.nativeEvent.layout.y)}
                  >
                    {turn.asked ? <UserBubble id={questionId(turn)} asked={turn.asked} language={turn.language} /> : null}
                    <View style={styles.answer}>{answerOf(turn)}</View>
                  </Animated.View>
                ))}
              </ScrollView>
            ) : null}
            {listening || turns.length === 0 ? (
              <View style={styles.title} pointerEvents="none">
                <Welcome key={`${language}-${moment}`} language={language} moment={moment} offline={!listening && status.isError} />
              </View>
            ) : null}
          </View>

          {/* La carte de l'accord a besoin de la place. */}
          {phase === 'consent' ? null : <Ideas key={last?.id ?? 'accueil'} ideas={ideas} hidden={mode !== 'rest'} onPick={pick} />}

          <View style={[styles.dock, { paddingBottom: bottom }]}>
            <VoiceAsk
              key={round}
              onStart={() => stopVoice()}
              onSending={onVoiceSending}
              onAnswer={onVoiceAnswer}
              onFailure={onVoiceFailure}
              onText={(text) => void askText(text, true)}
              context={() => context(language)}
              micOn={micOn}
              language={language}
              blocked={waiting}
              covered={mode === 'speak' || mode === 'think'}
              onPhaseChange={setPhase}
              onBarHeight={setBarHeight}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Opening>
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
      <Text variant="bodyStrong" style={styles.link}>
        Vous parlez français ? Touchez ici.
      </Text>
    </Pressable>
  )
}

/** Choix de la langue, au centre de l'en-tête. */
function LanguageSwitch({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return (
    <View style={styles.switch} accessibilityRole="radiogroup" accessibilityLabel="Langue de l’assistant">
      {LANGUAGES.map((item) => {
        const selected = item.id === language
        return (
          <Pressable
            key={item.id}
            onPress={() => onChange(item.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            hitSlop={{ top: 8, bottom: 8 }}
            style={[styles.switchItem, selected ? styles.switchOn : null]}
          >
            <Text variant="bodyStrong" style={[styles.switchText, selected ? { color: INK } : null]}>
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
  return (
    <Animated.View entering={FadeInDown.duration(motion.slow).delay(AFTER_WORDS_MS).easing(motion.easeOut)} style={styles.panel}>
      <Day>{children}</Day>
    </Animated.View>
  )
}

/** Ce que le donneur a demandé : une bulle voilée, à droite. */
function UserBubble({ id, asked, language }: { id: string; asked: Asked; language: Language }) {
  // Question parlée : ce qui a été entendu ; question touchée : dans la langue de l'échange.
  const tapped = !asked.voice && asked.caption !== TYPED_CAPTION && asked.caption !== SUGGESTED_CAPTION
  const text = asked.voice ? asked.question : tapped && language === 'wo' ? asked.caption : asked.text
  return (
    <View style={styles.userBubble} accessibilityLiveRegion="polite">
      {text ? (
        <Text variant="body" style={styles.userText}>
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

/** Préférence que l'assistant vient de retenir ; mène à l'écran où on l'efface. */
function Remembered({ notes, onOpen }: { notes: readonly string[]; onOpen: () => void }) {
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Retenu : ${notes.join(' ')} Voir ce que l’assistant retient`}
      style={({ pressed }) => [styles.remembered, pressed ? styles.pressed : null]}
    >
      <Icon name="sparkle" size={16} color="muted" />
      <Text variant="caption" tone="muted" style={styles.flex}>
        {`Retenu : ${notes.join(' ')}`}
      </Text>
      <Icon name="chevron" size={14} color="subtle" />
    </Pressable>
  )
}

const INK = editorial('light', palettes.light).ink
const VEIL = 'rgba(255, 255, 255, 0.12)'
const EDGE = 'rgba(255, 255, 255, 0.10)'

const styles = StyleSheet.create({
  flex: { flex: 1 },
  start: { alignSelf: 'flex-start' },
  link: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIDE, paddingBottom: space.md },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: EDGE, backgroundColor: VEIL },
  space: { width: 44 },
  switch: { flexDirection: 'row', height: 46, padding: 4, borderRadius: 23, borderWidth: 1, borderColor: EDGE, backgroundColor: VEIL },
  switchItem: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 18 },
  switchOn: { backgroundColor: '#FFFFFF' },
  switchText: { fontSize: 15, lineHeight: 20 },
  title: { ...StyleSheet.absoluteFill, justifyContent: 'center', paddingHorizontal: space.xl, paddingBottom: space.xxl },
  away: { opacity: 0, pointerEvents: 'none' },
  thread: { justifyContent: 'center', gap: space.xl + 2, paddingHorizontal: space.xl, paddingVertical: space.lg },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '88%',
    paddingVertical: space.md,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderBottomRightRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  userText: { fontSize: 17, lineHeight: 24 },
  userNote: { width: 230 },
  answer: { gap: space.xl },
  panel: { gap: space.lg, paddingVertical: 14, paddingLeft: SIDE, paddingRight: 14, borderRadius: 26, backgroundColor: '#FFFFFF' },
  retry: { height: 50, borderRadius: radius.pill },
  remembered: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dock: { paddingTop: space.md, paddingHorizontal: SIDE },
})
