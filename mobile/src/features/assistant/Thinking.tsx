import React, { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { motion, space, useTheme } from '@/theme'

const SIZE = 44
const CYCLE_MS = 2200
/** Au-delà, l'attente se dit : le donneur sait que sa question n'est pas perdue. */
const SLOW_MS = 5000

/** L'assistant cherche : une goutte tombe, deux ondes s'élargissent doucement. */
export function Thinking({ french }: { french: boolean }) {
  const { colors } = useTheme()
  const reduced = useReducedMotion()
  const progress = useSharedValue(0)
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (!reduced) progress.set(withRepeat(withTiming(1, { duration: CYCLE_MS, easing: Easing.linear }), -1, false))
    return () => cancelAnimation(progress)
  }, [reduced, progress])

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [])

  const drop = useAnimatedStyle(() => {
    const wave = Math.sin(progress.get() * Math.PI * 2)
    return { transform: [{ translateY: -1.5 * wave }, { scale: 1 + 0.05 * wave }] }
  })
  const wait = slow ? 'Encore un petit instant…' : 'Je cherche la réponse…'

  return (
    <Animated.View entering={FadeIn.duration(motion.base)} style={styles.row} accessibilityLiveRegion="polite">
      <View style={styles.mark}>
        {reduced ? null : (
          <>
            <Ripple progress={progress} offset={0} color={colors.brand} />
            <Ripple progress={progress} offset={0.5} color={colors.brand} />
          </>
        )}
        <Animated.View style={drop}>
          <Icon name="drop" size={22} color="brand" strokeWidth={2} />
        </Animated.View>
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong" tone="muted">
          {french ? wait : 'Xaaral tuuti…'}
        </Text>
        {french ? null : (
          <Text variant="caption" tone="subtle">
            {wait}
          </Text>
        )}
      </View>
    </Animated.View>
  )
}

function Ripple({ progress, offset, color }: { progress: SharedValue<number>; offset: number; color: string }) {
  const style = useAnimatedStyle(() => {
    const t = (progress.get() + offset) % 1
    return { opacity: 0.35 * (1 - t) * Math.min(1, t * 6), transform: [{ scale: 0.55 + 0.65 * t }] }
  })
  return <Animated.View style={[styles.ripple, { borderColor: color }, style]} />
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
  mark: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  ripple: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 1.5 },
})
