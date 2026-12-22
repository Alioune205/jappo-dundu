import React, { useState } from 'react'
import { Modal, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeInDown } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { formatGroup, spokenGroup } from '@/components/ui/BloodGroup'
import { Icon } from '@/components/ui/Icon'
import { QrCode } from '@/components/ui/QrCode'
import { Sheet } from '@/components/ui/Sheet'
import { Text } from '@/components/ui/Text'
import { useAuth } from '@/context/AuthContext'
import { cardQrPayload } from '@/features/donor/content'
import { FULL_FEATURES } from '@/lib/features'
import { useDonor, useHistory } from '@/lib/queries'
import { editorial, fonts, motion, radius, space, useTheme } from '@/theme'

const PAD = space.xl + space.xs
/** Encre du QR code : toujours sombre sur blanc, pour les lecteurs du centre. */
const QR_INK = '#0F1E3D'

const enter = (step: number) => FadeInDown.duration(motion.slow).delay(step * motion.stagger).easing(motion.easeOut)

/**
 * Ma carte (maquette de l'équipe) : le donneur, son groupe et le QR code de
 * sa carte à présenter au centre de don. « Agrandir le code » l'affiche en
 * plein écran sur fond blanc ; le « ? » explique à quoi sert la carte.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function CardScreen() {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  const background = scheme === 'light' ? colors.surface : colors.canvas
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { data: donor } = useDonor()
  const history = useHistory()
  const [helpOpen, setHelpOpen] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  if (!donor) return null

  const donations = history.data?.donations.length ?? 0
  const code = donor.card_code
  const name = user?.full_name || user?.username || 'Donneur'
  const initials = user
    ? `${user.first_name.charAt(0)}${user.last_name.charAt(0)}`.toUpperCase() || user.username.charAt(0).toUpperCase()
    : '?'

  return (
    <>
      <ScrollView
        style={{ backgroundColor: background }}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
            Ma carte
          </Text>
          <Pressable
            onPress={() => setHelpOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="À quoi sert ma carte ?"
            hitSlop={6}
            style={({ pressed }) => [styles.help, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
          >
            <Icon name="help" size={26} color="fg" strokeWidth={1.9} />
          </Pressable>
        </View>

        <Animated.View entering={enter(0)} style={styles.identity}>
          <View style={[styles.avatar, { backgroundColor: colors.brandSoft }]}>
            <Text style={[styles.initials, { color: colors.brand }]}>{initials}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={[styles.name, { color: ink }]} numberOfLines={1}>
              {name}
            </Text>
            <Text style={[styles.role, { color: colors.muted }]} numberOfLines={2}>
              Donneur · {code}
            </Text>
          </View>
          <Text
            style={[styles.group, { color: colors.brand }]}
            accessibilityLabel={donor.blood_group ? `Groupe ${spokenGroup(donor.blood_group)}` : 'Groupe sanguin inconnu'}
          >
            {formatGroup(donor.blood_group)}
          </Text>
        </Animated.View>

        <Animated.View entering={enter(1)} style={styles.qrBlock}>
          <QrFrame code={code} size={188} />
          <Text style={[styles.caption, { color: colors.muted }]}>Présentez ce code au centre</Text>
        </Animated.View>

        <Animated.View entering={enter(2)}>
          <Pressable
            onPress={() => setEnlarged(true)}
            accessibilityRole="button"
            accessibilityLabel="Agrandir le code"
            accessibilityHint="Affiche le QR code en plein écran"
            style={({ pressed }) => [styles.enlarge, { backgroundColor: pressed ? colors.line : colors.raised }]}
          >
            <Text style={[styles.enlargeLabel, { color: ink }]}>Agrandir le code</Text>
            <Icon name="expand" size={20} color="fg" strokeWidth={2} />
          </Pressable>
        </Animated.View>

        {FULL_FEATURES && donations > 0 ? (
          <View style={[styles.info, { backgroundColor: colors.raised }]}>
            <Icon name="heart" size={20} color="brand" />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Jusqu’à {donations * 3} vies aidées</Text>
              <Text variant="caption" tone="muted">
                Un don est séparé en globules rouges, plasma et plaquettes : il peut aider jusqu’à trois patients.
              </Text>
            </View>
          </View>
        ) : null}

        {FULL_FEATURES ? (
          <View style={[styles.info, { backgroundColor: colors.raised }]}>
            <Icon name="user" size={20} color="brand" />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Inviter un proche à donner</Text>
              <Text variant="caption" tone="muted">
                {donor.referrals_count
                  ? `${donor.referrals_count} personne${donor.referrals_count > 1 ? 's' : ''} inscrite${donor.referrals_count > 1 ? 's' : ''} grâce à vous.`
                  : 'Il saisit votre code de carte en créant son profil.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  Share.share({
                    message: `Je donne mon sang avec Jappo Dundu : les hôpitaux proches nous préviennent quand ils ont besoin de notre groupe. Rejoins-moi ! Mon code de parrainage : ${code}`,
                  }).catch(() => undefined)
                }
                hitSlop={8}
              >
                <Text variant="label" tone="brand">
                  Partager mon invitation
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <Sheet visible={helpOpen} onClose={() => setHelpOpen(false)} label="À quoi sert ma carte ?">
        <View style={styles.sheet}>
          <Text variant="title" accessibilityRole="header">
            À quoi sert ma carte ?
          </Text>
          <Text variant="body" tone="muted">
            Montrez ce code à l’accueil du centre de don{'\u00A0'}: il le scanne pour retrouver votre profil et enregistrer
            votre don. Le groupe sanguin est toujours contrôlé par le centre avant le prélèvement.
          </Text>
          <Text variant="body" tone="muted">
            Si le lecteur ne marche pas, donnez ce numéro{'\u00A0'}: <Text variant="bodyStrong">{code}</Text>
          </Text>
        </View>
      </Sheet>

      <EnlargedCode visible={enlarged} code={code} name={name} group={formatGroup(donor.blood_group)} onClose={() => setEnlarged(false)} />
    </>
  )
}

/** QR code dans son cadre : quatre coins rouges, comme un viseur (maquette). */
function QrFrame({ code, size }: { code: string; size: number }) {
  const { colors } = useTheme()
  const frame = size + 2 * (space.lg + space.md)
  const corner = { borderColor: colors.brand }
  return (
    <View style={[styles.frame, { width: frame, height: frame }]}>
      <View style={[styles.corner, styles.topLeft, corner]} />
      <View style={[styles.corner, styles.topRight, corner]} />
      <View style={[styles.corner, styles.bottomLeft, corner]} />
      <View style={[styles.corner, styles.bottomRight, corner]} />
      {/* Fond blanc même en thème sombre : les lecteurs veulent un code sombre sur clair. */}
      <View style={styles.qrPaper}>
        <QrCode value={cardQrPayload(code)} size={size} color={QR_INK} />
      </View>
    </View>
  )
}

