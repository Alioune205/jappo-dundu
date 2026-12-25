import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { URGENCY, callFacility, openDirections, units } from '@/features/alerts/format'
import {
  answerFor,
  ASSISTANT_LINES,
  availableQuestions,
  featuredQuestion,
  FRENCH_LINES,
  mostUrgent,
  notUnderstoodVoice,
  QUESTIONS,
  type Question,
  unavailableVoice,
  welcomeVoice,
} from '@/features/assistant/answers'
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
  spoken,
  tappedTurn,
  type Turn,
  TYPED_CAPTION,
  voiceAsked,
} from '@/features/assistant/conversation'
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
import { LIVES_PER_DONATION } from '@/features/donor/content'
import { playVoice, stopVoice } from '@/features/voice/player'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { formatDistance, openSettings, useDeviceLocation, type LocationStatus } from '@/lib/location'
import { QK, useDonor, useNearby, useNearbyCenters, useSharedOrigin, useVoiceAssistant } from '@/lib/queries'
import { motion, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyFacility, NearbyRequest } from '@/types/api'

const WELCOME_ID = 'assistant-accueil'
/** Note vocale de chaque réponse de la conversation. */
const voiceId = (turn: Pick<Turn, 'id'>) => `assistant-reponse-${turn.id}`
/** Note vocale de la question parlée du donneur. */
const questionId = (turn: Pick<Turn, 'id'>) => `assistant-question-${turn.id}`

const PREPARE: { icon: IconName; text: string }[] = [
  { icon: 'check', text: 'Mangez bien avant de venir.' },
  { icon: 'check', text: 'Buvez beaucoup d’eau.' },
  { icon: 'user', text: 'Prenez votre carte d’identité.' },
  { icon: 'heart', text: 'Au centre, un médecin vous examine avant le don.' },
]

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'wo', label: 'Wolof' },
  { id: 'fr', label: 'Français' },
]

