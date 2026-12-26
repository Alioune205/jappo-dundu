import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { Sheet } from '@/components/ui/Sheet'
import { Text } from '@/components/ui/Text'
import { dons, nextRank, orderedBadges, projectDonations, reachable, type BadgeView } from '@/features/badges/badges'
import { Medal } from '@/features/badges/Medal'
import { formatDate } from '@/lib/dates'
import { useDonor, useGamification, useHistory } from '@/lib/queries'
import { appLink, shareText } from '@/lib/share'
import { editorial, fonts, space, useTheme } from '@/theme'
import type { DonorProfile, GamificationProfile } from '@/types/api'

const PHOTO = require('../../../../assets/badges/rang.webp')
/** Marge latérale, la même que Ma carte. */
const PAD = 24
/** Au-delà, l'avancement se lit mieux en barre continue qu'en cases. */
const MAX_STEPS = 10

/**
 * Mes badges : le rang et ce qui manque pour le suivant, les chiffres du
 * donneur, puis tous les badges avec leur avancement. Toucher un badge en
 * donne le détail et quoi faire pour l'obtenir.
 *
 * Les points, les niveaux et les badges viennent du serveur
 * (backend/sang/gamification.py).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function BadgesScreen() {
  const { colors, scheme } = useTheme()
  const insets = useSafeAreaInsets()
  const gamification = useGamification()
  const { data: donor } = useDonor()

  return (
    <View style={[styles.flex, { backgroundColor: editorial(scheme, colors).paper }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={gamification.isRefetching}
            onRefresh={() => void gamification.refetch()}
            tintColor={colors.muted}
            colors={[colors.brand]}
          />
        }
      >
        <PageHeader title="Mes badges" fallback="/card" />
        {gamification.data && donor ? (
          <Content profile={gamification.data} donor={donor} />
        ) : gamification.isError ? (
          <View style={styles.state}>
            <Text variant="heading">Vos badges ne s’affichent pas</Text>
            <Text variant="body" tone="muted" style={styles.center}>
              Vérifiez votre connexion, puis réessayez.
            </Text>
            <Button label="Réessayer" variant="secondary" onPress={() => gamification.refetch()} loading={gamification.isFetching} />
          </View>
        ) : (
          <ActivityIndicator color={colors.muted} style={styles.state} />
        )}
      </ScrollView>
    </View>
  )
}

function Content({ profile, donor }: { profile: GamificationProfile; donor: DonorProfile }) {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  const history = useHistory()
  const [selected, setSelected] = useState<BadgeView | null>(null)

  const badges = useMemo(() => {
    const past = new Set((history.data?.donations ?? []).map((donation) => donation.donated_on))
    if (donor.last_donation_date) past.add(donor.last_donation_date)
    const projected = projectDonations(donor.sex, [...past], 20)
    return reachable(
      orderedBadges(profile, (remaining) => projected[remaining - 1] ?? null),
      donor.blood_group
    )
  }, [profile, history.data, donor.last_donation_date, donor.sex, donor.blood_group])

  const next = badges.find((view) => view.remaining !== null)?.badge.code
  const rank = nextRank(profile.level)
  const done = profile.donations_count

  return (
    <>
      <View style={[styles.rank, { backgroundColor: colors.surface }]}>
        <View style={styles.photo}>
          <Image source={PHOTO} style={styles.photoImage} resizeMode="cover" />
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
            <Defs>
              <LinearGradient id="rank-shade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0.3" stopColor="#1A0104" stopOpacity="0" />
                <Stop offset="0.78" stopColor="#1A0104" stopOpacity="0.72" />
                <Stop offset="1" stopColor="#1A0104" stopOpacity="0.85" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#rank-shade)" />
          </Svg>
          <Text style={styles.rankLead}>Votre rang</Text>
          <Text style={styles.rankTitle} accessibilityRole="header">
            {profile.title}
          </Text>
        </View>
        <View style={styles.progress}>
          <Bar value={profile.progress_percent / 100} label="Avancement vers le rang suivant" height={8} />
          <Text style={styles.progressText} tone="muted">
            {rank && profile.points_to_next_level > 0 ? (
              <>
                Encore <Text style={[styles.strong, { color: ink }]}>{profile.points_to_next_level} points</Text> pour {rank}
              </>
            ) : (
              'Vous avez atteint le plus haut rang.'
            )}
          </Text>
        </View>
      </View>

      <View style={styles.figures}>
        <Figure value={done} label={done > 1 ? 'dons' : 'don'} />
        <Figure value={profile.earned_badges_count} label={profile.earned_badges_count > 1 ? 'badges' : 'badge'} divided />
        <Figure value={done * 3} label={done > 0 ? 'vies aidées' : 'vie aidée'} divided />
      </View>

      {badges.map((view, index) => (
        <BadgeRow
          key={view.badge.code}
          view={view}
          donations={done}
          next={view.badge.code === next}
          last={index === badges.length - 1}
          onPress={() => setSelected(view)}
        />
      ))}

      <Sheet visible={selected !== null} onClose={() => setSelected(null)} label={selected?.badge.name ?? 'Badge'}>
        {selected ? <Detail view={selected} onClose={() => setSelected(null)} /> : null}
      </Sheet>
    </>
  )
}

function Figure({ value, label, divided = false }: { value: number; label: string; divided?: boolean }) {
  const { colors, scheme } = useTheme()
  return (
    <View accessible style={[styles.figure, divided ? { borderLeftWidth: 1, borderLeftColor: colors.line } : null]}>
      <Text style={[styles.figureValue, { color: editorial(scheme, colors).ink }]}>{value}</Text>
      <Text style={styles.figureLabel} tone="muted">
        {label}
      </Text>
    </View>
  )
}

interface BadgeRowProps {
  view: BadgeView
  donations: number
  /** Prochain badge à gagner : seul à montrer son avancement case par case. */
  next: boolean
  last: boolean
  onPress: () => void
}

