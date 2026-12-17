import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { Extrapolation, interpolate, interpolateColor, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

const DOT = 12

interface PaginationProps {
  progress: SharedValue<number>
  count: number
  onSelect: (index: number) => void
}

/**
 * Points ronds sur la photo : le point de l'écran affiché passe au blanc en
 * suivant le doigt. Chaque point est aussi un raccourci vers son écran.
 */
export function Pagination({ progress, count, onSelect }: PaginationProps) {
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {Array.from({ length: count }, (_, i) => (
        <Dot key={i} index={i} count={count} progress={progress} onPress={() => onSelect(i)} />
      ))}
    </View>
  )
}

function Dot({ index, count, progress, onPress }: { index: number; count: number; progress: SharedValue<number>; onPress: () => void }) {
  const style = useAnimatedStyle(() => {
    const focus = interpolate(Math.abs(progress.value - index), [0, 1], [1, 0], Extrapolation.CLAMP)
    return {
      backgroundColor: interpolateColor(focus, [0, 1], ['rgba(255,255,255,0.32)', '#FFFFFF']),
      transform: [{ scale: 0.9 + 0.1 * focus }],
    }
  })
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 14, bottom: 14, left: 5, right: 5 }}
      accessibilityRole="tab"
      accessibilityLabel={`Écran ${index + 1} sur ${count}`}
    >
      <Animated.View style={[styles.dot, style]} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
})
