import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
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
  mostUrgent,
  notUnderstoodVoice,
  QUESTIONS,
  type Question,
  unavailableVoice,
  welcomeVoice,
} from '@/features/assistant/answers'
import {
  answeredTurn,
  conversationLanguage,
  exchanges,
  failedTurn,
  pendingTurn,
  replyVoice,
  spoken,
  tappedTurn,
  type Turn,
  voiceAsked,
} from '@/features/assistant/conversation'
import { VOICE_MESSAGES, VoiceAsk } from '@/features/assistant/VoiceAsk'
import { askByText, type AskContext, type Suggestion, type VoiceAnswer } from '@/features/assistant/voiceQuestion'
import { LIVES_PER_DONATION } from '@/features/donor/content'
import { playVoice, stopVoice, useVoicePlaying } from '@/features/voice/player'
import { SoundBars } from '@/features/voice/SoundBars'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { formatDistance, openSettings, useDeviceLocation, type LocationStatus } from '@/lib/location'
import { QK, useDonor, useNearby, useNearbyCenters, useSharedOrigin, useVoiceAssistant } from '@/lib/queries'
import { motion, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyFacility, NearbyRequest } from '@/types/api'

const WELCOME_ID = 'assistant-accueil'
/** Bouton 🔊 de chaque réponse de la conversation. */
const voiceId = (turn: Pick<Turn, 'id'>) => `assistant-reponse-${turn.id}`

const PREPARE: { icon: IconName; text: string }[] = [
  { icon: 'check', text: 'Mangez bien avant de venir.' },
  { icon: 'check', text: 'Buvez beaucoup d’eau.' },
  { icon: 'user', text: 'Prenez votre carte d’identité.' },
  { icon: 'heart', text: 'Au centre, un médecin vous examine avant le don.' },
]

