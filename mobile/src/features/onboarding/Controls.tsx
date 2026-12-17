import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import Svg, { Path } from 'react-native-svg'
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated'
import { motion } from '@/theme'
import { Pagination } from './Pagination'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** Hauteur de la rangée (bouton blanc). */
export const CONTROLS_HEIGHT = 56

interface ControlsProps {
  progress: SharedValue<number>
  count: number
  isLast: boolean
  onNext: () => void
  onSelect: (index: number) => void
  onStart: () => void
}

/**
 * Bas de l'affiche : les points de pagination à gauche, le bouton blanc à
 * droite (« Suivant », puis « Commencer » sur le dernier écran).
 */
export function Controls({ progress, count, isLast, onNext, onSelect, onStart }: ControlsProps) {
  const pressed = useSharedValue(0)
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressed.value * 0.05 }] }))
  const label = isLast ? 'Commencer' : 'Suivant'

  return (
    <View style={styles.row}>
      <Pagination progress={progress} count={count} onSelect={onSelect} />
      <AnimatedPressable
        onPress={() => {
          if (isLast) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
            onStart()
          } else {
            onNext()
          }
        }}
        onPressIn={() => {
          pressed.set(withSpring(1, motion.press))
        }}
        onPressOut={() => {
          pressed.set(withSpring(0, motion.press))
        }}
        accessibilityRole="button"
        accessibilityLabel={isLast ? 'Commencer : créer mon compte' : 'Écran suivant'}
        style={[styles.button, pressStyle]}
      >
        <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {label}
        </Text>
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Path d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5" stroke="#111111" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </AnimatedPressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { height: CONTROLS_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: {
    height: CONTROLS_HEIGHT,
    borderRadius: CONTROLS_HEIGHT / 2,
    paddingLeft: 28,
    paddingRight: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  label: { fontFamily: 'Lexend_600SemiBold', fontSize: 19, color: '#111111', letterSpacing: -0.2 },
})
