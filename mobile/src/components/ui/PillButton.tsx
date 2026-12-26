import React from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { Text } from '@/components/ui/Text'
import { fonts, useTheme } from '@/theme'

/** Grand bouton rouge arrondi, l'action de l'écran (comme « Montrer mon code » sur Ma carte). */
export function PillButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.pill, { backgroundColor: colors.brand, opacity: pressed ? 0.88 : 1 }]}
    >
      <Text style={[styles.label, { color: colors.onBrand }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pill: { minHeight: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, alignSelf: 'stretch' },
  label: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23, textAlign: 'center' },
})
