import React, { useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { BrandMark } from '@/components/ui/BrandMark'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Sheet } from '@/components/ui/Sheet'
import { Text } from '@/components/ui/Text'
import { useAuth } from '@/context/AuthContext'
import { facilityDistrict, openDirections, shortFacilityName } from '@/features/alerts/format'
import { LIVES_PER_DONATION, type DonationDrive } from '@/features/donor/content'
import { firstDonationMonth } from '@/features/history/timeline'
import { eligibilityVoice } from '@/features/voice/messages'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { formatDate } from '@/lib/dates'
import { DAKAR, formatDistance, useDeviceLocation } from '@/lib/location'
import { useBloodDrives, useHistory, useNearby, useNearbyCenters, useDonor, useSharedOrigin } from '@/lib/queries'
import { editorial, fonts, motion, radius, space, useTheme, type Palette } from '@/theme'
import type { DonorProfile, NearbyFacility } from '@/types/api'

/** Photo de l'équipe (onboarding) : soignant en tenue, cadrée sur le visage. */
const PHOTO = require('../../../../assets/onboarding/donate.webp')
const PHOTO_RATIO = 1672 / 941
/** Visage dans la photo (fractions de sa largeur et de sa hauteur). */
const PHOTO_FACE = { x: 0.34, y: 0.3 }
const PHOTO_ZOOM = 1.6

/** Marge latérale de la maquette. */
const PAD = 28

const enter = (step: number) => FadeInDown.duration(motion.slow).delay(step * motion.stagger).easing(motion.easeOut)

