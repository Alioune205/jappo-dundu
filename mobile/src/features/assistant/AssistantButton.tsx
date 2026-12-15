import React from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme'

/** Diamètre du bouton : l'accueil garde cette place libre en bas de page. */
export const ASSISTANT_BUTTON_SIZE = 60

/**
 * Bouton rond de l'accueil qui ouvre l'assistant vocal en wolof. L'accueil ne
 * l'affiche que si au moins une question a sa voix enregistrée.
 */
export function AssistantButton() {
  const router = useRouter()
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={() => router.push('/assistant')}
      accessibilityRole="button"
      accessibilityLabel="Assistant vocal en wolof"
      hitSlop={6}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.brand, borderColor: colors.surface, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Icon name="chat" size={28} color="onBrand" strokeWidth={2} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: 24,
    bottom: 16,
    width: ASSISTANT_BUTTON_SIZE,
    height: ASSISTANT_BUTTON_SIZE,
    borderRadius: ASSISTANT_BUTTON_SIZE / 2,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7A0A10',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
})
