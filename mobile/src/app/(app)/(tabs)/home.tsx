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

/** La donneuse détourée et, au même endroit, le fond de sa photo sans elle (voir assets/home/CREDITS.md). */
const DONOR = require('../../../../assets/home/donor-cutout.webp')
const BACKDROP = require('../../../../assets/home/backdrop.webp')
const DONOR_RATIO = 1170 / 1564
/** Le fond est prolongé à gauche : la photo n'en occupe que cette part. */
const BACKDROP_SHARE = 0.7411

/** Marge latérale de la maquette. */
const PAD = 24
/** La carte du centre remonte sur la photo ; celle-ci s'arrête un peu avant le bas, derrière la carte. */
const CARD_OVERLAP = 54
const PHOTO_CUT = 26
const SCENE_MIN = 270
/** Hauteur prise par le reste de l'écran (en-tête, carte, chiffres, barre) : première estimation, corrigée à la mesure. */
const AROUND_SCENE = 312

const enter = (step: number) => FadeInDown.duration(motion.slow).delay(step * motion.stagger).easing(motion.easeOut)

/**
 * Accueil du donneur : « Où donner ? ». Une donneuse dont la tête dépasse du
 * demi-cercle bordeaux, le centre de transfusion le plus proche (itinéraire en
 * un geste), puis trois chiffres : appels autour de lui, prochaine collecte,
 * ses dons. Si le donneur ne peut pas donner (délai, groupe inconnu), une ligne
 * le dit sous la carte, avec la lecture en wolof.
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
  const window = useWindowDimensions()
  const [sceneHeight, setSceneHeight] = useState(() => Math.max(SCENE_MIN, window.height - insets.top - insets.bottom - AROUND_SCENE))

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
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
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
            style={({ pressed }) => [styles.avatar, { backgroundColor: colors.surface, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.initials, { color: ink }]}>{initials}</Text>
          </Pressable>
        </View>

        <View style={styles.scene} onLayout={(event) => setSceneHeight(event.nativeEvent.layout.height)}>
          <Scene width={window.width} height={sceneHeight} city={nearest?.city} ink={ink} />
        </View>

        <Animated.View entering={enter(2)}>
          <NearestCenter
            facility={nearest}
            loading={origin === null || centers.isLoading}
            ink={ink}
            width={window.width}
            onCenters={() => router.navigate('/centers')}
          />
        </Animated.View>

        {donor.blood_group === '' ? (
          <Animated.View entering={enter(3)}>
            <Notice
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
          <Animated.View entering={enter(3)}>
            <Notice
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

        <Animated.View entering={enter(4)} style={styles.figures}>
          <Figure
            value={canQuery && nearby.data ? `${calls}` : '–'}
            label={calls > 1 || !nearby.data ? 'Appels' : 'Appel'}
            hint={`Appels en cours. ${callsText}`}
            ink={ink}
            onPress={() => router.navigate('/alerts')}
            first
          />
          <Figure
            value={nextDrive ? nextDrive.shortDate.split(' ')[0] : '–'}
            unit={nextDrive?.shortDate.split(' ').slice(1).join(' ')}
            label="Collecte"
            hint={
              nextDrive
                ? `Prochaine collecte. ${nextDrive.shortDate} · ${nextDrive.location.split(',')[0]}`
                : drives.isLoading
                  ? 'Recherche des collectes…'
                  : 'Aucune collecte annoncée'
            }
            ink={ink}
            onPress={nextDrive ? () => setDrivesOpen(true) : undefined}
          />
          <Figure
            value={history.data ? `${donations.length}` : '–'}
            label={donations.length === 1 ? 'Mon don' : 'Mes dons'}
            hint={`Mes dons. ${donationsText}`}
            ink={ink}
            onPress={() => router.navigate('/history')}
          />
        </Animated.View>
      </ScrollView>

      <DrivesSheet visible={drivesOpen} drives={drives.data ?? []} onClose={() => setDrivesOpen(false)} />
    </View>
  )
}

/** Grand titre et portrait : le corps s'inscrit dans le demi-cercle, la tête en dépasse. Proportions de la maquette. */
function Scene({ width, height, city, ink }: { width: number; height: number; city: string | undefined; ink: string }) {
  const { colors } = useTheme()
  const w = Math.min(width, 620)
  const place = city ? `à ${city} ?` : 'près de vous ?'

  const fontSize = Math.min(54, height * 0.099)
  // Interligne serré à l'œil, sans couper les accents : la ligne garde sa hauteur, la suivante remonte.
  const lineHeight = Math.round(fontSize * 1.14)
  const tighten = lineHeight - Math.round(fontSize * 0.965)
  const title = { fontSize, lineHeight, letterSpacing: -0.8 }

  const donorHeight = Math.min(height * 0.865, w * 1.25)
  const donorWidth = donorHeight * DONOR_RATIO
  const donorTop = height * 0.955 - donorHeight
  const right = -donorHeight * 0.06
  // Le demi-cercle commence au milieu du front, à toutes les tailles : la tête en dépasse toujours.
  const discTop = donorTop + donorHeight * 0.2543
  const discWidth = w * 0.83
  const discHeight = height - PHOTO_CUT - discTop

  return (
    <>
      <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View
          style={[
            styles.disc,
            { top: discTop, width: discWidth, height: discHeight, borderTopLeftRadius: discHeight / 2, borderBottomLeftRadius: discHeight / 2 },
          ]}
        >
          <Image
            source={BACKDROP}
            resizeMode="stretch"
            style={[
              styles.layer,
              // Jamais plus étroit que le demi-cercle : aucun raccord sur les petits téléphones.
              { right, top: donorTop - discTop, width: Math.max(donorWidth / BACKDROP_SHARE, discWidth - right), height: donorHeight },
            ]}
          />
        </View>
        <Animated.View entering={enter(1)} style={styles.donor}>
          <Image source={DONOR} style={[styles.layer, { right, top: donorTop, width: donorWidth, height: donorHeight }]} />
        </Animated.View>
      </View>
      <Animated.View entering={enter(0)} style={[styles.titleBlock, { top: height * 0.03 - tighten / 2 }]}>
        <Text style={[styles.title, title, { color: ink }]} accessibilityRole="header">
          Où donner
        </Text>
        <Text
          style={[
            styles.titleItalic,
            title,
            { color: colors.brand, marginTop: -tighten },
            // Nom de ville long : même hauteur de ligne, lettres plus petites.
            place.length > 13 && { fontSize: (fontSize * 13) / place.length },
          ]}
          numberOfLines={1}
        >
          {place}
        </Text>
      </Animated.View>
    </>
  )
}

