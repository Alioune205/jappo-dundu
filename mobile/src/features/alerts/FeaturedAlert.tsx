import React from 'react'
import { ActivityIndicator, Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { formatGroup } from '@/components/ui/BloodGroup'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { alertVoice } from '@/features/voice/messages'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { formatDate, timeAgo } from '@/lib/dates'
import { formatDistance } from '@/lib/location'
import { useRespond } from '@/lib/queries'
import { fonts, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyRequest } from '@/types/api'
import { APPEAL, openDirections, shortFacilityName, spokenDeadline } from './format'

/** Photo de l'équipe (onboarding) : main gantée tenant une poche de sang. */
const PHOTO = require('../../../assets/onboarding/donate.webp')
const PHOTO_RATIO = 1672 / 941
/** Cadrage sur la poche (fractions de la photo) et grossissement. */
const PHOTO_FOCUS = { x: 0.78, y: 0.43 }
const PHOTO_ZOOM = 2
/** Voile du bas de la photo : marches fines, du transparent à 62 % de noir (dégradé sans module natif). */
const SHADE = Array.from({ length: 12 }, (_, i) => Number((0.62 * ((i + 1) / 12) ** 1.6).toFixed(3)))

interface FeaturedAlertProps {
  request: NearbyRequest
  donor: DonorProfile
  now: number
  /** Marge latérale de l'écran. */
  pad: number
  ink: string
  paper: string
  /** Ouvre le détail (itinéraire, appel, désistement). */
  onOpen: (id: number) => void
}

/**
 * Appel en tête de l'écran Alertes (maquette) : photo et établissement,
 * « Besoin de sang » avec le groupe et l'échéance, distance, puis la réponse
 * en un geste. « Je peux venir » engage le donneur et ouvre aussitôt le
 * détail (itinéraire, téléphone, consignes).
 */
export function FeaturedAlert({ request, donor, now, pad, ink, paper, onOpen }: FeaturedAlertProps) {
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const respond = useRespond()
  const status = request.my_response
  const accepted = status === 'accepted'
  const { facility } = request
  const name = shortFacilityName(facility)
  const distance = formatDistance(request.distance_km)
  const when = request.needed_by ? spokenDeadline(request.needed_by, new Date(now)) : 'recherché'
  const ago = timeAgo(request.created_at, now)
  const cardWidth = Math.min(width, 520) - pad * 2
  const cardHeight = Math.round(cardWidth * 0.72)

  const send = (next: 'accepted' | 'declined') =>
    respond.mutate(
      { id: request.id, status: next },
      {
        onSuccess: () => {
          if (next !== 'accepted') return
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined)
          onOpen(request.id)
        },
        onError: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined),
      }
    )

  return (
    <View style={{ paddingHorizontal: pad }}>
      <Pressable
        onPress={() => onOpen(request.id)}
        accessibilityRole="button"
        accessibilityLabel={`${facility.name}, ${facility.city}, ${ago}. Voir le détail de l’appel`}
        style={({ pressed }) => [styles.photoCard, { width: cardWidth, height: cardHeight, opacity: pressed ? 0.92 : 1 }]}
      >
        <Photo width={cardWidth} height={cardHeight} />
        {/* Voile sombre vers le bas, pour lire le nom sur la photo. */}
        <View pointerEvents="none" style={[styles.shade, { height: cardHeight * 0.66 }]}>
          {SHADE.map((opacity) => (
            <View key={opacity} style={[styles.shadeStep, { opacity }]} />
          ))}
        </View>
        <View pointerEvents="none" style={styles.photoText}>
          <Text style={styles.photoName} numberOfLines={2}>
            {name}
          </Text>
          <Text style={styles.photoMeta} numberOfLines={1}>
            {[facility.city, capitalize(ago)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Pressable>

      <View style={styles.eyebrowRow}>
        <View style={[styles.dot, { backgroundColor: accepted ? colors.ok : colors.brand }]} />
        <Text style={[styles.eyebrow, { color: accepted ? colors.ok : request.urgency === 'normal' ? colors.muted : colors.brand }]}>
          {accepted ? 'On vous attend' : APPEAL[request.urgency]}
        </Text>
        <View style={styles.flex} />
        <VoiceButton id={`request-${request.id}`} sources={alertVoice(request)} size={36} />
      </View>

      <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
        Besoin de sang
      </Text>
      <Text style={[styles.title, styles.titleItalic, { color: colors.brand }]} numberOfLines={2}>
        {`${formatGroup(request.blood_group)} ${when}.`}
      </Text>

      {distance ? (
        <View style={styles.distance}>
          <Icon name="pin" size={18} color="muted" />
          <Text variant="body" tone="muted">
            À {distance} de vous
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {status === 'cancelled' ? (
          <Text variant="caption" tone="muted" style={styles.center}>
            Vous avez annulé votre venue. Vous pouvez encore répondre.
          </Text>
        ) : null}
        {accepted ? (
          <>
            <Primary label="Itinéraire" ink={ink} paper={paper} onPress={() => openDirections(facility)} />
            <Secondary label="Voir le détail" onPress={() => onOpen(request.id)} />
          </>
        ) : donor.is_eligible ? (
          <>
            <Primary
              label="Je peux venir"
              ink={ink}
              paper={paper}
              loading={respond.isPending && respond.variables?.status === 'accepted'}
              disabled={respond.isPending}
              onPress={() => send('accepted')}
            />
            <Secondary label="Pas cette fois" disabled={respond.isPending} onPress={() => send('declined')} />
          </>
        ) : (
          <>
            <View style={[styles.notice, { backgroundColor: colors.raised }]}>
              <Text variant="label">Vous ne pouvez pas donner pour l’instant.</Text>
              <Text variant="caption" tone="muted">
                {donor.next_eligible_date
                  ? `Prochain don possible le ${formatDate(donor.next_eligible_date)}.`
                  : (donor.ineligibility_reasons[0] ?? '')}
              </Text>
            </View>
            <Secondary label="Pas cette fois" disabled={respond.isPending} onPress={() => send('declined')} />
          </>
        )}
        {respond.error ? (
          <Text variant="caption" tone="brand" accessibilityLiveRegion="polite" style={styles.center}>
            {respond.error.message}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function Photo({ width, height }: { width: number; height: number }) {
  const imageWidth = width * PHOTO_ZOOM
  const imageHeight = imageWidth * PHOTO_RATIO
  const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value))
  const left = clamp(width / 2 - PHOTO_FOCUS.x * imageWidth, width - imageWidth)
  const top = clamp(height / 2 - PHOTO_FOCUS.y * imageHeight, height - imageHeight)
  return (
    <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={PHOTO} style={{ position: 'absolute', left, top, width: imageWidth, height: imageHeight }} />
    </View>
  )
}

/** Bouton plein bleu nuit, arrondi, flèche ↗ (maquette « Je peux venir »). */
function Primary({
  label,
  ink,
  paper,
  onPress,
  loading = false,
  disabled = false,
}: {
  label: string
  ink: string
  paper: string
  onPress: () => void
  loading?: boolean
  disabled?: boolean
}) {
  // Flèche de la couleur du papier : blanche sur le bleu nuit, sombre sur le bouton clair du thème sombre.
  const { scheme } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      style={({ pressed }) => [styles.primary, { backgroundColor: ink, opacity: pressed ? 0.85 : disabled && !loading ? 0.6 : 1 }]}
    >
      {loading ? (
        <ActivityIndicator color={paper} />
      ) : (
        <>
          <Text style={[styles.primaryLabel, { color: paper }]}>{label}</Text>
          <Icon name="arrowUpRight" size={18} color={scheme === 'light' ? 'onBrand' : 'canvas'} strokeWidth={2.2} />
        </>
      )}
    </Pressable>
  )
}

function Secondary({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" hitSlop={8} style={styles.secondary}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  photoCard: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#5A0A10' },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  shadeStep: { flex: 1, backgroundColor: '#000000' },
  photoText: { position: 'absolute', left: space.lg + 2, right: space.lg + 2, bottom: space.lg + 2, gap: 2 },
  photoName: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 24, color: '#FFFFFF' },
  photoMeta: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: 'rgba(255, 255, 255, 0.9)' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xl, minHeight: 36 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 1.6, textTransform: 'uppercase' },
  title: { fontFamily: fonts.serif, fontSize: 38, lineHeight: 44, letterSpacing: -0.4 },
  titleItalic: { fontFamily: fonts.serifItalic },
  distance: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, marginTop: space.md },
  actions: { marginTop: space.xxl, gap: space.md },
  primary: {
    height: 56,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  primaryLabel: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20 },
  secondary: { alignSelf: 'center', paddingVertical: space.xs },
  notice: { borderRadius: radius.md, padding: space.lg, gap: space.xs },
  center: { textAlign: 'center' },
})
