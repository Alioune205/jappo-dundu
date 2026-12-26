import React, { useState } from 'react'
import { Platform, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Sheet } from '@/components/ui/Sheet'
import { Text } from '@/components/ui/Text'
import { useAuth } from '@/context/AuthContext'
import { DonorCard } from '@/features/card/DonorCard'
import { donationStatus } from '@/features/card/status'
import { eligibilityVoice } from '@/features/voice/messages'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { FULL_FEATURES } from '@/lib/features'
import { useDonor, useGamification, useHistory } from '@/lib/queries'
import { editorial, fonts, motion, space, useTheme } from '@/theme'

/** Marge latérale, comme sur l'accueil. */
const PAD = 24
/** Au-delà (tablette, ordinateur), la carte garde la taille d'une carte. */
const CARD_MAX = 420
/** Part de la hauteur de l'écran que peut prendre la carte retournée. */
const BACK_SHARE = 0.42

const enter = (step: number) => FadeInDown.duration(motion.slow).delay(step * motion.stagger).easing(motion.easeOut)

/** Partage du téléphone ; sur le web, copie du message si le partage n'existe pas. Rend ce qui s'est passé. */
async function invite(message: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    await Share.share({ message })
    return 'shared'
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'shared'
    if (Platform.OS !== 'web') return 'failed'
    try {
      await navigator.clipboard.writeText(message)
      return 'copied'
    } catch {
      return 'failed'
    }
  }
}

/**
 * Ma carte : une carte bordeaux unie. On la touche (ou « Montrer mon code »),
 * elle se retourne et montre le QR code à présenter au centre de don. Dessous,
 * si le donneur peut donner, puis ses dons, ses badges et l'invitation d'un
 * proche. Le « ? » explique à quoi sert la carte.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function CardScreen() {
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const router = useRouter()
  const { user } = useAuth()
  const { data: donor } = useDonor()
  const history = useHistory()
  const gamification = useGamification()
  const [helpOpen, setHelpOpen] = useState(false)
  const [turned, setTurned] = useState(false)
  const [invited, setInvited] = useState<'copied' | 'failed' | null>(null)
  if (!donor) return null

  const code = donor.card_code
  const name = user?.full_name || user?.username || 'Donneur'
  const status = donationStatus(donor)
  const width = Math.min(window.width - 2 * PAD, CARD_MAX)
  const backHeight = Math.min(width, window.height * BACK_SHARE)
  const flip = () => setTurned((value) => !value)
  const titleSize = Math.min(38, window.width * 0.098)
  const share = async () => {
    const referral = FULL_FEATURES ? ` Mon code de parrainage : ${code}` : ''
    const result = await invite(
      `Je donne mon sang avec Jappo Dundu : les hôpitaux proches nous préviennent quand ils ont besoin de notre groupe. Rejoins-moi !${referral}`
    )
    setInvited(result === 'shared' ? null : result)
  }

  return (
    <View style={[styles.flex, { backgroundColor: paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: ink }]} accessibilityRole="header">
            Ma carte
          </Text>
          <Pressable
            onPress={() => setHelpOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="À quoi sert ma carte ?"
            hitSlop={6}
            style={({ pressed }) => [styles.help, { backgroundColor: colors.surface, opacity: pressed ? 0.8 : 1 }]}
          >
            <Icon name="help" size={24} color="fg" strokeWidth={1.9} />
          </Pressable>
        </View>

        <Animated.View entering={enter(0)} style={styles.card}>
          <DonorCard name={name} code={code} group={donor.blood_group} width={width} backHeight={backHeight} turned={turned} onPress={flip} />
        </Animated.View>

        <Animated.View entering={enter(1)} style={styles.statusRow}>
          <View style={styles.flex}>
            <Text style={[styles.status, { color: ink, fontSize: titleSize, lineHeight: titleSize * 1.12 }]} accessibilityRole="header">
              {status.lead} <Text style={[styles.accent, { color: colors.brand, fontSize: titleSize, lineHeight: titleSize * 1.12 }]}>{status.accent}</Text>
            </Text>
            {status.reason ? (
              <Text style={styles.reason} tone="muted">
                {status.reason}
              </Text>
            ) : null}
          </View>
          {donor.is_eligible ? null : <VoiceButton id="card-eligibility" sources={eligibilityVoice(donor)} size={44} />}
        </Animated.View>

        <Animated.View entering={enter(2)}>
          <Pressable
            onPress={flip}
            accessibilityRole="button"
            style={({ pressed }) => [styles.show, { backgroundColor: colors.brand, opacity: pressed ? 0.88 : 1 }]}
          >
            <Text style={[styles.showLabel, { color: colors.onBrand }]}>{turned ? 'Cacher mon code' : 'Montrer mon code'}</Text>
          </Pressable>
        </Animated.View>

        <Animated.View entering={enter(3)} style={styles.rows}>
          <Row icon="drop" label="Mes dons" value={history.data ? `${history.data.donations.length}` : '–'} ink={ink} onPress={() => router.navigate('/history')} />
          <Row icon="award" label="Mes badges" value={gamification.data ? `${gamification.data.earned_badges_count}` : '–'} ink={ink} onPress={() => router.navigate('/badges')} />
          <Row
            icon="user"
            label={invited === 'copied' ? 'Message copié, collez-le où vous voulez' : invited === 'failed' ? 'Partage impossible sur cet appareil' : 'Inviter un proche'}
            ink={ink}
            onPress={share}
            last
          />
        </Animated.View>
      </ScrollView>

      <Sheet visible={helpOpen} onClose={() => setHelpOpen(false)} label="À quoi sert ma carte ?">
        <View style={styles.sheet}>
          <Text variant="title" accessibilityRole="header">
            À quoi sert ma carte ?
          </Text>
          <Text variant="body" tone="muted">
            Montrez votre code à l’accueil du centre de don{'\u00A0'}: il le scanne pour retrouver votre profil et enregistrer
            votre don. Le groupe sanguin est toujours contrôlé par le centre avant le prélèvement.
          </Text>
          <Text variant="body" tone="muted">
            Si le lecteur ne marche pas, donnez ce numéro{'\u00A0'}:{'\n'}
            <Text variant="bodyStrong">{code}</Text>
          </Text>
        </View>
      </Sheet>
    </View>
  )
}

interface RowProps {
  icon: IconName
  label: string
  /** Absent : une flèche. */
  value?: string
  ink: string
  onPress: () => void
  last?: boolean
}