function BadgeRow({ view, donations, next, last, onPress }: BadgeRowProps) {
  const { colors, scheme } = useTheme()
  const { badge, remaining } = view
  const { ink } = editorial(scheme, colors)
  const status = badge.unlocked
    ? badge.awarded_at
      ? `Obtenu le ${formatDate(badge.awarded_at)}`
      : 'Obtenu'
    : remaining !== null
      ? `Encore ${dons(remaining)}`
      : badge.code === 'life_saver'
        ? 'Donner pour un appel critique'
        : badge.code === 'universal_savior'
          ? 'Dès votre premier don'
          : view.condition

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint="Ouvre le détail du badge"
      accessibilityLabel={`${badge.name}, ${status}${remaining !== null ? `, ${donations} sur ${badge.required_donations}` : ''}`}
      style={({ pressed }) => [
        styles.row,
        last ? null : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
        pressed ? styles.pressed : null,
      ]}
    >
      <Medal view={view} size={58} />
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, { color: ink }]}>{badge.name}</Text>
        <Text style={styles.rowStatus} tone="muted">
          {status}
        </Text>
        {next ? (
          badge.required_donations <= MAX_STEPS ? (
            <View style={styles.steps}>
              {Array.from({ length: badge.required_donations }, (_, step) => (
                <View key={step} style={[styles.step, { backgroundColor: step < donations ? colors.brand : track(scheme, colors.line) }]} />
              ))}
            </View>
          ) : (
            <View style={styles.steps}>
              <Bar value={view.progress ?? 0} label={badge.name} height={5} />
            </View>
          )
        ) : null}
      </View>
      {badge.unlocked ? (
        <Icon name="check" size={22} color="brand" strokeWidth={2} />
      ) : remaining !== null ? (
        <Text style={[styles.count, { color: ink }]}>
          {donations}
          <Text style={styles.countOf} tone="muted">
            {' '}
            / {badge.required_donations}
          </Text>
        </Text>
      ) : null}
    </Pressable>
  )
}

