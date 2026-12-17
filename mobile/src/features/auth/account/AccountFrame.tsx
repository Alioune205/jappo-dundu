import React, { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import Animated, { FadeInDown, SlideInDown } from 'react-native-reanimated'
import { motion } from '@/theme'
import { AccountHero } from './AccountHero'
import { ACCOUNT, LEXEND, heroLayout } from './theme'

/** Largeur maximale du cadre (web sur grand écran) : le format d'un téléphone. */
const MAX_WIDTH = 480

export interface HelpContent {
  title: string
  items: { title: string; body: string }[]
}

interface AccountFrameProps {
  lines: [string, string]
  onBack?: () => void
  help: HelpContent
  /** Formulaire de la feuille blanche. */
  children: React.ReactNode
  /** Bas de la feuille (bouton principal, lien), toujours collé en bas quand le formulaire est court. */
  footer: React.ReactNode
}

/**
 * Cadre des écrans « Mon compte » : l'affiche rouge en haut, la feuille
 * blanche aux coins arrondis qui la recouvre, le bouton en bas. Le tout
 * défile ensemble quand le clavier est ouvert.
 */
export function AccountFrame({ lines, onBack, help, children, footer }: AccountFrameProps) {
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const width = Math.min(window.width, MAX_WIDTH)
  const layout = heroLayout(width, insets.top)
  const [helpOpen, setHelpOpen] = useState(false)

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={[styles.column, { width }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <AccountHero layout={layout} width={width} lines={lines} onBack={onBack} onHelp={() => setHelpOpen(true)} />
          <Animated.View
            entering={FadeInDown.duration(motion.slow + 120).delay(80).easing(motion.easeOut)}
            style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}
          >
            <View style={styles.body}>{children}</View>
            <View style={styles.footer}>{footer}</View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      <HelpSheet visible={helpOpen} onClose={() => setHelpOpen(false)} help={help} />
    </View>
  )
}

function HelpSheet({ visible, onClose, help }: { visible: boolean; onClose: () => void; help: HelpContent }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer l’aide" />
      <Animated.View
        entering={SlideInDown.duration(motion.slow).easing(motion.easeOut)}
        style={[styles.helpSheet, { paddingBottom: insets.bottom + 20 }]}
        accessibilityViewIsModal
      >
        <View style={styles.grabber} />
        <Text style={styles.helpTitle} accessibilityRole="header">
          {help.title}
        </Text>
        {help.items.map((item) => (
          <View key={item.title} style={styles.helpItem}>
            <Text style={styles.helpItemTitle}>{item.title}</Text>
            <Text style={styles.helpItemBody}>{item.body}</Text>
          </View>
        ))}
        <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.helpClose, pressed && { backgroundColor: ACCOUNT.track }]}>
          <Text style={styles.helpCloseText}>J’ai compris</Text>
        </Pressable>
      </Animated.View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', backgroundColor: ACCOUNT.heroTop },
  column: { flex: 1, backgroundColor: ACCOUNT.sheet },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, backgroundColor: ACCOUNT.heroTop },
  sheet: {
    flexGrow: 1,
    marginTop: -40,
    backgroundColor: ACCOUNT.sheet,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  body: { gap: 22 },
  footer: { marginTop: 'auto', paddingTop: 28, gap: 20 },
  backdrop: { flex: 1, backgroundColor: 'rgba(20,4,6,0.5)' },
  helpSheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, gap: 16 },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, backgroundColor: ACCOUNT.track },
  helpTitle: { fontFamily: LEXEND.semibold, fontSize: 22, color: ACCOUNT.ink, marginTop: 4 },
  helpItem: { gap: 4 },
  helpItemTitle: { fontFamily: LEXEND.medium, fontSize: 16, color: ACCOUNT.ink },
  helpItemBody: { fontFamily: LEXEND.regular, fontSize: 14.5, lineHeight: 21, color: ACCOUNT.muted },
  helpClose: { height: 54, borderRadius: 14, backgroundColor: ACCOUNT.field, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  helpCloseText: { fontFamily: LEXEND.semibold, fontSize: 17, color: ACCOUNT.ink },
})