/**
 * Assistant « Jappo IA » : une conversation en notes vocales, comme dans une
 * messagerie. Le donneur pose sa question de vive voix (micro), l'écrit,
 * touche une image ou une question proposée.
 *
 * - Langue : wolof par défaut, ou français (choix gardé sur le téléphone). En
 *   français, la voix est transcrite en français et l'assistant répond en
 *   français, écrit et dit par la voix du serveur ; aucun enregistrement wolof
 *   n'est lu.
 * - Avec l'IA du serveur (Gemini), la réponse est rédigée d'après ses données
 *   (aptitude, centres et alertes proches), suivie de deux ou trois questions
 *   à poser ensuite. Les quatre questions de base posées en wolof gardent
 *   leurs enregistrements.
 * - Sans IA, la question est reconnue parmi les quatre questions de base ;
 *   les images restent toujours disponibles.
 *
 * Le micro n'apparaît que si le serveur peut transcrire (clé ElevenLabs) ;
 * écrire reste toujours possible. La conversation reste sur le téléphone et
 * s'efface en quittant l'écran ; seules les préférences dites par le donneur
 * (centre, jours libres…) sont gardées par le serveur, visibles et effaçables
 * dans « Ce que l'assistant retient ». À l'ouverture, une image est marquée
 * « Pour vous » selon sa situation. Mêmes données que les écrans Centres et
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
  const { colors } = useTheme()
  const [turns, setTurns] = useState<Turn[]>([])
  const [chosen, setChosen] = useState<Language | null>(null)
  const [imagesOpen, setImagesOpen] = useState(false)
  /** Langue de l'accueil : celle du moment tant que la conversation est vide, puis figée. */
  const [greetingLanguage, setGreetingLanguage] = useState<Language | null>(null)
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
  const featured = featuredQuestion(donor, urgent, available)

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
  const welcome = greetingLanguage ?? language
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

  // Message d'accueil en wolof dès que l'on sait si le micro est là (il change
  // l'accueil) et quelle langue le donneur a choisie ; tout s'arrête en quittant l'écran.
  const statusKnown = !status.isPending
  const languageKnown = chosen !== null
  const greet = useEffectEvent(() => {
    if (!french) playVoice(WELCOME_ID, welcomeVoice(undefined, micOn))
  })
  useEffect(() => {
    if (statusKnown && languageKnown) greet()
  }, [statusKnown, languageKnown])

  // La réponse enregistrée est lue quand elle est prête, et relue seulement si
  // elle change (autre centre, nouvelle alerte), pas à chaque rafraîchissement.
  const speak = useEffectEvent(() => {
    if (current?.answer.key) playVoice(voiceId(current.turn), current.answer.sources)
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
    setImagesOpen(false)
    // Premier échange : l'accueil reste dans la langue du moment.
    setGreetingLanguage((value) => value ?? language)
    setTurns((list) => [...list, turn])
  }
  /** Remplace l'échange `id` : réponse arrivée, ou question en panne qui repart. */
  const replace = (id: number, turn: Turn) => {
    reveal.current = id
    setTurns((list) => list.map((item) => (item.id === id ? turn : item)))
  }
  /** Lit la réponse qui vient d'arriver (les réponses enregistrées sont lues par l'effet ci-dessus). */
  const say = (turn: Turn) => {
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
    setImagesOpen(false)
    setGreetingLanguage(null)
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
          />
          {hint ? <FrenchHint onPress={() => choose('fr')} /> : null}
        </>
      )
    }
    if (turn.status === 'error') {
      // Seule la dernière question repart : la conversation garde son ordre.
      const again =
        turn.id === last?.id && canRetry(turn) ? (
          <Button label="Réessayer" variant="secondary" disabled={waiting || micBusy} onPress={() => void retry(turn)} />
        ) : null
      return (
        <>
          {inFrench ? (
            <Said text={turn.note} />
          ) : (
            <Said id={voiceId(turn)} sources={unavailableVoice()} text={ASSISTANT_LINES.unavailable.wolof} translation={turn.note} />
          )}
          {again}
        </>
      )
    }
    if (turn.reply) {
      const { text, translation } = spoken(turn.reply)
      return (
        <>
          <Said id={voiceId(turn)} sources={replyVoice(turn.reply)} text={text} translation={translation} />
          {turn.card ? card(turn.card, turn.center) : null}
          {turn.remembered.length > 0 ? <Remembered notes={turn.remembered} onOpen={openMemory} /> : null}
        </>
      )
    }
    if (!turn.card) return null
    const meta = QUESTIONS.find((q) => q.id === turn.card)!
    return (
      <>
        <Said id={voiceId(turn)} sources={answerFor(turn.card, known).sources} text={meta.wolof} translation={meta.label} />
        {card(turn.card)}
      </>
    )
  }

  const online = status.data != null

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.canvas }]} behavior="padding">
      <View style={[styles.header, { paddingTop: insets.top + space.sm, backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={styles.topBar}>
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={8} style={styles.back}>
            <Icon name="back" size={22} />
          </Pressable>
          <View style={[styles.avatar, { backgroundColor: colors.brand }]}>
            <Icon name="drop" size={22} color="onBrand" strokeWidth={2} />
          </View>
          <View style={styles.flex}>
            <Text variant="heading" accessibilityRole="header" numberOfLines={1}>
              Jappo IA
            </Text>
            <Text variant="caption" tone={online ? 'ok' : 'muted'} numberOfLines={1}>
              {online ? 'en ligne' : status.isError ? 'hors ligne' : ' '}
            </Text>
          </View>
          {turns.length > 0 ? (
            <Pressable
              onPress={restart}
              accessibilityRole="button"
              accessibilityLabel="Nouvelle conversation"
              hitSlop={6}
              style={({ pressed }) => [styles.round, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
            >
              <Icon name="edit" size={18} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={openMemory}
            accessibilityRole="button"
            accessibilityLabel="Ce que l’assistant retient"
            hitSlop={6}
            style={({ pressed }) => [styles.round, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
          >
            <Icon name="sparkle" size={18} />
          </Pressable>
        </View>
        <LanguageSwitch language={language} onChange={choose} />
      </View>

      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={enter}>
          <Bubble>
            {welcome === 'fr' ? (
              <Said text={FRENCH_LINES.greeting.text} translation={FRENCH_LINES.greeting.hint} />
            ) : (
              <Said
                id={WELCOME_ID}
                sources={welcomeVoice(undefined, micOn)}
                text={ASSISTANT_LINES.greeting.wolof}
                translation={ASSISTANT_LINES.greeting.french}
              />
            )}
          </Bubble>
        </Animated.View>

        {turns.map((turn) => (
          <Animated.View
            key={turn.id}
            entering={enter}
            style={styles.thread}
            onLayout={(event) => onTurnLayout(turn.id, event.nativeEvent.layout.y)}
          >
            {turn.asked ? <UserBubble id={questionId(turn)} asked={turn.asked} /> : null}
            <Bubble>{answerOf(turn)}</Bubble>
          </Animated.View>
        ))}

        {last && last.status !== 'pending' ? (
          <FollowUps
            suggestions={last.suggestions}
            // Les questions de l'IA reprennent souvent les images : celles-ci restent sous le bouton des images.
            questions={last.suggestions.length > 0 ? [] : questions.filter((q) => q.id !== last.card)}
            language={conversation}
            // Le micro écoute ou envoie : la suggestion attendra (une question à la fois).
            busy={micBusy}
            onSuggest={(text) => void askText(text, false)}
            onAsk={ask}
          />
        ) : null}

        {turns.length === 0 ? (
          <>
            {questions.length > 0 ? (
              <View style={styles.divider}>
                <View style={[styles.rule, { backgroundColor: colors.line }]} />
                <Text variant="caption" tone="muted">
                  ou touchez une image
                </Text>
                <View style={[styles.rule, { backgroundColor: colors.line }]} />
              </View>
            ) : null}
            <View style={styles.grid}>
              {questions.map((q, index) => (
                <Animated.View
                  key={q.id}
                  entering={FadeInDown.duration(motion.base).delay(index * motion.stagger).easing(motion.easeOut)}
                  style={styles.cell}
                >
                  <Pressable
                    onPress={() => ask(q.id)}
                    accessibilityRole="button"
                    accessibilityLabel={q.id === featured ? `${q.label} (pour vous)` : q.label}
                    style={({ pressed }) => [
                      styles.tile,
                      { backgroundColor: colors.surface, borderColor: q.id === featured ? colors.brand : colors.line, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <View style={styles.tileTop}>
                      <View style={[styles.tileIcon, { backgroundColor: colors.brandSoft }]}>
                        <Icon name={q.icon} size={24} color="brand" strokeWidth={2} />
                      </View>
                      {q.id === featured ? (
                        <View style={[styles.featured, { backgroundColor: colors.brand }]}>
                          <Text variant="eyebrow" style={{ color: colors.onBrand }}>
                            Pour vous
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text variant="bodyStrong">{french ? q.label : q.wolof}</Text>
                    <Text variant="caption" tone="muted">
                      {french ? q.wolof : q.label}
                    </Text>
                  </Pressable>
                </Animated.View>
              ))}
            </View>
            {questions.length === 0 ? (
              <Card>
                <Text variant="body" tone="muted">
                  Les messages vocaux de l’assistant ne sont pas encore enregistrés.
                </Text>
              </Card>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.dock, { backgroundColor: colors.surface, borderColor: colors.line, paddingBottom: insets.bottom + space.md }]}>
        {imagesOpen ? <ImagesPanel questions={questions} french={french} onAsk={ask} /> : null}
        <VoiceAsk
          onStart={() => stopVoice()}
          onSending={onVoiceSending}
          onAnswer={onVoiceAnswer}
          onFailure={onVoiceFailure}
          onText={(text) => void askText(text, true)}
          context={() => context(language)}
          micOn={micOn}
          language={language}
          onImages={questions.length > 0 ? () => setImagesOpen((open) => !open) : undefined}
          imagesOpen={imagesOpen}
          blocked={waiting}
          onBusyChange={setMicBusy}
        />
      </View>
    </KeyboardAvoidingView>
  )
}

const NOTHING_HEARD = 'Je n’ai rien entendu. Maintenez le micro et parlez, ou touchez une des images.'

/** Question dite en mode wolof et pas comprise : proposer de passer en français. */
function FrenchHint({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Vous parlez français ? Passer l’assistant en français"
      style={({ pressed }) => [styles.hint, { backgroundColor: colors.raised, opacity: pressed ? 0.8 : 1 }]}
    >
      <Icon name="chat" size={18} color="brand" />
      <View style={styles.flex}>
        <Text variant="label">Vous parlez français ?</Text>
        <Text variant="caption" tone="muted">
          Touchez ici : l’assistant vous écoutera et vous répondra en français.
        </Text>
      </View>
      <Icon name="chevron" size={16} color="subtle" />
    </Pressable>
  )
}

/** Choix de la langue de l'assistant, sous l'en-tête. */
function LanguageSwitch({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  const { colors } = useTheme()
  return (
    <View style={[styles.switch, { backgroundColor: colors.raised }]} accessibilityRole="radiogroup" accessibilityLabel="Langue de l’assistant">
      {LANGUAGES.map((item) => {
        const selected = item.id === language
        return (
          <Pressable
            key={item.id}
            onPress={() => onChange(item.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={[styles.switchItem, selected ? { backgroundColor: colors.surface, borderColor: colors.line } : null]}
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

/** Message de l'assistant : bulle blanche à gauche. */
function Bubble({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme()
  return <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>
}

/** Ce que le donneur a demandé (note vocale, message écrit, image touchée) : bulle sombre à droite. */
function UserBubble({ id, asked }: { id: string; asked: Asked }) {
  const { colors, scheme } = useTheme()
  const background = scheme === 'dark' ? colors.lineStrong : colors.fg
  const ink = scheme === 'dark' ? colors.fg : colors.surface
  const typed = asked.caption === TYPED_CAPTION
  // Note vocale : l'onde suffit, la légende « Message vocal » serait de trop.
  const caption = asked.audio && asked.caption === 'Message vocal' ? null : asked.caption
  return (
    <View style={[styles.userBubble, { backgroundColor: background }, asked.audio ? styles.userNote : null]} accessibilityLiveRegion="polite">
      {asked.audio ? (
        <VoiceNote
          id={id}
          sources={[{ uri: asked.audio.uri }]}
          tone="user"
          durationMs={asked.audio.durationMs}
          label="Réécouter ma question"
        />
      ) : null}
      {asked.text ? (
        <View style={[styles.userLine, styles.userText]}>
          {asked.audio ? (
            <View style={styles.userMic}>
              <Icon name="mic" size={16} color="subtle" strokeWidth={2} />
            </View>
          ) : null}
          <Text variant="body" style={[styles.shrink, { color: ink }]}>
            {asked.text}
          </Text>
        </View>
      ) : null}
      {caption ? (
        <View style={styles.userLine}>
          {asked.voice && !asked.audio ? <Icon name="mic" size={14} color="subtle" strokeWidth={2} /> : null}
          {typed ? <Icon name="edit" size={14} color="subtle" strokeWidth={2} /> : null}
          <Text variant="caption" style={{ color: ink, opacity: 0.7 }}>
            {caption}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

/**
 * Ce que dit l'assistant : sa note vocale (s'il a une voix), la phrase dans
 * la langue du donneur et sa traduction.
 */
function Said({ id, sources = [], text, translation }: { id?: string; sources?: readonly AudioSource[]; text: string; translation?: string }) {
  return (
    <View style={styles.said} accessibilityLiveRegion="polite">
      {id ? <VoiceNote id={id} sources={sources} label="Écouter la réponse" /> : null}
      <View>
        <Text variant="bodyStrong">{text}</Text>
        {translation ? (
          <Text variant="caption" tone="muted">
            {translation}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/** L'assistant cherche la réponse (question envoyée à l'IA). */
function Thinking({ french }: { french: boolean }) {
  const { colors } = useTheme()
  return (
    <View style={styles.thinking} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.brand} />
      <View style={styles.flex}>
        <Text variant="bodyStrong">{french ? 'Je cherche la réponse…' : 'Xaaral tuuti…'}</Text>
        {french ? null : (
          <Text variant="caption" tone="muted">
            Je cherche la réponse…
          </Text>
        )}
      </View>
    </View>
  )
}

/**
 * Après une réponse, en bulles à toucher : les questions proposées par l'IA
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
  const { colors } = useTheme()
  if (suggestions.length === 0 && questions.length === 0) return null
  const chip = ({ pressed }: { pressed: boolean }) => [styles.chip, { backgroundColor: colors.surface, borderColor: tint(colors.brand), opacity: pressed ? 0.8 : 1 }]
  return (
    <View style={styles.followUps}>
      <Text variant="caption" tone="muted">
        {language === 'fr' ? 'Vous pouvez demander' : 'Mën nga laaj · Vous pouvez demander'}
      </Text>
      <View style={styles.chips}>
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
              <Icon name="sparkle" size={16} color="brand" strokeWidth={2} />
              <Text variant="label" tone="brand" style={styles.shrink}>
                {text}
              </Text>
            </Pressable>
          )
        })}
        {questions.map((q) => (
          <Pressable key={q.id} onPress={() => onAsk(q.id)} accessibilityRole="button" accessibilityLabel={q.label} style={chip}>
            <Icon name={q.icon} size={16} color="brand" strokeWidth={2} />
            <Text variant="label" tone="brand" style={styles.shrink}>
              {language === 'fr' ? q.label : q.wolof}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

/** Les quatre questions en images, ouvertes par le bouton à gauche du champ. */
function ImagesPanel({ questions, french, onAsk }: { questions: readonly (typeof QUESTIONS)[number][]; french: boolean; onAsk: (q: Question) => void }) {
  const { colors } = useTheme()
  return (
    <View style={styles.panel}>
      {questions.map((q) => (
        <Pressable
          key={q.id}
          onPress={() => onAsk(q.id)}
          accessibilityRole="button"
          accessibilityLabel={q.label}
          style={({ pressed }) => [styles.panelItem, { backgroundColor: colors.raised, opacity: pressed ? 0.8 : 1 }]}
        >
          <View style={[styles.tileIcon, { backgroundColor: colors.brandSoft }]}>
            <Icon name={q.icon} size={24} color="brand" strokeWidth={2} />
          </View>
          <Text variant="caption" style={styles.panelLabel} numberOfLines={2}>
            {french ? q.label : q.wolof}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

/** Préférence que l'assistant vient de retenir ; mène à l'écran où on l'efface. */
function Remembered({ notes, onOpen }: { notes: readonly string[]; onOpen: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Retenu : ${notes.join(' ')} Voir ce que l’assistant retient`}
      style={({ pressed }) => [styles.remembered, { backgroundColor: colors.raised, opacity: pressed ? 0.8 : 1 }]}
    >
      <Icon name="sparkle" size={16} color="brand" />
      <Text variant="caption" tone="muted" style={styles.flex}>
        {`Retenu : ${notes.join(' ')}`}
      </Text>
      <Icon name="chevron" size={14} color="subtle" />
    </Pressable>
  )
}

/** Position inconnue : la partager (ou l'autoriser dans les réglages si elle a été refusée). */
function LocationPrompt({ status, onLocate, what }: { status: LocationStatus; onLocate: () => void; what: string }) {
  if (status === 'checking') return <Muted>Recherche de votre position…</Muted>
  if (status === 'denied' || status === 'unavailable')
    return (
      <>
        <Muted>{`La localisation est désactivée. Autorisez-la dans les réglages du téléphone pour voir ${what}.`}</Muted>
        <Button label="Ouvrir les réglages" variant="secondary" onPress={openSettings} />
      </>
    )
  return (
    <>
      <Muted>{`Partagez votre position pour voir ${what}.`}</Muted>
      <Button label="Utiliser ma position" onPress={onLocate} />
    </>
  )
}

function WhereAnswer(props: {
  hasOrigin: boolean
  status: LocationStatus
  onLocate: () => void
  loading: boolean
  failed: boolean
  onRetry: () => void
  center: NearbyFacility | null
  onAll: () => void
}) {
  const { colors } = useTheme()
  const { center } = props
  if (!props.hasOrigin) return <LocationPrompt status={props.status} onLocate={props.onLocate} what="le centre le plus proche" />
  if (props.loading) return <Muted>Recherche du centre le plus proche…</Muted>
  if (props.failed)
    return (
      <>
        <Muted>Impossible de charger les centres. Vérifiez votre connexion.</Muted>
        <Button label="Réessayer" variant="secondary" onPress={props.onRetry} />
      </>
    )
  if (!center) return <Muted>Aucun centre dans un rayon de 150 km.</Muted>
  return (
    <>
      <View style={[styles.place, { backgroundColor: colors.raised }]}>
        <Text variant="heading">{center.name}</Text>
        <Text variant="caption" tone="muted">
          {[center.facility_type_display, center.city, center.distance_km != null ? formatDistance(center.distance_km) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <Button label="Itinéraire" onPress={() => openDirections(center)} />
      {center.phone_number ? <Button label="Appeler" variant="secondary" onPress={() => callFacility(center.phone_number!)} /> : null}
      <Button label="Voir tous les centres" variant="ghost" onPress={props.onAll} />
    </>
  )
}

function EligibilityAnswer({ donor, onWhere }: { donor: DonorProfile; onWhere: () => void }) {
  const { colors } = useTheme()
  return (
    <>
      <View style={styles.status}>
        <View style={[styles.icon, { backgroundColor: donor.is_eligible ? 'rgba(6, 118, 71, 0.12)' : colors.raised }]}>
          <Icon name={donor.is_eligible ? 'check' : 'clock'} size={20} color={donor.is_eligible ? 'ok' : 'muted'} />
        </View>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{donor.is_eligible ? 'Vous pouvez donner' : 'Pas encore'}</Text>
          <Text variant="caption" tone="muted">
            {donor.is_eligible
              ? `Votre don peut aider jusqu’à ${LIVES_PER_DONATION} patients.`
              : donor.next_eligible_date
                ? `Prochain don possible le ${formatDate(donor.next_eligible_date)}.`
                : (donor.ineligibility_reasons[0] ?? 'Don impossible pour le moment.')}
          </Text>
        </View>
      </View>
      {donor.is_eligible ? <Button label="Où donner ?" onPress={onWhere} /> : null}
    </>
  )
}

function PrepareAnswer() {
  return (
    <View style={styles.list}>
      {PREPARE.map((item) => (
        <View key={item.text} style={styles.listRow}>
          <Icon name={item.icon} size={18} color="ok" strokeWidth={2.2} />
          <Text variant="body" style={styles.flex}>
            {item.text}
          </Text>
        </View>
      ))}
    </View>
  )
}

function AlertsAnswer(props: {
  hasOrigin: boolean
  status: LocationStatus
  onLocate: () => void
  loading: boolean
  request: NearbyRequest | null
  onOpen: (id: number) => void
}) {
  const { colors } = useTheme()
  const { request } = props
  if (!props.hasOrigin) return <LocationPrompt status={props.status} onLocate={props.onLocate} what="les alertes près de vous" />
  if (props.loading) return <Muted>Recherche des alertes…</Muted>
  if (!request) return <Muted>Aucune alerte près de vous pour le moment.</Muted>
  return (
    <>
      <View style={[styles.place, { backgroundColor: colors.raised }]}>
        <Text variant="eyebrow" tone={URGENCY[request.urgency].tone}>
          {URGENCY[request.urgency].label}
        </Text>
        <Text variant="heading">{request.facility.name}</Text>
        <Text variant="caption" tone="muted">
          {[`Groupe ${request.blood_group_display}`, units(request.units_remaining), request.distance_km != null ? formatDistance(request.distance_km) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <Button label="Voir l’alerte" onPress={() => props.onOpen(request.id)} />
    </>
  )
}

function Muted({ children }: { children: string }) {
  return (
    <Text variant="body" tone="muted">
      {children}
    </Text>
  )
}

/** Bordure des bulles de questions : la couleur de marque, adoucie. */
function tint(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, 0.35)`
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  back: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: space.xs },
  switch: { flexDirection: 'row', padding: 3, borderRadius: radius.pill },
  switchItem: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: 'transparent' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xl, gap: space.md },
  thread: { gap: space.md },
  bubble: { gap: space.md, padding: space.md, borderWidth: 1, borderRadius: 18, borderBottomLeftRadius: 4, alignSelf: 'stretch' },
  userBubble: { alignSelf: 'flex-end', maxWidth: '85%', gap: space.xs, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: 18, borderBottomRightRadius: 4 },
  userNote: { width: '80%' },
  userLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  userText: { alignItems: 'flex-start' },
  // Le micro suit la première ligne du texte (interlignage de 24).
  userMic: { height: 24, justifyContent: 'center' },
  said: { gap: space.sm },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  cell: { flexBasis: '45%', flexGrow: 1 },
  tile: { minHeight: 128, padding: space.lg, gap: space.xs, borderRadius: radius.lg, borderWidth: 1 },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm },
  tileIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  featured: { paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.pill },
  remembered: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
  dimmed: { opacity: 0.45 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: radius.md },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  place: { gap: 2, padding: space.md, borderRadius: radius.md },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  list: { gap: space.md },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  followUps: { gap: space.sm, marginTop: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    maxWidth: '100%',
    minHeight: 44,
    paddingVertical: space.sm,
    paddingHorizontal: space.md + 2,
    borderRadius: 22,
    borderWidth: 1.5,
  },
  dock: { gap: space.md, paddingTop: space.md, paddingHorizontal: space.md, borderTopWidth: 1 },
  panel: { flexDirection: 'row', gap: space.sm },
  panelItem: { flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.sm, paddingHorizontal: space.xs, borderRadius: radius.md },
  panelLabel: { textAlign: 'center' },
})
