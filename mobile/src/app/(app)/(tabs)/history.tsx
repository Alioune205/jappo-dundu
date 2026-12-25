import React, { useMemo, useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, View, type ImageSourcePropType } from 'react-native'
import { useRouter } from 'expo-router'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { formatGroup } from '@/components/ui/BloodGroup'
import { EmptyState, SkeletonList } from '@/features/alerts/AlertStates'
import { callFacility, openDirections, shortFacilityName } from '@/features/alerts/format'
import { buildTimeline, firstDonationMonth, type TimelineFilter, type TimelineItem } from '@/features/history/timeline'
import { formatDate } from '@/lib/dates'
import { useDonor, useHistory } from '@/lib/queries'
import { editorial, fonts, motion, radius, space, useTheme, type Palette } from '@/theme'
import type { ResponseStatus } from '@/types/api'

const PAD = space.xl + space.xs

const STATUS: Record<ResponseStatus, { label: string; icon: IconName; color: keyof Palette }> = {
  donated: { label: 'Don effectué', icon: 'drop', color: 'brand' },
  accepted: { label: 'Venue annoncée', icon: 'check', color: 'ok' },
  declined: { label: 'Appel décliné', icon: 'close', color: 'subtle' },
  cancelled: { label: 'Venue annulée', icon: 'close', color: 'subtle' },
  no_show: { label: 'Absence signalée', icon: 'clock', color: 'warning' },
}

const FILTERS: { value: TimelineFilter; label: string }[] = [
  { value: 'all', label: 'Tout' },
  { value: 'donations', label: 'Dons' },
  { value: 'responses', label: 'Réponses aux appels' },
]

/**
 * Photos des vignettes de dons (images de l'application, pas celles du centre) :
 * proportions (hauteur / largeur), point à garder au centre et agrandissement.
 */
const PHOTOS: { source: ImageSourcePropType; ratio: number; focus: { x: number; y: number }; zoom: number }[] = [
  { source: require('../../../../assets/onboarding/thanks.webp'), ratio: 1672 / 941, focus: { x: 0.53, y: 0.5 }, zoom: 1.8 },
  { source: require('../../../../assets/onboarding/donate.webp'), ratio: 1672 / 941, focus: { x: 0.5, y: 0.42 }, zoom: 1.4 },
  { source: require('../../../../assets/hero_donation.jpg'), ratio: 768 / 1376, focus: { x: 0.2, y: 0.55 }, zoom: 1.5 },
  { source: require('../../../../assets/history_hero.jpg'), ratio: 768 / 1376, focus: { x: 0.45, y: 0.6 }, zoom: 1.4 },
]
const THUMB = { width: 76, height: 64 }

