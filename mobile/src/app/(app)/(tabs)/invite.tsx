import React, { useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PageHeader } from '@/components/PageHeader'
import { Icon, type IconName } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { QrCode } from '@/components/ui/QrCode'
import { Sheet } from '@/components/ui/Sheet'
import { Text } from '@/components/ui/Text'
import { useDonor } from '@/lib/queries'
import { appLink, copyText, inviteMessage, shareOnWhatsApp, type ShareResult } from '@/lib/share'
import { editorial, fonts, space, useTheme } from '@/theme'

const PORTRAIT = require('../../../../assets/invite/fiere.webp')
/** Taille de la photo (assets/invite) ; recadrée un peu au-dessus du centre, pour garder le visage. */
const PHOTO = { width: 1000, height: 889, focus: 0.22 }
const PAD = 24
const MAX_WIDTH = 480
/** Tout ce qui n'est pas la photo : en-tête, textes, bouton, deux lignes, barre du bas. */
const REST = 490

/**
 * Inviter un proche : envoyer le lien de l'application par WhatsApp, le
 * copier, ou montrer un code à scanner à la personne à côté de soi.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function InviteScreen() {
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const { data: donor } = useDonor()
  const [codeOpen, setCodeOpen] = useState(false)
  const [sent, setSent] = useState<ShareResult | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)

  useEffect(() => {
    if (copied === null) return
    const timer = setTimeout(() => setCopied(null), 2500)
    return () => clearTimeout(timer)
  }, [copied])

  if (!donor) return null

  const link = appLink()
  const width = Math.min(window.width - 2 * PAD, MAX_WIDTH)
  const height = Math.max(170, Math.min(width * 0.97, window.height - insets.top - insets.bottom - REST))
  const zoom = Math.max(width / PHOTO.width, height / PHOTO.height)
  const image = { width: PHOTO.width * zoom, height: PHOTO.height * zoom }
  const titleSize = Math.min(36, window.width * 0.092)

  return (
    <View style={[styles.flex, { backgroundColor: paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]} showsVerticalScrollIndicator={false}>
        <PageHeader title="Inviter un proche" fallback="/card" />
        <View style={[styles.portrait, { width, height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Image source={PORTRAIT} style={[styles.image, image, { left: (width - image.width) / 2, top: (height - image.height) * PHOTO.focus }]} />
        </View>
        <Text style={[styles.title, { color: ink, fontSize: titleSize, lineHeight: titleSize * 1.12 }]} accessibilityRole="header">
          Chaque donneur compte.
        </Text>
        <Text style={styles.lead} tone="muted">
          Envoyez le lien de l’application à un proche.
        </Text>
        <PillButton label="Envoyer sur WhatsApp" onPress={async () => setSent(await shareOnWhatsApp(inviteMessage(donor.card_code, link)))} />
        {sent === 'copied' || sent === 'failed' ? (
          <Text variant="caption" tone="muted" accessibilityLiveRegion="polite" style={styles.feedback}>
            {sent === 'copied' ? 'Message copié, collez-le où vous voulez.' : 'WhatsApp ne s’ouvre pas sur cet appareil.'}
          </Text>
        ) : null}
        {link ? (
          <View style={styles.rows}>
            <Row
              icon="link"
              label={copied === null ? 'Copier le lien' : copied ? 'Lien copié' : 'Copie impossible sur cet appareil'}
              ink={ink}
              onPress={async () => setCopied(await copyText(link))}
            />
            <Row icon="qr" label="Montrer le code à scanner" ink={ink} chevron last onPress={() => setCodeOpen(true)} />
          </View>
        ) : null}
      </ScrollView>

      <Sheet visible={codeOpen} onClose={() => setCodeOpen(false)} label="Code à scanner">
        <View style={styles.sheet}>
          <Text style={[styles.sheetTitle, { color: ink }]} accessibilityRole="header">
            Code à scanner
          </Text>
          <Text variant="body" tone="muted" style={styles.sheetText}>
            Votre proche le scanne avec l’appareil photo de son téléphone.
          </Text>
          {/* Toujours sombre sur blanc : c'est ce que lisent les appareils photo. */}
          <View style={styles.code}>
            <QrCode value={link} size={220} color="#0F1E3D" label="Code du lien de l’application" />
          </View>
          <Pressable onPress={() => setCodeOpen(false)} accessibilityRole="button" style={styles.close}>
            <Text variant="bodyStrong" tone="muted">
              Fermer
            </Text>
          </Pressable>
        </View>
      </Sheet>
    </View>
  )
}

interface RowProps {
  icon: IconName
  label: string
  ink: string
  onPress: () => void
  chevron?: boolean
  last?: boolean
}

function Row({ icon, label, ink, onPress, chevron = false, last = false }: RowProps) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        last ? null : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon name={icon} size={23} color="brand" strokeWidth={1.8} />
      <Text style={[styles.rowLabel, { color: ink }]} accessibilityLiveRegion="polite">
        {label}
      </Text>
      {chevron ? <Icon name="chevron" size={20} color="muted" /> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Marge du bas : la dernière ligne passe au-dessus du bouton « Jappo IA » de la barre.
  content: { paddingHorizontal: PAD, paddingBottom: 56 },
  portrait: { marginTop: 22, alignSelf: 'center', borderRadius: 24, overflow: 'hidden', backgroundColor: '#5A0009' },
  image: { position: 'absolute' },
  title: { fontFamily: fonts.serif, letterSpacing: -0.7, marginTop: 24 },
  lead: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 25, marginTop: 6, marginBottom: 22 },
  feedback: { textAlign: 'center', marginTop: space.sm },
  rows: { marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58 },
  pressed: { opacity: 0.6 },
  rowLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 17, lineHeight: 23 },
  sheet: { alignItems: 'center', paddingTop: space.sm },
  sheetTitle: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, letterSpacing: -0.5 },
  sheetText: { textAlign: 'center', maxWidth: 300, marginTop: space.sm },
  code: { marginVertical: 22, borderRadius: 16, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  close: { minHeight: 50, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
})
