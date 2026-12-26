import React, { type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { NIGHT } from './night'

const DURATION_MS = 620
/** Centre et rayon du bouton « Jappo IA » de la barre d'onglets, depuis le bas de l'écran. */
const BUTTON = { bottom: 66, radius: 32 }

/**
 * Ouverture de l'assistant : la nuit grandit en cercle depuis le bouton
 * « Jappo IA » et recouvre l'écran d'où l'on vient, puis le contenu paraît.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export function Opening({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(reduced)
  const progress = useSharedValue(reduced ? 1 : 0)
  // Jusqu'au coin le plus éloigné, en haut.
  const radius = Math.hypot(width / 2, height - BUTTON.bottom) + 8

  useEffect(() => {
    if (reduced) return
    progress.set(
      withTiming(1, { duration: DURATION_MS, easing: Easing.bezier(0.45, 0.05, 0.2, 1) }, (finished) => {
        'worklet'
        if (finished) runOnJS(setOpen)(true)
      })
    )
  }, [reduced, progress])

  const circle = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(progress.get(), [0, 1], [BUTTON.radius / radius, 1]) }] }))
  const content = useAnimatedStyle(() => ({ opacity: interpolate(progress.get(), [0.35, 0.85], [0, 1], 'clamp') }))

  return (
    <View style={[styles.screen, open ? styles.night : null]}>
      {open ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.circle,
            { width: 2 * radius, height: 2 * radius, borderRadius: radius, left: width / 2 - radius, bottom: BUTTON.bottom - radius },
            circle,
          ]}
        />
      )}
      <Animated.View style={[styles.flex, content]}>{children}</Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden' },
  flex: { flex: 1 },
  night: { backgroundColor: NIGHT.canvas },
  circle: { position: 'absolute', backgroundColor: NIGHT.canvas },
})