function Detail({ view, onClose }: { view: BadgeView; onClose: () => void }) {
  const { colors, scheme } = useTheme()
  const router = useRouter()
  const { badge, remaining, earliest } = view
  const [shared, setShared] = useState<'copied' | 'failed' | null>(null)
  const urgent = badge.code === 'life_saver'

  const share = async () => {
    const link = appLink()
    const result = await shareText(
      `J’ai obtenu le badge « ${badge.name} » en donnant mon sang avec Jappo Dundu. Et vous ?${link ? `\n${link}` : ''}`
    )
    setShared(result === 'shared' ? null : result)
  }
  const go = () => {
    onClose()
    router.navigate(urgent ? '/alerts' : '/centers')
  }

  return (
    <View style={styles.detail}>
      <Medal view={view} size={132} />
      <Text style={[styles.detailTitle, { color: editorial(scheme, colors).ink }]} accessibilityRole="header">
        {badge.name}
      </Text>
      <Text variant="body" tone="muted" style={styles.detailText}>
        {badge.unlocked
          ? badge.description
          : urgent
            ? 'Il se gagne en donnant votre sang pour un appel critique.'
            : remaining !== null
              ? `Il se gagne à ${dons(badge.required_donations)}. Encore ${dons(remaining)}${earliest ? `, au plus tôt en ${earliest}` : ''}.`
              : badge.description}
        {badge.unlocked && badge.awarded_at ? `\nObtenu le ${formatDate(badge.awarded_at)}.` : ''}
      </Text>
      {badge.unlocked ? (
        <PillButton label={shared === 'copied' ? 'Message copié' : shared === 'failed' ? 'Partage impossible ici' : 'Partager'} onPress={share} />
      ) : (
        <PillButton label={urgent ? 'Voir les alertes' : 'Trouver un centre'} onPress={go} />
      )}
      <Pressable onPress={onClose} accessibilityRole="button" style={styles.close}>
        <Text variant="bodyStrong" tone="muted">
          Fermer
        </Text>
      </Pressable>
    </View>
  )
}

/** Fond des barres : crème sur le papier clair. */
const track = (scheme: 'light' | 'dark', line: string) => (scheme === 'light' ? '#E8DECF' : line)

function Bar({ value, label, height }: { value: number; label: string; height: number }) {
  const { colors, scheme } = useTheme()
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.bar, { height, borderRadius: height / 2, backgroundColor: track(scheme, colors.line) }]}
    >
      <View style={{ width: `${percent}%`, height, borderRadius: height / 2, backgroundColor: colors.brand }} />
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  // Marge du bas : la dernière ligne passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingHorizontal: PAD, paddingBottom: 56 },
  state: { alignItems: 'center', gap: space.md, paddingVertical: 80 },
  rank: { marginTop: 22, borderRadius: 24, boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.05), 0px 14px 32px -18px rgba(15, 30, 61, 0.25)' },
  photo: { height: 196, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 14, backgroundColor: '#3A0A0E' },
  photoImage: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  rankLead: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: 'rgba(255, 255, 255, 0.92)' },
  rankTitle: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 40, letterSpacing: -0.5, color: '#FFFFFF' },
  progress: { padding: 18, paddingHorizontal: 20 },
  progressText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, marginTop: 11 },
  strong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  bar: { flexGrow: 1, overflow: 'hidden' },
  figures: { flexDirection: 'row', marginTop: 24, marginBottom: 10 },
  figure: { flex: 1, alignItems: 'center' },
  figureValue: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  figureLabel: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 86, paddingVertical: 12 },
  pressed: { opacity: 0.6 },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23 },
  rowStatus: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  steps: { flexDirection: 'row', gap: 4, marginTop: 8, maxWidth: 180 },
  step: { flex: 1, height: 5, borderRadius: 3 },
  count: { fontFamily: fonts.serif, fontSize: 24, lineHeight: 30 },
  countOf: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 30 },
  detail: { alignItems: 'center', paddingTop: space.md },
  detailTitle: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, letterSpacing: -0.5, textAlign: 'center', marginTop: 20 },
  detailText: { textAlign: 'center', maxWidth: 300, marginTop: space.sm, marginBottom: 22 },
  close: { minHeight: 50, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', marginTop: 6 },
})
