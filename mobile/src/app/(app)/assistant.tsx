import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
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
  mostUrgent,
  notUnderstoodVoice,
  QUESTIONS,
  type Question,
  unavailableVoice,
  welcomeVoice,
} from '@/features/assistant/answers'
import { VoiceAsk } from '@/features/assistant/VoiceAsk'
import type { VoiceAnswer } from '@/features/assistant/voiceQuestion'
import { LIVES_PER_DONATION } from '@/features/donor/content'
import { playVoice, stopVoice, useVoicePlaying } from '@/features/voice/player'
import { SoundBars } from '@/features/voice/SoundBars'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { formatDate } from '@/lib/dates'
import { formatDistance, openSettings, useDeviceLocation, type LocationStatus } from '@/lib/location'
import { useDonor, useNearby, useNearbyCenters, useSharedOrigin, useVoiceAssistant } from '@/lib/queries'
import { motion, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyFacility, NearbyRequest } from '@/types/api'

const WELCOME_ID = 'assistant-accueil'
const ANSWER_ID = 'assistant-reponse'
const MIC_ID = 'assistant-micro'

/** Ce que le micro a donné : question entendue, non comprise, ou panne. */
type Notice = { kind: 'heard' | 'missed' | 'error'; text: string }

const PREPARE: { icon: IconName; text: string }[] = [
  { icon: 'check', text: 'Mangez bien avant de venir.' },
  { icon: 'check', text: 'Buvez beaucoup d’eau.' },
  { icon: 'user', text: 'Prenez votre carte d’identité.' },
  { icon: 'heart', text: 'Au centre, un médecin vous examine avant le don.' },
]

