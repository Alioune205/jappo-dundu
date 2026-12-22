import React, { useCallback, useMemo, useState } from 'react'
import { FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { callFacility, facilityDistrict, openDirections, shortFacilityName } from '@/features/alerts/format'
import { CentersMap } from '@/features/centers/CentersMap'
import { buildMarkers, driveKey, facilityKey, matches, type MapData } from '@/features/centers/map'
import type { DonationDrive } from '@/features/donor/content'
import { DAKAR, formatDistance, useDeviceLocation } from '@/lib/location'
import { useBloodDrives, useDonor, useNearbyCenters, useSharedOrigin } from '@/lib/queries'
import { editorial, fonts, motion, radius, space, useTheme } from '@/theme'
import type { FacilityType, NearbyFacility } from '@/types/api'

const FILTERS: { value: FacilityType | null; label: string }[] = [
  { value: null, label: 'Tous' },
  { value: 'blood_bank', label: 'Centres de transfusion' },
  { value: 'hospital', label: 'Hôpitaux' },
  { value: 'health_center', label: 'Centres de santé' },
  { value: 'clinic', label: 'Cliniques' },
]

const TYPE_ICON: Record<FacilityType, IconName> = {
  blood_bank: 'drop',
  hospital: 'hospital',
  health_center: 'hospital',
  clinic: 'hospital',
}

/** Vignette de la fiche : photos de l'application selon le type d'établissement. */
const THUMBS: Record<FacilityType, number> = {
  blood_bank: require('../../../../assets/hero_donation.jpg'),
  hospital: require('../../../../assets/impact_maternity.jpg'),
  health_center: require('../../../../assets/history_hero.jpg'),
  clinic: require('../../../../assets/history_hero.jpg'),
}

/** Hauteur dont la carte passe sous les coins arrondis de la fiche. */
const CARD_OVERLAP = 28
/** Marge du bas de la fiche : le bouton passe au-dessus du disque « Jappo IA » de la barre. */
const CARD_BOTTOM = space.lg + 30

type Selection = { kind: 'facility'; facility: NearbyFacility } | { kind: 'drive'; drive: DonationDrive }

/**
 * Centres (maquette) : carte des centres de transfusion (repères rouges), des
 * hôpitaux et des collectes (bleu nuit), recherche par nom ou quartier, et
 * fiche du centre choisi en bas : appel et itinéraire en un geste. L'icône
 * à droite de la recherche passe à la liste filtrable (aussi utilisée hors
 * connexion, quand la carte ne charge pas).
 *
 * Origine : position du téléphone, sinon celle du profil, sinon Dakar.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function CentersScreen() {
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const insets = useSafeAreaInsets()
  const { data: donor } = useDonor()
  const location = useDeviceLocation()
  const [filter, setFilter] = useState<FacilityType | null>(null)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'map' | 'list'>('map')
  const [mapFailed, setMapFailed] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [focus, setFocus] = useState<MapData['focus']>(null)
  const [cardHeight, setCardHeight] = useState(0)

  const device = useSharedOrigin(location.coords)
  const profileCoords = donor?.latitude != null && donor.longitude != null ? { latitude: donor.latitude, longitude: donor.longitude } : null
  // Même origine que l'accueil et les alertes : position commune du téléphone,
  // sinon celle du profil (celle que le serveur prend pour les demandes proches).
  const origin = device ?? profileCoords ?? (location.status === 'checking' ? null : DAKAR)
  const usingFallback = origin === DAKAR
  const centers = useNearbyCenters(origin, filter)
  const drives = useBloodDrives()

  const facilities = useMemo(
    () => (centers.data ?? []).filter((f) => matches(query, f.name, f.city, f.address)),
    [centers.data, query]
  )
  // Les collectes n'apparaissent qu'avec le filtre « Tous ».
  const drivesShown = useMemo(
    () => (filter === null ? (drives.data ?? []).filter((d) => matches(query, d.title, d.location, d.city)) : []),
    [drives.data, filter, query]
  )
  const markers = useMemo(() => buildMarkers(facilities, drivesShown), [facilities, drivesShown])

  // Choix par défaut : le centre de transfusion le plus proche, sinon le premier repère.
  const activeKey =
    selectedKey && markers.some((m) => m.id === selectedKey)
      ? selectedKey
      : (markers.find((m) => m.kind === 'blood_bank') ?? markers[0])?.id ?? null
  const selection: Selection | null = useMemo(() => {
    if (!activeKey) return null
    const facility = facilities.find((f) => facilityKey(f.id) === activeKey)
    if (facility) return { kind: 'facility', facility }
    const drive = drivesShown.find((d) => driveKey(d.id) === activeKey)
    return drive ? { kind: 'drive', drive } : null
  }, [activeKey, facilities, drivesShown])

  const mapData: MapData = useMemo(
    () => ({
      markers,
      user: location.coords ? { lat: location.coords.latitude, lon: location.coords.longitude } : null,
      selected: activeKey,
      focus,
    }),
    [markers, location.coords, activeKey, focus]
  )

  const showOnMap = useCallback((id: string) => {
    setSelectedKey(id)
    setFocus((previous) => ({ id, seq: (previous?.seq ?? 0) + 1 }))
  }, [])
  const onMapSelect = useCallback((id: string) => setSelectedKey(id), [])
  const onMapError = useCallback(() => {
    setMapFailed(true)
    setMode('list')
  }, [])

  const locate = () => {
    if (location.coords) setFocus((previous) => ({ id: 'me', seq: (previous?.seq ?? 0) + 1 }))
    else location.request()
  }
  const submitSearch = () => {
    const first = markers[0]
    if (first) showOnMap(first.id)
  }

  const listMode = mode === 'list' || mapFailed
  const searchBar = (
    <SearchBar
      query={query}
      onChange={setQuery}
      onSubmit={submitSearch}
      paper={paper}
      ink={ink}
      icon={listMode ? 'map' : 'list'}
      iconLabel={listMode ? 'Voir la carte' : 'Voir la liste des centres'}
      onIcon={() => {
        if (listMode) {
          setMapFailed(false)
          setMode('map')
        } else setMode('list')
      }}
    />
  )

  if (listMode) {
    return (
      <FlatList
        style={{ backgroundColor: paper }}
        contentContainerStyle={[styles.listContent, { paddingTop: insets.top + space.md }]}
        data={facilities}
        keyExtractor={(item) => String(item.id)}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={centers.isRefetching} onRefresh={() => void centers.refetch()} tintColor={colors.muted} />}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            {searchBar}
            {mapFailed ? (
              <Text variant="caption" tone="muted">
                Carte indisponible (pas de connexion ?) : voici la liste des centres. Touchez l’icône de carte pour réessayer.
              </Text>
            ) : (
              <Text variant="caption" tone="muted">
                {usingFallback
                  ? 'Autour de Dakar. Partagez votre position pour voir les centres les plus proches de vous.'
                  : 'Les plus proches de vous, dans un rayon de 150 km.'}
              </Text>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
              {FILTERS.map((option) => {
                const active = option.value === filter
                return (
                  <Pressable
                    key={option.label}
                    onPress={() => setFilter(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.chip,
                      active
                        ? { backgroundColor: colors.brand, borderColor: colors.brand }
                        : { backgroundColor: colors.surface, borderColor: colors.line },
                    ]}
                  >
                    {active ? <Icon name="check" size={14} color="onBrand" strokeWidth={2.4} /> : null}
                    <Text variant="label" tone={active ? 'onBrand' : 'fg'}>
                      {option.label}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
            {usingFallback && location.status !== 'denied' && location.status !== 'unavailable' ? (
              <LocateChip onPress={() => location.request()} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={[styles.empty, { borderColor: colors.line }]}>
            <Text variant="caption" tone={centers.isError ? 'brand' : 'muted'} style={styles.centerText}>
              {centers.isError
                ? 'Impossible de charger les centres. Tirez pour réessayer.'
                : centers.isLoading || !origin
                  ? 'Recherche des centres…'
                  : query
                    ? 'Aucun centre ne correspond à cette recherche.'
                    : 'Aucun établissement de ce type dans le rayon.'}
            </Text>
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        renderItem={({ item, index }) => (
          <CenterRow
            center={item}
            index={index}
            onMap={
              mapFailed || item.latitude == null
                ? undefined
                : () => {
                    setMode('map')
                    showOnMap(facilityKey(item.id))
                  }
            }
          />
        )}
      />
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: paper }]}>
      {/* La carte attend la hauteur de la fiche : son premier cadrage se fait à sa taille finale. */}
      {cardHeight > 0 ? (
        <CentersMap
          data={mapData}
          background={paper}
          bottomInset={CARD_OVERLAP}
          onSelect={onMapSelect}
          onError={onMapError}
          style={[styles.map, { bottom: cardHeight - CARD_OVERLAP }]}
        />
      ) : null}

      <View style={[styles.top, { top: insets.top + space.md }]} pointerEvents="box-none">
        {searchBar}
        {usingFallback && location.status !== 'denied' && location.status !== 'unavailable' ? (
          <LocateChip onPress={() => location.request()} />
        ) : null}
      </View>

      {location.status !== 'denied' && location.status !== 'unavailable' ? (
        <Pressable
          onPress={locate}
          accessibilityRole="button"
          accessibilityLabel={location.coords ? 'Centrer la carte sur ma position' : 'Utiliser ma position'}
          style={({ pressed }) => [
            styles.locate,
            { bottom: cardHeight + space.md, backgroundColor: paper, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Icon name="location" size={20} color={location.coords ? 'info' : 'muted'} strokeWidth={2.2} />
        </Pressable>
      ) : null}

      <View
        onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
        style={[styles.card, { backgroundColor: paper, paddingBottom: CARD_BOTTOM }]}
      >
        <Pressable
          onPress={() => setMode('list')}
          accessibilityRole="button"
          accessibilityLabel="Voir la liste des centres"
          hitSlop={10}
          style={styles.handleArea}
        >
          <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
        </Pressable>
        {selection ? (
          <Animated.View key={activeKey} entering={FadeIn.duration(motion.base)}>
            <SelectionCard selection={selection} ink={ink} />
          </Animated.View>
        ) : (
          <Text variant="body" tone={centers.isError ? 'brand' : 'muted'} style={styles.cardEmpty}>
            {centers.isError
              ? 'Impossible de charger les centres.'
              : centers.isLoading || !origin
                ? 'Recherche des centres…'
                : query
                  ? 'Aucun centre ne correspond à cette recherche.'
                  : 'Aucun centre dans le rayon.'}
          </Text>
        )}
      </View>
    </View>
  )
}

/** Barre de recherche flottante (maquette) avec, à droite, le passage liste / carte. */
function SearchBar({
  query,
  onChange,
  onSubmit,
  paper,
  ink,
  icon,
  iconLabel,
  onIcon,
}: {
  query: string
  onChange: (text: string) => void
  onSubmit: () => void
  paper: string
  ink: string
  icon: IconName
  iconLabel: string
  onIcon: () => void
}) {
  const { colors } = useTheme()
  return (
    <View style={[styles.search, { backgroundColor: paper }]}>
      <Icon name="search" size={20} color="muted" strokeWidth={2} />
      <TextInput
        value={query}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder="Chercher un centre"
        placeholderTextColor={colors.muted}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Chercher un centre par nom ou quartier"
        style={[styles.searchInput, { color: ink }]}
      />
      {query ? (
        <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Effacer la recherche" hitSlop={8}>
          <Icon name="close" size={18} color="muted" />
        </Pressable>
      ) : null}
      <Pressable onPress={onIcon} accessibilityRole="button" accessibilityLabel={iconLabel} hitSlop={8} style={styles.searchIcon}>
        <Icon name={icon} size={22} color="fg" strokeWidth={2} />
      </Pressable>
    </View>
  )
}

function LocateChip({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.locateChip, { backgroundColor: colors.surface }]}>
      <Icon name="location" size={16} color="brand" />
      <Text variant="label" tone="brand">
        Utiliser ma position
      </Text>
    </Pressable>
  )
}

