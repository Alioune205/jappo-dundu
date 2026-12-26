/**
 * Cartes de l'assistant, sous sa réponse : un centre, l'aptitude, la
 * préparation, une alerte. Mêmes données que les écrans Centres et Alertes ;
 * une seule action principale par carte.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Button } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { facilityDistrict, openDirections, shortFacilityName, units } from '@/features/alerts/format'
import { LIVES_PER_DONATION } from '@/features/donor/content'
import { formatDate } from '@/lib/dates'
import { formatDistance, openSettings, type LocationStatus } from '@/lib/location'
import { editorial, fonts, palettes, radius, space, useTheme } from '@/theme'
import type { DonorProfile, NearbyFacility, NearbyRequest } from '@/types/api'

const PREPARE: { icon: IconName; text: string }[] = [
  { icon: 'check', text: 'Mangez bien avant de venir.' },
  { icon: 'check', text: 'Buvez beaucoup d’eau.' },
  { icon: 'user', text: 'Prenez votre carte d’identité.' },
  { icon: 'heart', text: 'Au centre, un médecin vous examine avant le don.' },
]

function useInk() {
  const { colors, scheme } = useTheme()
  return editorial(scheme, colors).ink
}

/** Position inconnue : la partager (ou l'autoriser dans les réglages si elle a été refusée). */
function LocationPrompt({ status, onLocate, what }: { status: LocationStatus; onLocate: () => void; what: string }) {
  if (status === 'checking') return <Muted>Recherche de votre position…</Muted>
  if (status === 'denied' || status === 'unavailable')
    return (
      <>
        <Muted>{`La localisation est désactivée. Autorisez-la dans les réglages du téléphone pour voir ${what}.`}</Muted>
        <Button label="Ouvrir les réglages" variant="secondary" style={styles.action} onPress={openSettings} />
      </>
    )
  return (
    <>
      <Muted>{`Partagez votre position pour voir ${what}.`}</Muted>
      <Button label="Utiliser ma position" style={styles.action} onPress={onLocate} />
    </>
  )
}

export function WhereAnswer(props: {
  hasOrigin: boolean
  status: LocationStatus
  onLocate: () => void
  loading: boolean
  failed: boolean
  onRetry: () => void
  center: NearbyFacility | null
}) {
  const { center } = props
  if (!props.hasOrigin) return <LocationPrompt status={props.status} onLocate={props.onLocate} what="le centre le plus proche" />
  if (props.loading) return <Muted>Recherche du centre le plus proche…</Muted>
  if (props.failed)
    return (
      <>
        <Muted>Impossible de charger les centres. Vérifiez votre connexion.</Muted>
        <Button label="Réessayer" variant="secondary" style={styles.action} onPress={props.onRetry} />
      </>
    )
  if (!center) return <Muted>Aucun centre dans un rayon de 150 km.</Muted>
  return (
    <Place
      name={shortFacilityName(center)}
      detail={[facilityDistrict(center), center.distance_km != null ? formatDistance(center.distance_km) : null]}
      action="Y aller"
      label="Itinéraire"
      onPress={() => openDirections(center)}
    />
  )
}

export function EligibilityAnswer({ donor, onWhere }: { donor: DonorProfile; onWhere: () => void }) {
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
      {donor.is_eligible ? <Button label="Où donner ?" style={styles.action} onPress={onWhere} /> : null}
    </>
  )
}

export function PrepareAnswer() {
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

export function AlertsAnswer(props: {
  hasOrigin: boolean
  status: LocationStatus
  onLocate: () => void
  loading: boolean
  request: NearbyRequest | null
  onOpen: (id: number) => void
}) {
  const { request } = props
  if (!props.hasOrigin) return <LocationPrompt status={props.status} onLocate={props.onLocate} what="les alertes près de vous" />
  if (props.loading) return <Muted>Recherche des alertes…</Muted>
  if (!request) return <Muted>Aucune alerte près de vous pour le moment.</Muted>
  return (
    <Place
      name={shortFacilityName(request.facility)}
      detail={[
        `Groupe ${request.blood_group_display}`,
        units(request.units_remaining),
        request.distance_km != null ? formatDistance(request.distance_km) : null,
      ]}
      action="Voir"
      label="Voir l’alerte"
      onPress={() => props.onOpen(request.id)}
    />
  )
}

/** Un lieu et une seule action, sur la même ligne : un toucher et on y va. */
function Place(props: { name: string; detail: (string | null | undefined)[]; action: string; label: string; onPress: () => void }) {
  const ink = useInk()
  return (
    <View style={styles.place}>
      <View style={styles.flex}>
        <Text variant="bodyStrong" style={[styles.name, { color: ink }]}>
          {props.name}
        </Text>
        <Text variant="body" tone="muted" style={styles.detail}>
          {props.detail.filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Pressable
        onPress={props.onPress}
        accessibilityRole="button"
        accessibilityLabel={props.label}
        hitSlop={6}
        style={({ pressed }) => [styles.go, pressed ? styles.pressed : null]}
      >
        <Text variant="bodyStrong" tone="onBrand">
          {props.action}
        </Text>
      </Pressable>
    </View>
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
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23 },
  detail: { fontSize: 15, lineHeight: 21 },
  go: { height: 48, borderRadius: 24, paddingHorizontal: space.xl, alignItems: 'center', justifyContent: 'center', backgroundColor: palettes.light.brand },
  action: { height: 50, borderRadius: radius.pill },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  list: { gap: space.md },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
})
