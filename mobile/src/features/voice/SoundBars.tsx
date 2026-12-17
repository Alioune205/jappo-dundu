import React, { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

/** Hauteur de chaque barre au sommet de son battement, de la plus proche du micro à la plus éloignée. */
const PEAKS = [1, 0.7, 0.9, 0.55, 0.4]

interface SoundBarsProps {
  /** Barres qui battent ; sinon rien n'est dessiné, mais la place reste réservée (rien ne bouge autour). */
  active: boolean
  color: string
  height?: number
  bars?: number
  width?: number
  /** À gauche du micro : la barre la plus haute est à droite. */
  mirrored?: boolean
}

/**
 * Petites barres de son : l'assistant écoute (micro) ou parle (lecture d'un
 * message). Immobiles si le téléphone limite les animations.
 */
export function SoundBars({ active, color, height = 28, bars = 5, width = 4, mirrored = false }: SoundBarsProps) {
  const peaks = PEAKS.slice(0, bars)
  const ordered = mirrored ? [...peaks].reverse() : peaks
  // Au repos : seulement la place des barres (un dessin transparent laissait des points sur le web).
  if (!active) return <View style={{ width: bars * width + (bars - 1) * width, height }} />
  return (
    <View
      style={[styles.row, { height, gap: width }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {ordered.map((peak, index) => (
        <Bar key={index} index={mirrored ? ordered.length - 1 - index : index} peak={peak} color={color} width={width} height={height} />
      ))}
    </View>
  )
}

function Bar({ index, peak, color, width, height }: { index: number; peak: number; color: string; width: number; height: number }) {
  const reduced = useReducedMotion()
  const level = useSharedValue(peak)
  useEffect(() => {
    if (!reduced) {
      level.value = 0.25
      level.value = withDelay(
        index * 90,
        withRepeat(withTiming(peak, { duration: 300 + index * 55, easing: Easing.inOut(Easing.quad) }), -1, true)
      )
    } else {
      cancelAnimation(level)
      level.value = peak
    }
  }, [reduced, index, peak, level])
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: level.value }] }))
  return <Animated.View style={[{ width, height, borderRadius: width / 2, backgroundColor: color }, style]} />
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
})