/** Fiche du repère choisi : vignette, nom, quartier et distance, appel, itinéraire. */
function SelectionCard({ selection, ink }: { selection: Selection; ink: string }) {
  const { colors } = useTheme()
  if (selection.kind === 'drive') {
    const { drive } = selection
    return (
      <>
        <View style={styles.cardRow}>
          <View style={[styles.thumb, styles.thumbIcon, { backgroundColor: ink }]}>
            <Icon name="calendar" size={30} color="onBrand" strokeWidth={2} />
          </View>
          <View style={styles.flex}>
            <Text variant="eyebrow" tone="brand">
              Collecte · {drive.shortDate}
            </Text>
            <Text style={[styles.cardName, { color: ink }]} numberOfLines={2}>
              {drive.title}
            </Text>
            <View style={styles.cardDetail}>
              <Icon name="pin" size={16} color="muted" />
              <Text variant="caption" tone="muted" numberOfLines={2} style={styles.flex}>
                {[drive.location.split(',')[0], drive.time].join(' · ')}
              </Text>
            </View>
          </View>
        </View>
        <GoButton onPress={() => openDirections({ name: drive.title, city: drive.city, latitude: drive.latitude, longitude: drive.longitude })} />
      </>
    )
  }
  const { facility } = selection
  const distance = formatDistance(facility.distance_km)
  return (
    <>
      <View style={styles.cardRow}>
        <Image source={THUMBS[facility.facility_type]} style={styles.thumb} accessibilityIgnoresInvertColors />
        <View style={styles.flex}>
          <Text style={[styles.cardName, { color: ink }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
            {shortFacilityName(facility)}
          </Text>
          <View style={styles.cardDetail}>
            <Icon name="pin" size={16} color="muted" />
            <Text variant="body" tone="muted" numberOfLines={1} style={styles.flex}>
              {[facilityDistrict(facility), distance].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
        {facility.phone_number ? (
          <Pressable
            onPress={() => callFacility(facility.phone_number!)}
            accessibilityRole="button"
            accessibilityLabel={`Appeler ${facility.name}`}
            style={({ pressed }) => [styles.call, { backgroundColor: colors.brandSoft, opacity: pressed ? 0.8 : 1 }]}
          >
            <Icon name="phone" size={20} color="brand" />
          </Pressable>
        ) : null}
      </View>
      <GoButton onPress={() => openDirections(facility)} />
    </>
  )
}

function GoButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Itinéraire"
      style={({ pressed }) => [styles.go, { backgroundColor: colors.brand, opacity: pressed ? 0.88 : 1 }]}
    >
      <Text style={[styles.goLabel, { color: colors.onBrand }]}>Itinéraire</Text>
      <Icon name="send" size={18} color="onBrand" strokeWidth={2.1} />
    </Pressable>
  )
}

function CenterRow({ center, index, onMap }: { center: NearbyFacility; index: number; onMap?: () => void }) {
  const { colors } = useTheme()
  const isBloodBank = center.facility_type === 'blood_bank'
  return (
    <Animated.View
      entering={FadeInDown.duration(motion.base).delay(Math.min(index, 8) * 40).easing(motion.easeOut)}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: isBloodBank ? colors.brand : colors.line }]}
    >
      <View style={[styles.typeIcon, { backgroundColor: isBloodBank ? colors.brandSoft : colors.raised }]}>
        <Icon name={TYPE_ICON[center.facility_type]} size={20} color={isBloodBank ? 'brand' : 'muted'} />
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {center.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {center.facility_type_display} · {center.city}
        </Text>
        {center.opening_hours ? (
          <Text variant="caption" tone="subtle" numberOfLines={1}>
            {center.opening_hours}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {center.distance_km != null ? (
            <Text variant="caption" numberOfLines={1} style={styles.distance}>
              {formatDistance(center.distance_km)}
            </Text>
          ) : null}
          <View style={styles.spacer} />
          {onMap ? <ActionButton icon="map" label="Carte" onPress={onMap} /> : null}
          {center.phone_number ? (
            <ActionButton icon="phone" label="Appeler" onPress={() => callFacility(center.phone_number!)} />
          ) : null}
          <ActionButton icon="route" label="Itinéraire" primary onPress={() => openDirections(center)} />
        </View>
      </View>
    </Animated.View>
  )
}

function ActionButton({ icon, label, onPress, primary = false }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        primary ? { backgroundColor: colors.brand } : { borderColor: colors.line, borderWidth: 1 },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Icon name={icon} size={15} color={primary ? 'onBrand' : 'fg'} />
      <Text variant="caption" tone={primary ? 'onBrand' : 'fg'} style={styles.actionLabel}>
        {label}
      </Text>
    </Pressable>
  )
}