/**
 * Accueil du donneur : « Où donner ? ». Le centre de transfusion le plus proche
 * (itinéraire en un geste), la prochaine collecte et les appels en cours autour
 * de lui. Si le donneur ne peut pas donner (délai, groupe inconnu), une ligne
 * le dit en premier, avec la lecture en wolof.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function HomeScreen() {
  const { data: donor } = useDonor()
  return donor ? <Home donor={donor} /> : null
}

function Home({ donor }: { donor: DonorProfile }) {
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const location = useDeviceLocation()
  const [drivesOpen, setDrivesOpen] = useState(false)

  // Même origine que l'écran Centres : position du téléphone, sinon celle du profil, sinon Dakar.
  const device = useSharedOrigin(location.coords)
  const profileCoords = donor.latitude != null && donor.longitude != null ? { latitude: donor.latitude, longitude: donor.longitude } : null
  const origin = device ?? profileCoords ?? (location.status === 'checking' ? null : DAKAR)
  const centers = useNearbyCenters(origin, 'blood_bank')
  const nearest = centers.data?.[0]

  const canQuery = !!location.coords || profileCoords !== null
  const nearby = useNearby(location.coords, { enabled: canQuery, live: false })
  const drives = useBloodDrives()
  const nextDrive = drives.data?.[0]
  const history = useHistory()

  const initials = user ? `${user.first_name.charAt(0)}${user.last_name.charAt(0)}`.toUpperCase() || user.username.charAt(0).toUpperCase() : '?'
  const refreshing = centers.isRefetching || nearby.isRefetching || drives.isRefetching || history.isRefetching
  const refresh = () => {
    centers.refetch()
    nearby.refetch()
    drives.refetch()
    history.refetch()
  }

  const calls = nearby.data?.length ?? 0
  const callsText = !canQuery
    ? 'Partagez votre position pour les voir'
    : nearby.data === undefined
      ? 'Recherche autour de vous…'
      : calls === 0
        ? 'Aucun appel autour de vous'
        : `${calls} dans votre zone`

  const donations = history.data?.donations ?? []
  const since = firstDonationMonth(donations)
  const donationsText = since
    ? `${donations.length} don${donations.length > 1 ? 's' : ''} depuis ${since}`
    : 'Vos dons et vos réponses aux appels'

  return (
    <View style={[styles.flex, { backgroundColor: paper }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.md }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
      >
        {/* En-tête : marque et profil (l'assistant est au centre de la barre d'onglets) */}
        <View style={styles.header}>
          <View style={styles.brand}>
            <BrandMark size={30} />
            <Text style={[styles.brandName, { color: ink }]}>Jappo Dundu</Text>
          </View>
          <Pressable
            onPress={() => router.navigate('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Mon profil"
            hitSlop={6}
            style={({ pressed }) => [styles.avatar, { backgroundColor: colors.brandSoft, borderColor: colors.surface, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.initials, { color: colors.brand }]}>{initials}</Text>
          </Pressable>
        </View>

        <Animated.View entering={enter(0)} style={styles.titleBlock}>
          <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
            Où donner
          </Text>
          <Text style={[styles.title, styles.titleItalic, { color: colors.brand }]} numberOfLines={1} adjustsFontSizeToFit>
            {nearest?.city ? `à ${nearest.city} ?` : 'près de vous ?'}
          </Text>
        </Animated.View>

        <Animated.View entering={enter(1)}>
          <NearestCenter
            facility={nearest}
            loading={origin === null || centers.isLoading}
            ink={ink}
            onCenters={() => router.navigate('/centers')}
          />
        </Animated.View>

        <View style={styles.rows}>
          {donor.blood_group === '' ? (
            <Animated.View entering={enter(2)}>
              <Row
                icon="drop"
                iconColor="warning"
                title="Groupe sanguin à renseigner"
                subtitle="Sans lui, aucune demande ne vous arrive"
                ink={ink}
                onPress={() => router.push({ pathname: '/donor-setup', params: { mode: 'edit' } })}
              />
            </Animated.View>
          ) : null}
          {!donor.is_eligible ? (
            <Animated.View entering={enter(2)}>
              <Row
                icon="clock"
                iconColor="muted"
                title="Votre corps récupère"
                subtitle={
                  donor.next_eligible_date
                    ? `Prochain don possible le ${formatDate(donor.next_eligible_date)}`
                    : donor.ineligibility_reasons[0] ?? 'Don impossible pour le moment'
                }
                ink={ink}
                trailing={<VoiceButton id="eligibility" sources={eligibilityVoice(donor)} size={36} />}
              />
            </Animated.View>
          ) : null}
          <Animated.View entering={enter(3)}>
            <Row
              icon="calendar"
              title="Prochaine collecte"
              subtitle={
                nextDrive
                  ? `${nextDrive.shortDate} · ${nextDrive.location.split(',')[0]}`
                  : drives.isLoading
                    ? 'Recherche des collectes…'
                    : 'Aucune collecte annoncée'
              }
              ink={ink}
              onPress={nextDrive ? () => setDrivesOpen(true) : undefined}
            />
          </Animated.View>
          <Animated.View entering={enter(4)}>
            <Row icon="bell" title="Appels en cours" subtitle={callsText} ink={ink} onPress={() => router.navigate('/alerts')} />
          </Animated.View>
          <Animated.View entering={enter(5)}>
            <Row icon="history" title="Mes dons" subtitle={donationsText} ink={ink} onPress={() => router.navigate('/history')} last />
          </Animated.View>
        </View>
      </ScrollView>

      <DrivesSheet visible={drivesOpen} drives={drives.data ?? []} onClose={() => setDrivesOpen(false)} />
    </View>
  )
}

/** Nom court du grand titre : « Centre National de Transfusion Sanguine (CNTS) » → « CNTS » / « de Dakar ». */
function NearestCenter({
  facility,
  loading,
  ink,
  onCenters,
}: {
  facility: NearbyFacility | undefined
  loading: boolean
  ink: string
  onCenters: () => void
}) {
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const height = Math.round(Math.min(width, 480) * 0.76)
  const photoWidth = Math.round(Math.min(width, 480) * 0.52)
  const distance = facility ? formatDistance(facility.distance_km) : null

  const name = facility ? shortFacilityName(facility, '\n') : loading ? '…' : 'Aucun centre proche'
  const detail = facility
    ? [facilityDistrict(facility), distance].filter(Boolean).join(' · ')
    : loading
      ? 'Recherche du centre le plus proche'
      : 'Aucun centre de transfusion à moins de 150 km'

  return (
    <View style={[styles.hero, { minHeight: height }]}>
      <Photo width={photoWidth} height={height} />
      <View style={[styles.heroText, { width: width - photoWidth - space.sm, paddingTop: height * 0.16 }]}>
        <Text style={[styles.eyebrow, { color: colors.brand }]}>{facility || loading ? 'Le plus proche' : 'Centres'}</Text>
        <Text style={[styles.centerName, { color: ink }]} numberOfLines={3} adjustsFontSizeToFit accessibilityLabel={facility?.name}>
          {name}
        </Text>
        <Text variant="body" tone="muted" numberOfLines={2} style={styles.detail}>
          {detail}
        </Text>
        {facility || !loading ? (
          <Pressable
            onPress={facility ? () => openDirections(facility) : onCenters}
            accessibilityRole="button"
            accessibilityLabel={facility ? `Itinéraire vers ${facility.name}` : 'Voir tous les centres'}
            hitSlop={6}
            style={({ pressed }) => [styles.go, { backgroundColor: colors.brand, opacity: pressed ? 0.85 : 1 }]}
          >
            <Icon name="arrowUpRight" size={24} color="onBrand" strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

/** Photo en demi-cercle collée au bord droit, cadrée sur le visage. */
function Photo({ width, height }: { width: number; height: number }) {
  const imageWidth = width * PHOTO_ZOOM
  const imageHeight = imageWidth * PHOTO_RATIO
  const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value))
  const left = clamp(width * 0.56 - PHOTO_FACE.x * imageWidth, width - imageWidth)
  const top = clamp(height * 0.36 - PHOTO_FACE.y * imageHeight, height - imageHeight)
  return (
    <View
      style={[styles.photo, { width, height, borderTopLeftRadius: height / 2, borderBottomLeftRadius: height / 2 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image source={PHOTO} style={{ position: 'absolute', left, top, width: imageWidth, height: imageHeight }} />
    </View>
  )
}

function Row({
  icon,
  iconColor = 'brand',
  title,
  subtitle,
  ink,
  onPress,
  trailing,
  last = false,
}: {
  icon: IconName
  iconColor?: keyof Palette
  title: string
  subtitle: string
  ink: string
  onPress?: () => void
  trailing?: React.ReactNode
  last?: boolean
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}. ${subtitle}`}
      style={({ pressed }) => [styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong }, pressed && styles.pressed]}
    >
      <Icon name={icon} size={26} color={iconColor} />
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, { color: ink }]}>{title}</Text>
        <Text variant="body" tone="muted" numberOfLines={2} style={styles.rowSubtitle}>
          {subtitle}
        </Text>
      </View>
      {trailing ?? (onPress ? <Icon name="arrowUpRight" size={20} color="muted" /> : null)}
    </Pressable>
  )
}

/** Collectes à venir : date, horaires, lieu et itinéraire. */
function DrivesSheet({ visible, drives, onClose }: { visible: boolean; drives: DonationDrive[]; onClose: () => void }) {
  const { colors } = useTheme()
  return (
    <Sheet visible={visible} onClose={onClose} label="Collectes à venir">
      <Text variant="title" style={styles.sheetTitle} accessibilityRole="header">
        Collectes à venir
      </Text>
      <ScrollView contentContainerStyle={styles.sheetList} showsVerticalScrollIndicator={false}>
        {drives.map((drive) => (
          <View key={drive.id} style={[styles.drive, { borderColor: colors.line }]}>
            <Text variant="label" tone="brand">
              {drive.date} · {drive.time}
            </Text>
            <Text variant="bodyStrong">{drive.title}</Text>
            <Text variant="caption" tone="muted">
              {[drive.location, drive.city].filter(Boolean).join(', ')}
            </Text>
            <Text variant="caption" tone="muted">
              {drive.organizer}
              {drive.target ? ` · ${drive.target}` : ''}
            </Text>
            <Pressable
              onPress={() => openDirections({ name: drive.location, city: drive.city, latitude: null, longitude: null })}
              accessibilityRole="button"
              accessibilityLabel={`Itinéraire vers ${drive.location}`}
              style={({ pressed }) => [styles.driveGo, { borderColor: colors.brand, opacity: pressed ? 0.8 : 1 }]}
            >
              <Icon name="route" size={16} color="brand" />
              <Text variant="label" tone="brand">
                Itinéraire
              </Text>
            </Pressable>
          </View>
        ))}
        <Text variant="caption" tone="subtle" style={styles.sheetNote}>
          Un don de sang peut aider jusqu’à {LIVES_PER_DONATION} patients.
        </Text>
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Assez de marge pour que la dernière ligne passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingBottom: space.xxxl },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAD },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  brandName: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 24, letterSpacing: -0.3 },
  avatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20 },
  titleBlock: { paddingHorizontal: PAD, marginTop: space.xxl },
  title: { fontFamily: fonts.serif, fontSize: 46, lineHeight: 52, letterSpacing: -0.5 },
  titleItalic: { fontFamily: fonts.serifItalic },
  hero: { marginTop: space.xl },
  heroText: { paddingLeft: PAD },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 1.6, textTransform: 'uppercase' },
  centerName: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 37, marginTop: space.md },
  detail: { marginTop: space.sm },
  go: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: space.xl },
  photo: { position: 'absolute', right: 0, top: 0, overflow: 'hidden' },
  rows: { marginTop: space.xl, paddingHorizontal: PAD },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.lg + 2 },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24 },
  rowSubtitle: { fontSize: 15, lineHeight: 22 },
  sheetTitle: { marginTop: space.md, marginBottom: space.md },
  sheetList: { gap: space.md, paddingBottom: space.md },
  drive: { borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: 2 },
  driveGo: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  sheetNote: { textAlign: 'center', marginTop: space.xs },
})