/**
 * Historique (maquette de l'équipe) : nombre de dons depuis le premier, puis
 * dons et réponses aux appels par année. Toucher une ligne montre le centre,
 * l'itinéraire et l'appel ; le bouton de réglage filtre la liste.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function HistoryScreen() {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  const background = scheme === 'light' ? colors.surface : colors.canvas
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { data: donor } = useDonor()
  const history = useHistory()
  const [filter, setFilter] = useState<TimelineFilter>('all')
  const [showFilters, setShowFilters] = useState(false)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const sections = useMemo(() => (history.data ? buildTimeline(history.data, filter) : []), [history.data, filter])
  const donations = history.data?.donations ?? []
  const since = firstDonationMonth(donations)
  const hasAnything = donations.length > 0 || (history.data?.responses.length ?? 0) > 0

  const subtitle = since
    ? `Depuis ${since}`
    : donor?.last_donation_date
      ? `Dernier don déclaré le ${formatDate(donor.last_donation_date)}, pas encore enregistré par un centre`
      : 'Vos dons enregistrés par un centre s’afficheront ici'

  return (
    <SectionList
      style={{ backgroundColor: background }}
      sections={sections}
      keyExtractor={(item) => item.key}
      stickySectionHeadersEnabled={false}
      extraData={openKey}
      ListHeaderComponent={
        <View style={[styles.header, { paddingTop: insets.top + space.lg }]}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
              Historique
            </Text>
            <View style={styles.tools}>
              <Tool
                icon="sliders"
                label={showFilters ? 'Masquer les filtres' : 'Filtrer l’historique'}
                active={showFilters || filter !== 'all'}
                onPress={() => setShowFilters((shown) => !shown)}
              />
              <Tool
                icon="close"
                label="Fermer l’historique"
                onPress={() => (router.canGoBack() ? router.back() : router.navigate('/home'))}
              />
            </View>
          </View>

          {history.data ? (
            <Animated.View
              entering={FadeInDown.duration(motion.slow).easing(motion.easeOut)}
              style={styles.summary}
              accessible
              accessibilityLabel={`${donations.length} don${donations.length > 1 ? 's' : ''}. ${subtitle}`}
            >
              <View style={styles.countRow}>
                <Text style={[styles.count, { color: ink }]}>{donations.length}</Text>
                <Text style={[styles.countUnit, { color: ink }]}>{donations.length > 1 ? 'dons' : 'don'}</Text>
                <Drops count={Math.min(3, donations.length)} color={colors.brand} />
              </View>
              <Text style={[styles.since, { color: colors.muted }]}>{subtitle}</Text>
            </Animated.View>
          ) : null}

          {showFilters ? (
            <Animated.View entering={FadeIn.duration(motion.fast)}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                {FILTERS.map((option) => {
                  const active = option.value === filter
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => setFilter(option.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.chip,
                        active ? { backgroundColor: ink, borderColor: ink } : { backgroundColor: background, borderColor: colors.line },
                      ]}
                    >
                      <Text style={[styles.chipLabel, { color: active ? background : ink }]}>{option.label}</Text>
                    </Pressable>
                  )
                })}
              </ScrollView>
            </Animated.View>
          ) : null}
        </View>
      }
      renderSectionHeader={({ section }) => (
        <View style={styles.year}>
          <Text style={[styles.yearLabel, { color: colors.muted }]} accessibilityRole="header">
            {section.title}
          </Text>
          <View style={[styles.hairline, { backgroundColor: colors.line }]} />
        </View>
      )}
      renderSectionFooter={() => <View style={styles.sectionGap} />}
      renderItem={({ item, index }) => (
        <Row
          item={item}
          first={index === 0}
          open={openKey === item.key}
          ink={ink}
          onToggle={() => setOpenKey((key) => (key === item.key ? null : item.key))}
        />
      )}
      ListEmptyComponent={
        <View style={styles.pad}>
          {history.isPending ? (
            <SkeletonList count={3} />
          ) : history.isError ? (
            <EmptyState
              icon="clock"
              title="Historique indisponible"
              body={history.error.message}
              action={{ label: 'Réessayer', onPress: () => history.refetch(), loading: history.isFetching }}
            />
          ) : hasAnything ? (
            <Text style={[styles.note, { color: colors.muted }]}>
              {filter === 'donations' ? 'Aucun don enregistré pour l’instant.' : 'Aucune réponse à un appel pour l’instant.'}
            </Text>
          ) : (
            <EmptyState
              icon="drop"
              title="Votre histoire commence ici"
              body="Vos dons enregistrés et vos réponses aux appels s’afficheront ici, année par année."
              action={{ label: 'Trouver un centre de don', onPress: () => router.navigate('/centers') }}
            />
          )}
        </View>
      }
      refreshControl={
        <RefreshControl
          refreshing={history.isRefetching && !history.isPending}
          onRefresh={() => void history.refetch()}
          tintColor={colors.muted}
          colors={[colors.brand]}
          progressBackgroundColor={colors.surface}
        />
      }
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    />
  )
}

/** Bouton d'outil de l'en-tête (réglages, fermeture), sans cadre comme sur la maquette. */
function Tool({ icon, label, active = false, onPress }: { icon: IconName; label: string; active?: boolean; onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active ? { expanded: true } : undefined}
      hitSlop={6}
      style={({ pressed }) => [styles.tool, { backgroundColor: pressed || active ? colors.raised : 'transparent' }]}
    >
      <Icon name={icon} size={24} color="fg" strokeWidth={2} />
    </Pressable>
  )
}

/** Gouttes de la maquette : une par don, trois au plus, de plus en plus claires. */
function Drops({ count, color }: { count: number; color: string }) {
  if (count === 0) return null
  return (
    <View style={styles.drops} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, i) => (
        <Svg key={i} width={26} height={32} viewBox="0 0 24 30">
          <Path d="M12 2s-9 9.8-9 16.2a9 9 0 0 0 18 0C21 11.8 12 2 12 2z" fill={color} fillOpacity={[1, 0.72, 0.42][i]} />
          <Path d="M7.6 18.6a4.6 4.6 0 0 0 3.4 4.3" stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={1.8} strokeLinecap="round" fill="none" />
        </Svg>
      ))}
    </View>
  )
}

