import React, { useEffect } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { motion, useTheme } from '@/theme'

const TRAVEL = 22

/** Interrupteur « disponible pour donner », en haut à droite des alertes. */
export function AvailabilitySwitch({ value, disabled, onChange }: { value: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  const { colors } = useTheme()
  const x = useSharedValue(value ? TRAVEL : 0)
  useEffect(() => {
    x.set(withTiming(value ? TRAVEL : 0, { duration: motion.fast }))
  }, [value, x])
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  return (
    <Pressable
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={value ? 'Disponible pour donner' : 'Indisponible pour donner'}
      hitSlop={8}
      style={[styles.track, { backgroundColor: value ? colors.brand : colors.lineStrong }]}
    >
      <Animated.View style={[styles.thumb, thumb]} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  track: { width: 54, height: 32, borderRadius: 16, padding: 3 },
  thumb: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', boxShadow: '0px 1px 3px rgba(0, 0, 0, 0.2)' },
})