/** Ligne simple : icône rouge, libellé, chiffre ou flèche. */
function Row({ icon, label, value, ink, onPress, last }: RowProps) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label} : ${value}` : label}
      style={({ pressed }) => [styles.row, last ? null : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }, pressed ? styles.pressed : null]}
    >
      <Icon name={icon} size={23} color="brand" strokeWidth={1.8} />
      <Text style={[styles.rowLabel, { color: ink }]}>{label}</Text>
      {value ? <Text style={[styles.rowValue, { color: ink }]}>{value}</Text> : <Icon name="chevron" size={20} color="muted" />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Marge du bas : la dernière ligne passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingHorizontal: PAD, paddingBottom: 48 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 44, letterSpacing: -0.5, flexShrink: 1 },
  help: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.08), 0px 6px 16px rgba(15, 30, 61, 0.07)',
  },
  card: { marginTop: 22, alignItems: 'center' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: 28 },
  status: { fontFamily: fonts.serif, letterSpacing: -0.6 },
  accent: { fontFamily: fonts.serifItalic, letterSpacing: -0.6 },
  reason: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, marginTop: 6 },
  show: { height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  showLabel: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23 },
  rows: { marginTop: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 },
  pressed: { opacity: 0.6 },
  rowLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 17, lineHeight: 23 },
  rowValue: { fontFamily: fonts.serif, fontSize: 25, lineHeight: 32 },
  sheet: { gap: space.md, paddingTop: space.md, paddingBottom: space.lg },
})