function Row({ item, first, open, ink, onToggle }: { item: TimelineItem; first: boolean; open: boolean; ink: string; onToggle: () => void }) {
  const { colors } = useTheme()
  const donation = item.kind === 'donation'
  const name = shortFacilityName(item.facility)
  const date = formatDate(item.date)
  const detail = donation ? date : `${STATUS[item.status].label} · ${date}`
  return (
    <View style={styles.pad}>
      {first ? null : <View style={[styles.divider, { backgroundColor: colors.line }]} />}
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${donation ? 'Don' : 'Réponse à un appel'}, ${name}, ${detail}`}
        accessibilityHint={open ? 'Masque le détail' : 'Affiche le centre, l’itinéraire et l’appel'}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
      >
        {donation ? <PhotoThumb seed={Number(item.key.slice(1))} /> : <StatusThumb status={item.status} />}
        <View style={styles.flex}>
          <Text style={[styles.rowTitle, { color: ink }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.rowDate, { color: colors.muted }]} numberOfLines={2}>
            {detail}
          </Text>
        </View>
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <Icon name="chevron" size={20} color="muted" strokeWidth={2} />
        </View>
      </Pressable>
      {open ? <Details item={item} ink={ink} /> : null}
    </View>
  )
}

function Details({ item, ink }: { item: TimelineItem; ink: string }) {
  const { colors } = useTheme()
  const { facility } = item
  const what =
    item.kind === 'donation'
      ? item.fromRequest
        ? 'Don en réponse à un appel'
        : 'Don enregistré par le centre'
      : `${item.bloodGroup ? `Appel ${formatGroup(item.bloodGroup)}` : 'Appel'} · ${STATUS[item.status].label}`
  return (
    <Animated.View entering={FadeIn.duration(motion.base)} style={[styles.details, { backgroundColor: colors.raised }]}>
      <Text style={[styles.detailWhat, { color: ink }]}>{what}</Text>
      <Text style={[styles.detailPlace, { color: colors.muted }]}>
        {facility.name}, {facility.city}
      </Text>
      <View style={styles.detailActions}>
        <DetailAction icon="route" label="Itinéraire" ink={ink} onPress={() => openDirections(facility)} />
        {facility.phone_number ? (
          <DetailAction icon="phone" label="Appeler" ink={ink} onPress={() => callFacility(facility.phone_number!)} />
        ) : null}
      </View>
    </Animated.View>
  )
}

function DetailAction({ icon, label, ink, onPress }: { icon: IconName; label: string; ink: string; onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.action, { borderColor: colors.lineStrong, backgroundColor: pressed ? colors.line : 'transparent' }]}
    >
      <Icon name={icon} size={16} color="fg" strokeWidth={2} />
      <Text style={[styles.actionLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  )
}

/** Vignette photo d'un don, recadrée sur son sujet ; la même photo revient pour le même don. */
function PhotoThumb({ seed }: { seed: number }) {
  const photo = PHOTOS[Math.abs(seed) % PHOTOS.length]
  const imageWidth = Math.max(THUMB.width, THUMB.height / photo.ratio) * photo.zoom
  const imageHeight = imageWidth * photo.ratio
  const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value))
  const left = clamp(THUMB.width / 2 - photo.focus.x * imageWidth, THUMB.width - imageWidth)
  const top = clamp(THUMB.height / 2 - photo.focus.y * imageHeight, THUMB.height - imageHeight)
  return (
    <View style={styles.thumb} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={photo.source} style={{ position: 'absolute', left, top, width: imageWidth, height: imageHeight }} />
    </View>
  )
}

/** Vignette d'une réponse à un appel : pictogramme du statut sur fond teinté. */
function StatusThumb({ status }: { status: ResponseStatus }) {
  const { colors } = useTheme()
  const { icon, color } = STATUS[status]
  const tint = color === 'subtle' ? colors.raised : color === 'brand' ? colors.brandSoft : `${colors[color]}1F`
  return (
    <View style={[styles.thumb, styles.statusThumb, { backgroundColor: tint }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon name={icon} size={26} color={color} strokeWidth={2} />
    </View>
  )
}

const styles = StyleSheet.create({
  // Marge du bas : la dernière ligne passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingBottom: space.xxxl + space.xl },
  pad: { paddingHorizontal: PAD },
  flex: { flex: 1, gap: 2 },
  header: { paddingHorizontal: PAD, gap: space.xl, marginBottom: space.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontFamily: fonts.geoSemibold, fontSize: 34, lineHeight: 42, letterSpacing: -0.8, flexShrink: 1 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginRight: -space.sm },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  summary: { gap: space.sm, marginTop: space.md },
  countRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  count: { fontFamily: fonts.geoSemibold, fontSize: 68, lineHeight: 74, letterSpacing: -2 },
  countUnit: { fontFamily: fonts.geoSemibold, fontSize: 34, lineHeight: 42, letterSpacing: -0.8, flex: 1 },
  drops: { flexDirection: 'row', gap: 2, alignSelf: 'center' },
  since: { fontFamily: fonts.geo, fontSize: 15, lineHeight: 21 },
  filters: { gap: space.sm, paddingRight: PAD },
  chip: { height: 36, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  chipLabel: { fontFamily: fonts.geo, fontSize: 14 },
  year: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: PAD, marginBottom: space.sm },
  yearLabel: { fontFamily: fonts.geoSemibold, fontSize: 15, lineHeight: 20 },
  hairline: { flex: 1, height: StyleSheet.hairlineWidth },
  sectionGap: { height: space.xxl },
  divider: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.lg },
  thumb: { width: THUMB.width, height: THUMB.height, borderRadius: radius.lg, overflow: 'hidden' },
  statusThumb: { alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: fonts.geoSemibold, fontSize: 17, lineHeight: 23 },
  rowDate: { fontFamily: fonts.geo, fontSize: 15, lineHeight: 21 },
  details: { borderRadius: radius.lg, padding: space.lg, gap: space.xs, marginBottom: space.lg },
  detailWhat: { fontFamily: fonts.geoSemibold, fontSize: 15, lineHeight: 21 },
  detailPlace: { fontFamily: fonts.geo, fontSize: 14, lineHeight: 20 },
  detailActions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
  actionLabel: { fontFamily: fonts.geo, fontSize: 14 },
  note: { fontFamily: fonts.geo, fontSize: 15, lineHeight: 21 },
})