/** Carte du centre le plus proche : « Centre National de Transfusion Sanguine (CNTS) » s'y lit « CNTS de Dakar ». */
function NearestCenter({
  facility,
  loading,
  ink,
  width,
  onCenters,
}: {
  facility: NearbyFacility | undefined
  loading: boolean
  ink: string
  width: number
  onCenters: () => void
}) {
  const { colors, scheme } = useTheme()
  const distance = facility ? formatDistance(facility.distance_km) : null
  const name = facility ? shortFacilityName(facility) : loading ? '…' : 'Aucun centre proche'
  const detail = facility
    ? [facilityDistrict(facility), distance].filter(Boolean).join(' · ')
    : loading
      ? 'Recherche du centre le plus proche'
      : 'À moins de 150 km de vous'
  const long = name.length > 15

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, scheme === 'dark' && { borderWidth: 1, borderColor: colors.line }]}>
      <View style={styles.flex}>
        <Text style={[styles.cardSmall, { color: colors.muted }]}>{facility || loading ? 'Le plus proche' : 'Centres'}</Text>
        <Text
          style={[styles.cardName, { color: ink }, long ? styles.cardNameLong : { fontSize: Math.min(27, width * 0.068) }]}
          numberOfLines={long ? 2 : 1}
          accessibilityLabel={facility?.name}
        >
          {name}
        </Text>
        <Text style={[styles.cardSmall, { color: colors.muted }]} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      {facility || !loading ? (
        <Pressable
          onPress={facility ? () => openDirections(facility) : onCenters}
          accessibilityRole="button"
          accessibilityLabel={facility ? `Itinéraire vers ${facility.name}` : 'Voir tous les centres'}
          hitSlop={6}
          style={({ pressed }) => [styles.go, { backgroundColor: colors.brand, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.goLabel, { color: colors.onBrand }]}>{facility ? 'Y aller' : 'Voir'}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** Un chiffre et son nom ; la phrase complète est dite par le lecteur d'écran. */
function Figure({
  value,
  unit,
  label,
  hint,
  ink,
  onPress,
  first = false,
}: {
  value: string
  unit?: string
  label: string
  hint: string
  ink: string
  onPress?: () => void
  first?: boolean
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={hint}
      style={({ pressed }) => [styles.figure, first ? styles.figureFirst : { borderLeftWidth: 1, borderColor: colors.line }, pressed && styles.pressed]}
    >
      <View style={styles.figureTop}>
        <Text style={[styles.figureValue, { color: ink }]}>{value}</Text>
        {unit ? (
          <Text style={[styles.figureUnit, { color: ink }]} numberOfLines={1}>
            {unit}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.figureLabel, { color: colors.muted }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Ce qui empêche de donner ou d'être appelé : une ligne sous la carte, seulement quand c'est le cas. */
function Notice({
  icon,
  iconColor,
  title,
  subtitle,
  ink,
  onPress,
  trailing,
}: {
  icon: IconName
  iconColor: keyof Palette
  title: string
  subtitle: string
  ink: string
  onPress?: () => void
  trailing?: React.ReactNode
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}. ${subtitle}`}
      style={({ pressed }) => [styles.notice, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} color={iconColor} />
      <View style={styles.flex}>
        <Text style={[styles.noticeTitle, { color: ink }]}>{title}</Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {trailing ?? (onPress ? <Icon name="arrowUpRight" size={18} color="muted" /> : null)}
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
  // La photo prend toute la hauteur libre ; la marge du bas laisse passer le bouton « Jappo IA » de la barre.
  content: { flexGrow: 1, paddingBottom: 42 },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAD, zIndex: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  brandName: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.3 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.08), 0px 6px 16px rgba(15, 30, 61, 0.07)',
  },
  initials: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18 },
  scene: { flexGrow: 1, minHeight: SCENE_MIN },
  titleBlock: { position: 'absolute', left: PAD, right: PAD },
  title: { fontFamily: fonts.serif },
  titleItalic: { fontFamily: fonts.serifItalic },
  disc: { position: 'absolute', right: 0, overflow: 'hidden', backgroundColor: '#5A0009' },
  donor: { position: 'absolute', top: 0, left: 0, right: 0, bottom: PHOTO_CUT, overflow: 'hidden' },
  layer: { position: 'absolute' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: -CARD_OVERLAP,
    marginHorizontal: PAD,
    paddingVertical: 18,
    paddingLeft: 22,
    paddingRight: 18,
    borderRadius: 26,
    boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.05), 0px 14px 34px rgba(15, 30, 61, 0.09)',
  },
  cardSmall: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  cardName: { fontFamily: fonts.serif, lineHeight: 32, marginTop: 1, marginBottom: 2 },
  cardNameLong: { fontSize: 21, lineHeight: 25 },
  go: { height: 52, paddingHorizontal: 20, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  goLabel: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, marginHorizontal: PAD + 4 },
  noticeTitle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  figures: { flexDirection: 'row', marginTop: 20, marginHorizontal: PAD },
  figure: { flex: 1, paddingTop: 4, paddingBottom: 2, paddingLeft: 18 },
  figureFirst: { paddingLeft: 4 },
  figureTop: { flexDirection: 'row', alignItems: 'baseline', gap: 3, height: 34 },
  figureValue: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 34 },
  figureUnit: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 22, flexShrink: 1 },
  figureLabel: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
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
