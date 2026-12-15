import React, { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { URGENCY, callFacility, openDirections, units } from '@/features/alerts/format'
import { answerFor, availableQuestions, mostUrgent, QUESTIONS, type Question, welcomeVoice } from '@/features/assistant/answers'
import { LIVES_PER_DONATION } from '@/features/donor/content'
import { playVoice, stopVoice } from '@/features/voice/player'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { formatDate } from '@/lib/dates'
import { formatDistance, openSettings, useDeviceLocation, type LocationStatus } from '@/lib/location'
import { useDonor, useNearby, useNearbyCenters, useSharedOrigin } from '@/lib/queries'
import { motion, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyFacility, NearbyRequest } from '@/types/api'

const WELCOME_ID = 'assistant-accueil'
const ANSWER_ID = 'assistant-reponse'

const PREPARE: { icon: IconName; text: string }[] = [
  { icon: 'check', text: 'Mangez bien avant de venir.' },
  { icon: 'check', text: 'Buvez beaucoup d’eau.' },
  { icon: 'user', text: 'Prenez votre carte d’identité.' },
  { icon: 'heart', text: 'Au centre, un médecin vous examine avant le don.' },
]

/**
 * Assistant vocal (étape 1, sans micro) : le donneur touche une image, la
 * réponse est lue en wolof et l'action utile s'affiche (itinéraire, alerte).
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
  const questions = availableQuestions()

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

  // Message d'accueil à l'ouverture ; tout s'arrête en quittant l'écran.
  useEffect(() => {
    playVoice(WELCOME_ID, welcomeVoice())
    return () => stopVoice()
  }, [])

  // La réponse est lue quand elle est prête, et relue seulement si elle change
  // (autre centre, nouvelle alerte), pas à chaque rafraîchissement des données.
  const speak = useEffectEvent(() => {
    if (answer?.key) playVoice(ANSWER_ID, answer.sources)
  })
  const answerKey = answer?.key ?? null
  useEffect(() => {
    speak()
  }, [answerKey])

  const ask = (next: Question | null) => {
    if (next === null) stopVoice(ANSWER_ID)
    setQuestion(next)
  }
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/home'))
  const meta = QUESTIONS.find((q) => q.id === question)

  return (
    <ScrollView
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xxl }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topBar}>
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Retour"
          hitSlop={8}
          style={[styles.round, { backgroundColor: colors.surface, borderColor: colors.line }]}
        >
          <Icon name="back" size={20} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="title" accessibilityRole="header">
            Assistant vocal
          </Text>
          <Text variant="caption" tone="muted">
            Laaj ma ci wolof
          </Text>
        </View>
        <VoiceButton id={WELCOME_ID} sources={welcomeVoice()} />
      </View>

      {meta ? (
        <Animated.View key={meta.id} entering={FadeInDown.duration(motion.base).easing(motion.easeOut)} style={styles.answer}>
          <Card style={styles.answerCard}>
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
              <VoiceButton id={ANSWER_ID} sources={answer?.sources ?? []} />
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
          </Card>
          <Button label="Autre question · Beneen laaj" variant="secondary" onPress={() => ask(null)} />
        </Animated.View>
      ) : (
        <>
          <Text variant="body" tone="muted">
            Touchez une image pour poser votre question.
          </Text>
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
                    <Icon name={q.icon} size={26} color="brand" strokeWidth={2} />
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
  content: { paddingHorizontal: space.xl, gap: space.lg },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  cell: { flexBasis: '45%', flexGrow: 1 },
  tile: { minHeight: 140, padding: space.lg, gap: space.sm, borderRadius: radius.lg, borderWidth: 1 },
  tileIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  answer: { gap: space.md },
  answerCard: { gap: space.md },
  answerHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  place: { gap: 2, padding: space.md, borderRadius: radius.md },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  list: { gap: space.md },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
})
