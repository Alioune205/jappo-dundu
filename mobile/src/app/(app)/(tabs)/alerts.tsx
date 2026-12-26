import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useQueryClient } from '@tanstack/react-query'
import { StatusDot } from '@/components/ui/StatusDot'
import { Text } from '@/components/ui/Text'
import { EmptyState, Quiet, SkeletonDeck } from '@/features/alerts/AlertStates'
import { AvailabilitySwitch } from '@/features/alerts/AvailabilitySwitch'
import { CallDeck } from '@/features/alerts/CallDeck'
import { pendingCount, sortRequests } from '@/features/alerts/format'
import { RequestSheet } from '@/features/alerts/RequestSheet'
import { timeAgo } from '@/lib/dates'
import { distanceKm, openSettings, useDeviceLocation } from '@/lib/location'
import { QK, useDonor, useNearby, useUpdateDonor } from '@/lib/queries'
import { useAlertStream } from '@/lib/realtime'
import { useNow } from '@/lib/useNow'
import { editorial, fonts, motion, space, useTheme } from '@/theme'
import type { DonorProfile } from '@/types/api'

/** Écart au-delà duquel la position enregistrée dans le profil est mise à jour (alertes push). */
const PROFILE_MOVE_KM = 2
/** Marge latérale de la pile (l'en-tête garde celle de Ma carte, 24). */
const PAD = 20