/**
 * Assistant vocal : une conversation. Le donneur pose sa question de vive
 * voix (micro, wolof ou français), touche une image ou une suggestion.
 *
 * - Avec l'IA du serveur (Gemini), la réponse est rédigée d'après ses données
 *   (aptitude, centres et alertes proches), dite dans sa langue avec la voix
 *   « woof », suivie de deux ou trois questions à poser ensuite. Les quatre
 *   questions de base posées en wolof gardent leurs enregistrements.
 * - Sans IA, la question parlée est reconnue parmi les quatre questions de
 *   base ; les images restent toujours disponibles.
 *
 * Le micro n'apparaît que si le serveur peut transcrire (clé ElevenLabs). La
 * conversation reste sur le téléphone et s'efface en quittant l'écran ; seules
 * les préférences dites par le donneur (centre, jours libres…) sont gardées par
 * le serveur, visibles et effaçables dans « Ce que l'assistant retient ».
 * À l'ouverture, une image est marquée « Pour vous » selon sa situation.
 * Mêmes données que les écrans Centres et Alertes (mêmes requêtes, même cache).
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
  const nextId = useRef(1)
  // Change à chaque nouvelle conversation : une réponse arrivée après coup est ignorée.
  const generation = useRef(0)
  const alive = useRef(true)
  const questions = availableQuestions()
  const available = questions.map((q) => q.id)
  const status = useVoiceAssistant()
  const micOn = status.data?.enabled === true && questions.length > 0
  const queryClient = useQueryClient()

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
  const language = conversationLanguage(turns)
  // Réponse enregistrée en cours : celle du dernier échange.
  const current = last?.status === 'done' && last.recorded && last.card ? { turn: last, answer: answerFor(last.card, known) } : null

  // Message d'accueil dès que l'on sait si le micro est là (il change l'accueil) ;
  // tout s'arrête en quittant l'écran.
  const statusKnown = !status.isPending
  const greet = useEffectEvent(() => playVoice(WELCOME_ID, welcomeVoice(undefined, micOn)))
  useEffect(() => {
    if (statusKnown) greet()
  }, [statusKnown])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      stopVoice()
    }
  }, [])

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
    setTurns((list) => [...list, turn])
  }
  /** Lit la réponse qui vient d'arriver (les réponses enregistrées sont lues par l'effet ci-dessus). */
  const say = (turn: Turn) => {
    if (turn.status === 'done' && turn.reply) playVoice(voiceId(turn), replyVoice(turn.reply))
    else if (turn.status === 'missed') playVoice(voiceId(turn), notUnderstoodVoice())
    else if (turn.status === 'error') playVoice(voiceId(turn), unavailableVoice())
  }
  const context = (): AskContext => ({ historique: exchanges(turns), position: location.coords })
  /** L'assistant vient de retenir une préférence : l'écran « Ce que l'assistant retient » se met à jour. */
  const recall = (turn: Turn) => {
    if (turn.remembered.length > 0) void queryClient.invalidateQueries({ queryKey: QK.memory })
  }

  const ask = (question: Question) => {
    stopVoice()
    add(tappedTurn(newId(), question))
  }

  const suggest = async (text: string) => {
    stopVoice()
    const id = newId()
    const pending = pendingTurn(id, text)
    const sent = context()
    const round = generation.current
    add(pending)
    let turn: Turn
    try {
      turn = answeredTurn(id, await askByText(text, sent), available, pending.asked)
    } catch (error) {
      turn = failedTurn(id, pending.asked, error instanceof ApiError && error.status === 0 ? VOICE_MESSAGES.offline : VOICE_MESSAGES.unavailable)
    }
    if (!alive.current || round !== generation.current) return
    reveal.current = id
    setTurns((list) => list.map((item) => (item.id === id ? turn : item)))
    say(turn)
    recall(turn)
  }

  const onVoiceAnswer = (answer: VoiceAnswer) => {
    const turn = answeredTurn(newId(), answer, available, voiceAsked(answer.transcript))
    add(turn)
    say(turn)
    recall(turn)
  }
  const onVoiceFailure = (message: string) => {
    const turn = failedTurn(newId(), null, message)
    add(turn)
    say(turn)
  }
  const restart = () => {
    generation.current += 1
    stopVoice()
    setTurns([])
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

  const answerOf = (turn: Turn) => {
    if (turn.status === 'pending') return <Thinking />
    if (turn.status === 'missed')
      return (
        <Spoken
          id={voiceId(turn)}
          sources={notUnderstoodVoice()}
          text={ASSISTANT_LINES.notUnderstood.wolof}
          translation={turn.note ? ASSISTANT_LINES.notUnderstood.french : NOTHING_HEARD}
        />
      )
    if (turn.status === 'error')
      return <Spoken id={voiceId(turn)} sources={unavailableVoice()} text={ASSISTANT_LINES.unavailable.wolof} translation={turn.note} />
    if (turn.reply) {
      const { text, translation } = spoken(turn.reply)
      return (
        <>
          <Spoken id={voiceId(turn)} sources={replyVoice(turn.reply)} text={text} translation={translation} />
          {turn.card ? card(turn.card, turn.center) : null}
          {turn.remembered.length > 0 ? <Remembered notes={turn.remembered} onOpen={openMemory} /> : null}
        </>
      )
    }
    if (!turn.card) return null
    const meta = QUESTIONS.find((q) => q.id === turn.card)!
    return (
      <>
        <View style={styles.answerHead}>
          <View style={[styles.icon, { backgroundColor: colors.brandSoft }]}>
            <Icon name={meta.icon} size={22} color="brand" />
          </View>
          <View style={styles.flex}>
            <Text variant="bodyStrong">{meta.label}</Text>
            <Text variant="caption" tone="muted">
              {meta.wolof}
            </Text>
          </View>
          <Speaker id={voiceId(turn)} sources={answerFor(turn.card, known).sources} />
        </View>
        {card(turn.card)}
      </>
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <View style={[styles.topBar, { paddingTop: insets.top + space.md, borderColor: colors.line }]}>
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Retour"
          hitSlop={8}
          style={[styles.round, { backgroundColor: colors.surface, borderColor: colors.line }]}
        >
          <Icon name="back" size={20} />
        </Pressable>
        {/* Pendant la conversation, la goutte laisse la place à « Nouvelle » : le titre reste sur une ligne. */}
        {turns.length === 0 ? (
          <View style={[styles.avatar, { backgroundColor: colors.brand }]}>
            <Icon name="drop" size={20} color="onBrand" strokeWidth={2} />
          </View>
        ) : null}
        <View style={styles.flex}>
          <Text variant="heading" accessibilityRole="header" numberOfLines={1}>
            Assistant vocal
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            Laaj ma ci wolof
          </Text>
        </View>
        {turns.length > 0 ? (
          <Pressable
            onPress={restart}
            accessibilityRole="button"
            accessibilityLabel="Nouvelle conversation"
            hitSlop={8}
            style={({ pressed }) => [styles.restart, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
          >
            <Icon name="edit" size={16} />
            <Text variant="label">Nouvelle</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={openMemory}
          accessibilityRole="button"
          accessibilityLabel="Ce que l’assistant retient"
          hitSlop={8}
          style={({ pressed }) => [styles.round, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
        >
          <Icon name="sparkle" size={18} />
        </Pressable>
      </View>

      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: micOn ? space.xl : insets.bottom + space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={enter}>
          <Bubble>
            <Spoken
              id={WELCOME_ID}
              sources={welcomeVoice(undefined, micOn)}
              text={ASSISTANT_LINES.greeting.wolof}
              translation={ASSISTANT_LINES.greeting.french}
            />
          </Bubble>
        </Animated.View>

        {turns.map((turn) => (
          <Animated.View
            key={turn.id}
            entering={enter}
            style={styles.thread}
            onLayout={(event) => onTurnLayout(turn.id, event.nativeEvent.layout.y)}
          >
            {turn.asked ? <UserBubble text={turn.asked.text} caption={turn.asked.caption} voice={turn.asked.voice} /> : null}
            <Bubble>{answerOf(turn)}</Bubble>
          </Animated.View>
        ))}

        {last && last.status !== 'pending' ? (
          <>
            <Suggestions suggestions={last.suggestions} language={language} onSuggest={(text) => void suggest(text)} />
            <OtherQuestions questions={questions.filter((q) => q.id !== last.card)} onAsk={ask} />
          </>
        ) : null}

        {turns.length === 0 ? (
          <>
            {questions.length > 0 ? (
              <View style={styles.divider}>
                <View style={[styles.rule, { backgroundColor: colors.line }]} />
                <Text variant="caption" tone="muted">
                  {micOn ? 'ou touchez une image' : 'Touchez une image'}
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
                    <Text variant="bodyStrong">{q.label}</Text>
                    <Text variant="caption" tone="muted">
                      {q.wolof}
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

      {micOn ? (
        <View style={[styles.dock, { backgroundColor: colors.surface, borderColor: colors.line, paddingBottom: insets.bottom + space.lg }]}>
          <VoiceAsk onStart={() => stopVoice()} onAnswer={onVoiceAnswer} onFailure={onVoiceFailure} context={context} />
        </View>
      ) : null}
    </View>
  )
}

const NOTHING_HEARD = 'Je n’ai rien entendu. Maintenez le micro et parlez, ou touchez une des images.'

/** Message de l'assistant : bulle blanche à gauche. */
function Bubble({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme()
  return <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>
}

/** Ce que le donneur a demandé (image touchée ou phrase entendue) : bulle sombre à droite. */
function UserBubble({ text, caption, voice = false }: { text: string; caption: string; voice?: boolean }) {
  const { colors, scheme } = useTheme()
  const background = scheme === 'dark' ? colors.lineStrong : colors.fg
  const ink = scheme === 'dark' ? colors.fg : colors.surface
  return (
    <View style={[styles.userBubble, { backgroundColor: background }]} accessibilityLiveRegion="polite">
      <Text variant="body" style={{ color: ink }}>
        {text}
      </Text>
      <View style={styles.userCaption}>
        {voice ? <Icon name="mic" size={14} color="subtle" strokeWidth={2} /> : null}
        <Text variant="caption" style={{ color: ink, opacity: 0.7 }}>
          {caption}
        </Text>
      </View>
    </View>
  )
}

/** Phrase dite par l'assistant (dans la langue du donneur), sa traduction, et le bouton pour la réécouter. */
function Spoken({ id, sources, text, translation }: { id: string; sources: readonly AudioSource[]; text: string; translation: string }) {
  return (
    <View style={styles.spoken} accessibilityLiveRegion="polite">
      <View style={styles.flex}>
        <Text variant="bodyStrong">{text}</Text>
        {translation ? (
          <Text variant="caption" tone="muted">
            {translation}
          </Text>
        ) : null}
      </View>
      <Speaker id={id} sources={sources} />
    </View>
  )
}

/** L'assistant cherche la réponse (question envoyée à l'IA). */
function Thinking() {
  const { colors } = useTheme()
  return (
    <View style={styles.spoken} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.brand} />
      <View style={styles.flex}>
        <Text variant="bodyStrong">Xaaral tuuti…</Text>
        <Text variant="caption" tone="muted">
          Je cherche la réponse…
        </Text>
      </View>
    </View>
  )
}

/** Questions proposées par l'IA après sa réponse, dans la langue de la conversation (traduction dessous). */
function Suggestions({
  suggestions,
  language,
  onSuggest,
}: {
  suggestions: readonly Suggestion[]
  language: 'wo' | 'fr'
  onSuggest: (text: string) => void
}) {
  const { colors } = useTheme()
  if (suggestions.length === 0) return null
  return (
    <View style={styles.others}>
      <Text variant="caption" tone="muted">
        Vous pouvez demander · Mën nga laaj
      </Text>
      {suggestions.map((suggestion) => {
        const text = language === 'wo' ? suggestion.wo : suggestion.fr
        const other = language === 'wo' ? suggestion.fr : suggestion.wo
        return (
          <Pressable
            key={`${suggestion.fr}|${suggestion.wo}`}
            onPress={() => onSuggest(text)}
            accessibilityRole="button"
            accessibilityLabel={text}
            accessibilityHint={other}
            style={({ pressed }) => [styles.suggestion, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={[styles.chipIcon, { backgroundColor: colors.brandSoft }]}>
              <Icon name="sparkle" size={16} color="brand" strokeWidth={2} />
            </View>
            <View style={styles.flex}>
              <Text variant="label">{text}</Text>
              <Text variant="caption" tone="muted">
                {other}
              </Text>
            </View>
            <Icon name="chevron" size={16} color="subtle" />
          </Pressable>
        )
      })}
    </View>
  )
}

/** Bouton 🔊, avec des barres de son pendant que l'assistant parle. */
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

function Speaker({ id, sources }: { id: string; sources: readonly AudioSource[] }) {
  const { colors } = useTheme()
  const playing = useVoicePlaying(id)
  if (sources.length === 0) return null
  return (
    <View style={styles.speaker}>
      <SoundBars active={playing} color={colors.brand} height={16} bars={4} width={3} mirrored />
      <VoiceButton id={id} sources={sources} size={38} />
    </View>
  )
}

/** Après une réponse : les autres questions, en petites images. */
function OtherQuestions({ questions, onAsk }: { questions: readonly (typeof QUESTIONS)[number][]; onAsk: (q: Question) => void }) {
  const { colors } = useTheme()
  if (questions.length === 0) return null
  return (
    <View style={styles.others}>
      <Text variant="caption" tone="muted">
        Autre question · Beneen laaj
      </Text>
      <View style={styles.chips}>
        {questions.map((q) => (
          <Pressable
            key={q.id}
            onPress={() => onAsk(q.id)}
            accessibilityRole="button"
            accessibilityLabel={q.label}
            style={({ pressed }) => [styles.chip, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={[styles.chipIcon, { backgroundColor: colors.brandSoft }]}>
              <Icon name={q.icon} size={16} color="brand" strokeWidth={2} />
            </View>
            <Text variant="label">{q.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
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

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  restart: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: 8, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.lg },
  thread: { gap: space.md },
  bubble: { gap: space.md, padding: space.lg, borderWidth: 1, borderRadius: 20, borderBottomLeftRadius: 6, alignSelf: 'stretch' },
  userBubble: { alignSelf: 'flex-end', maxWidth: '85%', gap: 2, paddingVertical: space.md, paddingHorizontal: space.lg, borderRadius: 20, borderBottomRightRadius: 6 },
  userCaption: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  spoken: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  speaker: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  cell: { flexBasis: '45%', flexGrow: 1 },
  tile: { minHeight: 128, padding: space.lg, gap: space.xs, borderRadius: radius.lg, borderWidth: 1 },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm },
  tileIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  featured: { paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.pill },
  remembered: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
  answerHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  place: { gap: 2, padding: space.md, borderRadius: radius.md },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  list: { gap: space.md },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  others: { gap: space.sm, marginTop: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingLeft: 6, paddingRight: space.lg, borderRadius: radius.pill, borderWidth: 1 },
  chipIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingLeft: space.sm, paddingRight: space.md, borderRadius: radius.lg, borderWidth: 1 },
  dock: {
    paddingTop: space.lg,
    paddingHorizontal: space.xl,
    borderTopWidth: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    shadowColor: '#0D1117',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
})