const shadow = {
  shadowColor: '#0F1E3D',
  shadowOpacity: 0.12,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 4 },
  elevation: 6,
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  map: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { position: 'absolute', left: space.lg, right: space.lg, gap: space.sm, alignItems: 'flex-start' },
  search: {
    alignSelf: 'stretch',
    height: 54,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg + 2,
    paddingRight: space.md,
    ...shadow,
  },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.regular, fontSize: 16, paddingVertical: 0 },
  searchIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  locateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    ...shadow,
  },
  locate: {
    position: 'absolute',
    right: space.lg,
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: space.xl,
    gap: space.lg,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  handleArea: { alignSelf: 'center', paddingTop: space.md, paddingBottom: space.xs, paddingHorizontal: space.xl },
  handle: { width: 40, height: 4, borderRadius: 2 },
  cardEmpty: { textAlign: 'center', paddingVertical: space.lg },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  thumb: { width: 76, height: 76, borderRadius: 16 },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  cardName: { fontFamily: fonts.serif, fontSize: 26, lineHeight: 31, letterSpacing: -0.2 },
  cardDetail: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, marginTop: space.xs },
  call: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  go: {
    height: 58,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    marginTop: space.lg,
  },
  goLabel: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
  listContent: { paddingHorizontal: space.xl, paddingBottom: space.xxxl },
  listHeader: { gap: space.sm, marginBottom: space.lg },
  filters: { gap: space.sm, paddingVertical: space.sm, paddingRight: space.xl },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  row: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1 },
  typeIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
  distance: { fontFamily: fonts.semibold, flexShrink: 0 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: space.md, borderRadius: radius.pill },
  actionLabel: { fontFamily: fonts.medium },
  gap: { height: space.sm },
  spacer: { flex: 1 },
  empty: { padding: space.xl, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed' },
  centerText: { textAlign: 'center' },
})