/**
 * Alertes : demandes compatibles autour du donneur, en temps réel.
 *
 * Un appel par carte, en pile (CallDeck) : la demande la plus pressante
 * dessus, réponse en un geste ; l'interrupteur en haut à droite rend le
 * donneur (in)disponible.
 *
 * Données : position du téléphone (sinon celle du profil) → GET nearby ; le
 * flux /ws/alerts/ déclenche un rafraîchissement, un sondage d'une minute
 * prend le relais s'il est coupé ; le cache hors ligne affiche la dernière
 * liste connue dès l'ouverture.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function AlertsScreen() {
  const { data: donor } = useDonor()
  // Garanti par la mise en page des onglets (profil chargé avant l'affichage).
  return donor ? <Alerts donor={donor} /> : null
}

function Alerts({ donor }: { donor: DonorProfile }) {
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const navigation = useNavigation()
  const queryClient = useQueryClient()
  const now = useNow()
  const params = useLocalSearchParams<{ request?: string }>()
  const location = useDeviceLocation()
  const updateDonor = useUpdateDonor()

  const hasProfileLocation = donor.latitude != null && donor.longitude != null
  const canQuery = !!location.coords || hasProfileLocation

  // Une alerte du flux : la liste est relue (regroupé si plusieurs arrivent ensemble).
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onAlert = useCallback(() => {
    if (refreshTimer.current) return
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null
      queryClient.invalidateQueries({ queryKey: QK.nearby })
    }, 400)
  }, [queryClient])
  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
  }, [])

  const stream = useAlertStream(onAlert, canQuery)
  const live = stream === 'live'
  const nearby = useNearby(location.coords, { enabled: canQuery, live })
  const requests = useMemo(() => sortRequests(nearby.data ?? []), [nearby.data])

  // Règles CNTS : pas de badge ni de vibration si le donneur ne peut pas donner
  // (délai médical non écoulé, indisponible ou déjà engagé ailleurs).
  const engaged = nearby.data?.some((r) => r.my_response === 'accepted') ?? false
  const canAlert = donor.is_available && donor.is_eligible && !engaged

  // Badge de l'onglet : demandes sans réponse uniquement si le donneur est apte à donner.
  const pending = canAlert ? pendingCount(nearby.data) : 0
  useEffect(() => {
    navigation.setOptions({ tabBarBadge: pending || undefined })
  }, [navigation, pending])

  // Nouvelle demande apparue pendant que l'écran est ouvert : vibration uniquement si apte à donner.
  const knownIds = useRef<Set<number> | null>(null)
  useEffect(() => {
    if (!nearby.data) return
    const ids = new Set(nearby.data.map((request) => request.id))
    if (canAlert && knownIds.current && [...ids].some((id) => !knownIds.current!.has(id))) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    }
    knownIds.current = ids
  }, [nearby.data, canAlert])

  // Position du profil tenue à jour si le donneur l'a partagée et s'est déplacé.
  const syncedLocation = useRef(false)
  const { mutate: patchDonor } = updateDonor
  useEffect(() => {
    if (syncedLocation.current || !location.coords || !hasProfileLocation) return
    const saved = { latitude: donor.latitude!, longitude: donor.longitude! }
    if (distanceKm(saved, location.coords) < PROFILE_MOVE_KM) return
    syncedLocation.current = true
    patchDonor(location.coords)
  }, [location.coords, hasProfileLocation, donor.latitude, donor.longitude, patchDonor])

  // Demande ouverte : touchée dans la liste, ou arrivée par une notification (?request=).
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const paramId = params.request ? Number(params.request) : null
  const openId = selectedId ?? paramId
  const selected = openId === null ? undefined : (nearby.data?.find((request) => request.id === openId) ?? null)
  // Notification d'une demande pas encore dans la liste : relecture immédiate.
  const { refetch } = nearby
  useEffect(() => {
    if (paramId !== null && canQuery) refetch()
  }, [paramId, canQuery, refetch])

  const closeSheet = () => {
    setSelectedId(null)
    if (params.request) router.setParams({ request: undefined })
  }
  const openRequest = useCallback((id: number) => setSelectedId(id), [])

  const freshness = live
    ? 'En direct'
    : nearby.isError && nearby.data
      ? `Hors ligne · ${timeAgo(nearby.dataUpdatedAt, now)}`
      : nearby.dataUpdatedAt
        ? `Actualisé ${timeAgo(nearby.dataUpdatedAt, now)}`
        : 'Connexion…'

  // L'état de la connexion ne s'affiche que s'il n'est pas « en direct » (hors ligne, sondage).
  const status = !donor.is_available ? 'Indisponible : aucune alerte ne vous est envoyée.' : live || !canQuery ? null : freshness

  let content: React.ReactElement
  if (!canQuery) {
    content =
      location.status === 'checking' ? (
        <SkeletonDeck />
      ) : (
        <EmptyState
          icon="pin"
          title="Où êtes-vous ?"
          body="Votre position, arrondie à environ 100 m, sert à trouver les demandes proches. Elle n’est jamais montrée aux hôpitaux."
          action={
            location.status === 'denied'
              ? { label: 'Ouvrir les réglages', onPress: openSettings }
              : { label: 'Partager ma position', onPress: location.request, loading: location.locating }
          }
        />
      )
  } else if (nearby.isPending) {
    content = <SkeletonDeck />
  } else if (nearby.isError) {
    content = (
      <EmptyState
        icon="pulse"
        title="Connexion impossible"
        body={nearby.error.message}
        action={{ label: 'Réessayer', onPress: () => nearby.refetch(), loading: nearby.isFetching }}
      />
    )
  } else if (requests.length === 0) {
    content = <Quiet title="Aucun appel." body="Une alerte vous préviendra dès qu’un hôpital proche aura besoin de votre groupe." />
  } else {
    content = (
      <Animated.View entering={FadeIn.duration(motion.base)} style={styles.fill}>
        <CallDeck requests={requests} donor={donor} now={now} onOpen={openRequest} />
      </Animated.View>
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: paper }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
        refreshControl={
          <RefreshControl
            refreshing={nearby.isRefetching && !nearby.isPending}
            onRefresh={() => {
              location.refresh()
              nearby.refetch()
            }}
            tintColor={colors.muted}
            colors={[colors.brand]}
            progressBackgroundColor={colors.surface}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
            Alertes
          </Text>
          <AvailabilitySwitch value={donor.is_available} disabled={updateDonor.isPending} onChange={(value) => patchDonor({ is_available: value })} />
        </View>
        {status ? (
          <View style={styles.meta}>
            <StatusDot color={donor.is_available && nearby.isError ? 'warning' : 'subtle'} />
            <Text variant="caption" tone="muted" style={styles.metaText}>
              {status}
            </Text>
          </View>
        ) : null}
        <View style={styles.body}>{content}</View>
      </ScrollView>
      <RequestSheet visible={openId !== null} request={selected} loading={nearby.isFetching} donor={donor} onClose={closeSheet} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  // Marge du bas : les boutons passent au-dessus du bouton « Jappo IA » de la barre.
  content: { flexGrow: 1, paddingHorizontal: PAD, paddingBottom: 52 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingHorizontal: 4 },
  title: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 44, letterSpacing: -0.5, flexShrink: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 20, paddingHorizontal: 4 },
  metaText: { flexShrink: 1 },
  // Place des deux cartes qui dépassent de la pile.
  body: { flex: 1, marginTop: 34 },
})
