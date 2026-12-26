import React, { useLayoutEffect, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useSharedValue } from 'react-native-reanimated'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { formatDate } from '@/lib/dates'
import { useRespond } from '@/lib/queries'
import { fonts, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyRequest } from '@/types/api'
import { CallCard } from './CallCard'
import { callQueue, openDirections } from './format'
import { Quiet } from './AlertStates'

/** Photos d'illustration (assets/alerts/CREDITS.md) : elles tournent d'un appel à l'autre. */
const PHOTOS = [
  require('../../../assets/alerts/soignant.webp'),
  require('../../../assets/alerts/maman.webp'),
  require('../../../assets/alerts/poche.webp'),
  require('../../../assets/alerts/infirmiere.webp'),
]
/** Cartes dessinées : celle du dessus, deux qui dépassent, une qui arrive. */
const SHOWN = 4
const NONE: ReadonlySet<number> = new Set()

interface CallDeckProps {
  /** Demandes triées (sortRequests) : engagement en cours d'abord. */
  requests: readonly NearbyRequest[]
  donor: DonorProfile
  now: number
  onOpen: (id: number) => void
}

/**
 * Les appels en pile, un par carte. « J'y vais » engage le donneur ; la croix
 * (ou glisser à gauche) passe au suivant. Une fois engagé, la carte reste et
 * les boutons deviennent « Itinéraire » et « Annuler » (en deux touchers).
 */
export function CallDeck({ requests, donor, now, onOpen }: CallDeckProps) {
  const { colors, scheme } = useTheme()
  const respond = useRespond()
  const progress = useSharedValue(0)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [passed, setPassed] = useState(NONE)
  // « Revoir les appels » : les demandes déclinées reviennent dans la pile.
  const [reviewing, setReviewing] = useState(false)
  const [leaving, setLeaving] = useState<number | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)

  // Chaque appel garde sa photo, même quand la liste change d'ordre.
  const [photos, setPhotos] = useState<Record<number, number>>({})
  const fresh = requests.filter((request) => photos[request.id] === undefined)
  if (fresh.length > 0) {
    const known = Object.keys(photos).length
    setPhotos({ ...photos, ...Object.fromEntries(fresh.map((request, i) => [request.id, (known + i) % PHOTOS.length])) })
  }

  const queue = callQueue(requests, passed, reviewing)
  const top = queue[0]
  const topId = top?.id
  useLayoutEffect(() => progress.set(0), [topId, progress])

  const accepted = top?.my_response === 'accepted'
  const busy = respond.isPending || leaving !== null

  const { mutate } = respond
  const accept = () => {
    if (!top) return
    mutate(
      { id: top.id, status: 'accepted' },
      {
        onSuccess: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
        onError: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined),
      }
    )
  }
  const pass = () => setLeaving(top?.id ?? null)
  const gone = (request: NearbyRequest) => {
    setLeaving(null)
    setPassed((previous) => new Set(previous).add(request.id))
    if (request.my_response === 'declined') return
    mutate(
      { id: request.id, status: 'declined' },
      {
        // Refus non enregistré : la carte revient, avec la raison.
        onError: () =>
          setPassed((previous) => {
            const next = new Set(previous)
            next.delete(request.id)
            return next
          }),
      }
    )
  }
  const cancel = () => {
    if (!top) return
    if (confirming !== top.id) return setConfirming(top.id)
    setConfirming(null)
    mutate({ id: top.id, status: 'cancelled' })
  }

  if (!top) {
    return (
      <Quiet
        title="Plus aucun appel."
        body="On vous prévient dès qu’un hôpital a besoin de vous."
        action={{
          label: 'Revoir les appels',
          onPress: () => {
            setPassed(NONE)
            setReviewing(true)
          },
        }}
      />
    )
  }

  const round = [styles.round, { backgroundColor: colors.surface }]
  return (
    <View style={styles.flex}>
      <View
        testID="call-deck"
        style={styles.deck}
        onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      >
        {size.height > 0
          ? queue
              .slice(0, SHOWN)
              .map((request, depth) => (
                <CallCard
                  key={request.id}
                  request={request}
                  photo={PHOTOS[photos[request.id] ?? 0]}
                  donorGroup={donor.blood_group}
                  now={now}
                  depth={depth}
                  width={size.width}
                  height={size.height}
                  progress={progress}
                  leaving={leaving === request.id}
                  canPass={!busy && !accepted}
                  canAccept={!busy && !accepted && donor.is_eligible}
                  onOpen={() => onOpen(request.id)}
                  onAccept={accept}
                  onPass={pass}
                  onGone={() => gone(request)}
                />
              ))
              // La carte du dessus est dessinée en dernier.
              .reverse()
          : null}
      </View>

      <View style={styles.actions}>
        {accepted ? (
          <>
            <Pressable
              onPress={cancel}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [round, styles.cancel, pressed ? styles.pressed : null]}
            >
              <Text style={[styles.cancelLabel, confirming === top.id ? { color: colors.brand } : null]}>
                {confirming === top.id ? 'Confirmer' : 'Annuler'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => openDirections(top.facility)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.main, { backgroundColor: scheme === 'light' ? '#0F1E3D' : colors.brand }, pressed ? styles.pressed : null]}
            >
              <Text style={styles.mainLabel}>Itinéraire</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              onPress={pass}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Pas cette fois"
              style={({ pressed }) => [round, pressed ? styles.pressed : null]}
            >
              <Icon name="close" size={22} color="fg" strokeWidth={2} />
            </Pressable>
            {donor.is_eligible ? (
              <Pressable
                onPress={accept}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="J’y vais"
                accessibilityState={{ busy: respond.isPending, disabled: busy }}
                style={({ pressed }) => [styles.main, { backgroundColor: colors.brand }, pressed ? styles.pressed : null]}
              >
                {respond.isPending && respond.variables?.status === 'accepted' ? (
                  <ActivityIndicator color={colors.onBrand} />
                ) : (
                  <Text style={styles.mainLabel}>J’y vais</Text>
                )}
              </Pressable>
            ) : (
              // Délai entre deux dons ou motif médical : la date remplace le bouton.
              <View style={[styles.main, { backgroundColor: colors.raised }]}>
                <Text style={[styles.waitLabel, { color: colors.fg }]} numberOfLines={2}>
                  {donor.next_eligible_date
                    ? `Don possible le ${formatDate(donor.next_eligible_date)}`
                    : (donor.ineligibility_reasons[0] ?? 'Vous ne pouvez pas donner pour l’instant')}
                </Text>
              </View>
            )}
          </>
        )}
      </View>
      {respond.error ? (
        <Text variant="caption" tone="brand" accessibilityLiveRegion="polite" style={styles.error}>
          {respond.error.message}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Le minimum garde la carte lisible en grands caractères : l'écran défile alors.
  deck: { flex: 1, minHeight: 260 },
  actions: { flexDirection: 'row', gap: space.md, marginTop: 20 },
  round: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.08), 0px 6px 16px rgba(15, 30, 61, 0.1)',
  },
  cancel: { width: 122 },
  cancelLabel: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  main: { flex: 1, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  mainLabel: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, color: '#FFFFFF' },
  waitLabel: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  error: { textAlign: 'center', marginTop: space.sm },
})
