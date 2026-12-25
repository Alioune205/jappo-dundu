import React from 'react'
import { Platform, Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { fonts, useTheme } from '@/theme'

/** Diamètre du disque, anneau compris. */
const SIZE = 64
/** Emplacement d'un pictogramme d'onglet : le disque s'y ancre par le bas. */
const ICON_SLOT = 24
/** Légende en gris foncé sur la barre claire (en sombre, la couleur du texte). */
const LABEL_LIGHT = '#30363D'

interface AssistantButtonProps {
  /** Style d'un onglet de la barre, pour que la légende tombe sur la même ligne. */
  style?: StyleProp<ViewStyle>
  labelStyle?: StyleProp<TextStyle>
}

/**
 * Bouton « Jappo IA » au centre de la barre d'onglets : un disque rouge qui
 * dépasse au-dessus de la barre et ouvre l'assistant vocal (wolof ou
 * français). Ce n'est pas un onglet : sa légende reste en gris foncé, jamais
 * dans le rouge de l'onglet actif. La barre ne l'affiche que si au moins une
 * question a sa voix enregistrée.
 */
export function AssistantButton({ style, labelStyle }: AssistantButtonProps) {
  const router = useRouter()
  const { colors, scheme } = useTheme()
  // Halo rouge sous le disque. Le web ignore shadowOpacity : il reçoit une ombre CSS (alpha 0x59 ≈ 35 %).
  const glow: ViewStyle = Platform.OS === 'web' ? { boxShadow: `0px 5px 14px ${colors.brand}59` } : { shadowColor: colors.brand }

  const open = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
    } catch {
      // Pas de vibration dans le navigateur.
    }
    router.push('/assistant')
  }

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel="Jappo IA, l’assistant vocal en wolof et en français"
      style={({ pressed }) => [style, pressed && styles.pressed]}
    >
      {/* Pas de pointerEvents="none" : la partie du disque qui dépasse de la barre doit rester touchable. */}
      <View style={styles.slot}>
        <View
          style={[
            styles.disc,
            glow,
            { backgroundColor: colors.brand, borderColor: colors.surface },
          ]}
        >
          <Icon name="mic" size={28} color="onBrand" strokeWidth={2.2} />
        </View>
      </View>
      <Text variant="caption" numberOfLines={1} style={[labelStyle, styles.label, { color: scheme === 'light' ? LABEL_LIGHT : colors.fg }]}>
        Jappo IA
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  slot: { width: SIZE, height: ICON_SLOT, alignItems: 'center' },
  // Le disque déborde de son emplacement vers le haut, au-dessus de la barre.
  disc: {
    position: 'absolute',
    bottom: 4,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  label: { fontFamily: fonts.semibold },
})