/** Code en plein écran, sur blanc, pour le lecteur du centre. */
function EnlargedCode({ visible, code, name, group, onClose }: { visible: boolean; code: string; name: string; group: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const size = Math.min(width - 2 * PAD, height * 0.55, 420)
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.full, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }]}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Fermer le code agrandi"
          hitSlop={8}
          style={({ pressed }) => [styles.fullClose, { opacity: pressed ? 0.6 : 1 }]}
        >
          {/* Trait fixe : le fond reste blanc même en thème sombre. */}
          <Svg width={26} height={26} viewBox="0 0 24 24">
            <Path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke={QR_INK} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </Pressable>
        <View style={styles.fullBody}>
          <Text style={styles.fullName} numberOfLines={1}>
            {name} · {group}
          </Text>
          <QrCode value={cardQrPayload(code)} size={size} color={QR_INK} />
          <Text style={styles.fullCode}>{code}</Text>
          <Text style={styles.fullHint}>Présentez ce code au lecteur du centre</Text>
        </View>
      </View>
    </Modal>
  )
}

const CORNER = 34
const CORNER_WIDTH = 3.5

const styles = StyleSheet.create({
  // Marge du bas : le bouton passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingHorizontal: PAD, paddingBottom: space.xxxl + space.xl, gap: space.xl },
  flex: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontFamily: fonts.geoSemibold, fontSize: 34, lineHeight: 42, letterSpacing: -0.8, flexShrink: 1 },
  help: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: -space.sm },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.sm },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: fonts.geoSemibold, fontSize: 22, lineHeight: 28 },
  name: { fontFamily: fonts.geoSemibold, fontSize: 19, lineHeight: 25 },
  role: { fontFamily: fonts.geo, fontSize: 14, lineHeight: 20 },
  group: { fontFamily: fonts.geoSemibold, fontSize: 34, lineHeight: 42, letterSpacing: -0.5 },
  qrBlock: { alignItems: 'center', gap: space.lg, marginTop: space.lg },
  frame: { alignItems: 'center', justifyContent: 'center' },
  qrPaper: { backgroundColor: '#FFFFFF', borderRadius: radius.md, padding: space.sm },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  topLeft: { top: 0, left: 0, borderTopWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderTopLeftRadius: 14 },
  topRight: { top: 0, right: 0, borderTopWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderTopRightRadius: 14 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderBottomLeftRadius: 14 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderBottomRightRadius: 14 },
  caption: { fontFamily: fonts.geo, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  enlarge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    height: 58,
    borderRadius: 22,
    marginTop: space.md,
  },
  enlargeLabel: { fontFamily: fonts.geoSemibold, fontSize: 16, lineHeight: 22 },
  info: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg },
  sheet: { gap: space.md, paddingTop: space.md, paddingBottom: space.lg },
  full: { flex: 1, backgroundColor: '#FFFFFF', paddingHorizontal: PAD },
  fullClose: { alignSelf: 'flex-end', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  fullBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  fullName: { fontFamily: fonts.geoSemibold, fontSize: 20, lineHeight: 26, color: QR_INK },
  fullCode: { fontFamily: fonts.mono, fontSize: 18, lineHeight: 24, letterSpacing: 2, color: QR_INK },
  fullHint: { fontFamily: fonts.geo, fontSize: 15, lineHeight: 21, color: '#57606A', textAlign: 'center' },
})