/**
 * Assistant vocal : le donneur pose sa question de vive voix (micro, wolof ou
 * français) ou touche une image ; la réponse est lue en wolof et l'action
 * utile s'affiche (itinéraire, alerte). Le micro n'apparaît que si le serveur
 * peut transcrire (clé ElevenLabs) ; les images restent toujours disponibles.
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
  const [question, setQuestion] = useState<Question | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [turn, setTurn] = useState(0)
  const questions = availableQuestions()
  const voice = useVoiceAssistant()
  const micOn = voice.data?.enabled === true && questions.length > 0

  // Origine des distances : position du téléphone, sinon celle du profil (comme Centres et Alertes).
  const location = useDeviceLocation()
  const device = useSharedOrigin(location.coords)
  const profile = donor.latitude != null && donor.longitude != null ? { latitude: donor.latitude, longitude: donor.longitude } : null
  const origin = device ?? profile
  const centers = useNearbyCenters(origin, null)
  const nearest = centers.data?.[0] ?? null
  const nearby = useNearby(location.coords, { enabled: origin !== null, live: false })
  const urgent = useMemo(() => mostUrgent(nearby.data ?? []), [nearby.data])

  const answer = question
    ? answerFor(question, {
        hasOrigin: origin !== null,
        locating: location.status === 'checking' || location.locating,
        centersLoading: centers.isLoading,
        nearest,
        alertsLoading: nearby.isLoading,
        urgent,
        donor,
      })
    : null

  // Message d'accueil dès que l'on sait si le micro est là (il change l'accueil) ;
  // tout s'arrête en quittant l'écran.
  const voiceKnown = !voice.isPending
  const greet = useEffectEvent(() => playVoice(WELCOME_ID, welcomeVoice(undefined, micOn)))
  useEffect(() => {
    if (voiceKnown) greet()
  }, [voiceKnown])
  useEffect(() => () => stopVoice(), [])

  // La réponse est lue quand elle est prête, et relue seulement si elle change
  // (autre centre, nouvelle alerte), pas à chaque rafraîchissement des données.
  const speak = useEffectEvent(() => {
    if (answer?.key) playVoice(ANSWER_ID, answer.sources)
  })
  const answerKey = answer?.key ?? null
  useEffect(() => {
    speak()
  }, [answerKey])

  const choose = (next: Question | null) => {
    if (next === null) stopVoice(ANSWER_ID)
    setQuestion(next)
  }
  // Chaque échange (image touchée, question entendue, panne) arrive comme un nouveau message.
  const nextTurn = () => setTurn((n) => n + 1)
  const ask = (next: Question) => {
    setNotice(null)
    nextTurn()
    choose(next)
  }

  const onVoiceAnswer = ({ question: heard, transcript }: VoiceAnswer) => {
    nextTurn()
    if (heard && questions.some((q) => q.id === heard)) {
      setNotice({ kind: 'heard', text: transcript })
      // Même question qu'à l'écran : sa réponse est relue (sa clé ne change pas).
      if (heard !== question) choose(heard)
      else if (answer?.key) playVoice(ANSWER_ID, answer.sources)
    } else {
      setNotice({ kind: 'missed', text: transcript })
      choose(null)
      playVoice(MIC_ID, notUnderstoodVoice())
    }
  }
  const onVoiceFailure = (message: string) => {
    nextTurn()
    setNotice({ kind: 'error', text: message })
    choose(null)
    playVoice(MIC_ID, unavailableVoice())
  }
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/home'))
  const meta = QUESTIONS.find((q) => q.id === question)

  // Nouvel échange : on revient en haut de la conversation.
  const scroll = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false })
  }, [turn])

  const enter = FadeInDown.duration(motion.base).easing(motion.easeOut)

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
        <View style={[styles.avatar, { backgroundColor: colors.brand }]}>
          <Icon name="drop" size={20} color="onBrand" strokeWidth={2} />
        </View>
        <View style={styles.flex}>
          <Text variant="heading" accessibilityRole="header">
            Assistant vocal
          </Text>
          <Text variant="caption" tone="muted">
            Laaj ma ci wolof
          </Text>
        </View>
      </View>

      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: micOn ? space.xl : insets.bottom + space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        {meta ? (
          <Animated.View key={turn} entering={enter} style={styles.thread}>
            {notice?.kind === 'heard' ? (
              <UserBubble text={notice.text ? `« ${notice.text} »` : meta.label} caption={`Compris : ${meta.label}`} voice />
            ) : (
              <UserBubble text={meta.label} caption={meta.wolof} />
            )}
            <Bubble>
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
                <Speaker id={ANSWER_ID} sources={answer?.sources ?? []} />
              </View>
              {meta.id === 'where' ? (
                <WhereAnswer
                  hasOrigin={origin !== null}
                  status={location.status}
                  onLocate={() => void location.request()}
                  loading={centers.isLoading}
                  failed={centers.isError}
                  onRetry={() => void centers.refetch()}
                  center={nearest}
                  onAll={() => router.navigate('/centers')}
                />
              ) : meta.id === 'eligibility' ? (
                <EligibilityAnswer donor={donor} onWhere={() => ask('where')} />
              ) : meta.id === 'prepare' ? (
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
              )}
            </Bubble>
            <OtherQuestions questions={questions.filter((q) => q.id !== meta.id)} onAsk={ask} />
          </Animated.View>
        ) : (
          <>
            {notice ? (
              <Animated.View key={turn} entering={enter} style={styles.thread}>
                {notice.kind === 'missed' && notice.text ? <UserBubble text={`« ${notice.text} »`} caption="Message vocal" voice /> : null}
                <Bubble>
                  {notice.kind === 'missed' ? (
                    <Spoken
                      id={MIC_ID}
                      sources={notUnderstoodVoice()}
                      wolof={ASSISTANT_LINES.notUnderstood.wolof}
                      french={notice.text ? ASSISTANT_LINES.notUnderstood.french : NOTHING_HEARD}
                    />
                  ) : (
                    <Spoken id={MIC_ID} sources={unavailableVoice()} wolof={ASSISTANT_LINES.unavailable.wolof} french={notice.text} />
                  )}
                </Bubble>
              </Animated.View>
            ) : (
              <Animated.View entering={enter}>
                <Bubble>
                  <Spoken
                    id={WELCOME_ID}
                    sources={welcomeVoice(undefined, micOn)}
                    wolof={ASSISTANT_LINES.greeting.wolof}
                    french={ASSISTANT_LINES.greeting.french}
                  />
                </Bubble>
              </Animated.View>
            )}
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
                    accessibilityLabel={q.label}
                    style={({ pressed }) => [
                      styles.tile,
                      { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <View style={[styles.tileIcon, { backgroundColor: colors.brandSoft }]}>
                      <Icon name={q.icon} size={24} color="brand" strokeWidth={2} />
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
        )}
      </ScrollView>

      {micOn ? (
        <View style={[styles.dock, { backgroundColor: colors.surface, borderColor: colors.line, paddingBottom: insets.bottom + space.lg }]}>
          <VoiceAsk onStart={() => setNotice(null)} onAnswer={onVoiceAnswer} onFailure={onVoiceFailure} />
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

/** Phrase dite par l'assistant : le wolof, la traduction, et le bouton pour la réécouter. */
function Spoken({ id, sources, wolof, french }: { id: string; sources: readonly AudioSource[]; wolof: string; french: string }) {
  return (
    <View style={styles.spoken} accessibilityLiveRegion="polite">
      <View style={styles.flex}>
        <Text variant="bodyStrong">{wolof}</Text>
        <Text variant="caption" tone="muted">
          {french}
        </Text>
      </View>
      <Speaker id={id} sources={sources} />
    </View>
  )
}

/** Bouton 🔊, avec des barres de son pendant que l'assistant parle. */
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
  tileIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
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
