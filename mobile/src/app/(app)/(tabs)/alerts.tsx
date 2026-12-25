import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Platform, RefreshControl, StyleSheet, Switch, View } from 'react-native'
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated'
import { useQueryClient } from '@tanstack/react-query'
import { StatusDot } from '@/components/ui/StatusDot'
import { Text } from '@/components/ui/Text'
import { EmptyState, Notice, SkeletonList } from '@/features/alerts/AlertStates'
import { FeaturedAlert } from '@/features/alerts/FeaturedAlert'
import { pendingCount, sortRequests, splitFeatured } from '@/features/alerts/format'
import { RequestCard } from '@/features/alerts/RequestCard'
import { RequestSheet } from '@/features/alerts/RequestSheet'
import { formatDate, timeAgo } from '@/lib/dates'
import { distanceKm, openSettings, useDeviceLocation } from '@/lib/location'
import { QK, useDonor, useNearby, useUpdateDonor } from '@/lib/queries'
import { useAlertStream } from '@/lib/realtime'
import { useNow } from '@/lib/useNow'
import { editorial, fonts, motion, space, useTheme } from '@/theme'
import type { DonorProfile } from '@/types/api'

/** Écart au-delà duquel la position enregistrée dans le profil est mise à jour (alertes push). */
const PROFILE_MOVE_KM = 2
/** Marge latérale, la même que l'accueil. */
const PAD = 28
/** Le navigateur colore le rond de l'interrupteur à part (propriété propre à react-native-web). */
const WEB_THUMB = Platform.OS === 'web' ? ({ activeThumbColor: '#FFFFFF' } as object) : {}

/**
 * Alertes : demandes compatibles autour du donneur, en temps réel.
 *
 * Mise en page de la maquette : la demande la plus pressante en tête (photo,
 * « Besoin de sang », groupe et échéance, réponse en un geste), les autres
 * dessous ; l'interrupteur en haut à droite rend le donneur (in)disponible.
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
  const { featured, others } = useMemo(() => splitFeatured(requests), [requests])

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

  // Titre éditorial et interrupteur de disponibilité ; l'état de la connexion
  // ne s'affiche que s'il n'est pas « en direct » (hors ligne, sondage).
  const header = (
    <View style={[styles.header, { paddingTop: insets.top + space.lg }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
          Alertes
        </Text>
        <Switch
          value={donor.is_available}
          onValueChange={(value) => patchDonor({ is_available: value })}
          disabled={updateDonor.isPending}
          trackColor={{ false: colors.lineStrong, true: colors.brand }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={colors.lineStrong}
          {...WEB_THUMB}
          accessibilityLabel={donor.is_available ? 'Disponible pour donner' : 'Indisponible pour donner'}
        />
      </View>
      {live ? null : (
        <View style={styles.meta}>
          <StatusDot color={nearby.isError ? 'warning' : 'subtle'} />
          <Text variant="caption" tone="muted">
            {freshness}
          </Text>
        </View>
      )}
    </View>
  )

  const notices = (
    <>
      {!donor.is_available && (
        <Notice
          title="Vous êtes indisponible"
          body="Les hôpitaux ne vous sollicitent pas et vous ne recevez pas d’alerte push."
          action={{ label: 'Me rendre disponible', onPress: () => patchDonor({ is_available: true }), disabled: updateDonor.isPending }}
        />
      )}
      {donor.is_available && !donor.is_eligible && (
        <Notice
          title={donor.next_eligible_date ? `Prochain don possible le ${formatDate(donor.next_eligible_date)}` : 'Don impossible pour l’instant'}
          body={
            donor.next_eligible_date
              ? 'Le délai entre deux dons protège votre santé. Les demandes restent visibles en attendant.'
              : (donor.ineligibility_reasons[0] ?? '')
          }
        />
      )}
    </>
  )

  let empty: React.ReactElement
  if (!canQuery) {
    empty =
      location.status === 'checking' ? (
        <SkeletonList />
      ) : (
        <EmptyState
          icon="pin"
          title="Où êtes-vous ?"
          body="Votre position permet de vous montrer les demandes des hôpitaux proches. Elle reste sur votre téléphone pour ce calcul."
          action={
            location.status === 'denied'
              ? { label: 'Ouvrir les réglages', onPress: openSettings }
              : { label: 'Partager ma position', onPress: location.request, loading: location.locating }
          }
        />
      )
  } else if (nearby.isPending) {
    empty = <SkeletonList />
  } else if (nearby.isError) {
    empty = (
      <EmptyState
        icon="pulse"
        title="Connexion impossible"
        body={nearby.error.message}
        action={{ label: 'Réessayer', onPress: () => nearby.refetch(), loading: nearby.isFetching }}
      />
    )
  } else {
    empty = (
      <EmptyState
        icon="drop"
        title="Aucune demande autour de vous"
        body="Rien à faire pour l’instant. Une alerte vous préviendra dès qu’un hôpital proche aura besoin de votre groupe."
      />
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: paper }]}>
      <FlatList
        data={others}
        keyExtractor={(request) => String(request.id)}
        ListHeaderComponent={
          <>
            {header}
            <View style={styles.notices}>{notices}</View>
            {featured ? (
              <Animated.View entering={FadeInDown.duration(motion.slow).easing(motion.easeOut)}>
                <FeaturedAlert
                  key={featured.id}
                  request={featured}
                  donor={donor}
                  now={now}
                  pad={PAD}
                  ink={ink}
                  paper={paper}
                  onOpen={openRequest}
                />
              </Animated.View>
            ) : null}
            {featured && others.length > 0 ? (
              <Text variant="eyebrow" tone="subtle" style={styles.othersTitle}>
                Autres appels
              </Text>
            ) : null}
          </>
        }
        renderItem={({ item, index }) => (
          <Animated.View
            entering={FadeInDown.duration(motion.slow).delay(Math.min(index, 5) * motion.stagger).easing(motion.easeOut)}
            layout={LinearTransition.duration(motion.base)}
            style={styles.item}
          >
            <RequestCard request={item} now={now} onPress={openRequest} />
          </Animated.View>
        )}
        ListEmptyComponent={requests.length === 0 ? <View style={styles.item}>{empty}</View> : undefined}
        contentContainerStyle={styles.content}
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
      />
      <RequestSheet visible={openId !== null} request={selected} loading={nearby.isFetching} donor={donor} onClose={closeSheet} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // Marge du bas : le dernier élément passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingBottom: space.xxxl },
  header: { paddingHorizontal: PAD, paddingBottom: space.xl, gap: space.xs },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontFamily: fonts.serif, fontSize: 40, lineHeight: 46, letterSpacing: -0.4, flexShrink: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 20 },
  notices: { paddingHorizontal: PAD, gap: space.md, marginBottom: space.md },
  othersTitle: { paddingHorizontal: PAD, marginTop: space.xxl, marginBottom: space.md },
  item: { paddingHorizontal: PAD, marginBottom: space.md },
})
