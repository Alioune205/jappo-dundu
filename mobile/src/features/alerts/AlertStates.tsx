import React, { useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { editorial, fonts, motion, radius, space, useTheme } from '@/theme'

/** Écran sans contenu : un pictogramme, une phrase, au besoin une action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName
  title: string
  body: string
  action?: { label: string; onPress: () => void; loading?: boolean }
}) {
  const { colors } = useTheme()
  return (
    <Animated.View entering={FadeIn.duration(motion.slow)} style={styles.empty}>
      <View style={[styles.emptyIcon, { borderColor: colors.line, backgroundColor: colors.surface }]}>
        <Icon name={icon} size={26} color="muted" />
      </View>
      <Text variant="heading" style={styles.center}>
        {title}
      </Text>
      <Text variant="body" tone="muted" style={styles.center}>
        {body}
      </Text>
      {action ? <Button label={action.label} onPress={action.onPress} loading={action.loading} style={styles.emptyAction} /> : null}
    </Animated.View>
  )
}

/** Rien à faire : un titre calme au milieu de l'écran, au besoin une action. */
export function Quiet({ title, body, action }: { title: string; body: string; action?: { label: string; onPress: () => void } }) {
  const { colors, scheme } = useTheme()
  return (
    <Animated.View entering={FadeIn.duration(motion.slow)} style={styles.quiet}>
      <Text style={[styles.quietTitle, { color: editorial(scheme, colors).ink }]} accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body" tone="muted" style={[styles.center, styles.quietBody]}>
        {body}
      </Text>
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" style={styles.quietAction}>
          <Text variant="bodyStrong" tone="brand">
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  )
}

/** Carte fantôme pendant le premier chargement : la pile prend sa place sans saut. */
export function SkeletonDeck() {
  const { colors } = useTheme()
  const reduceMotion = useReducedMotion()
  const glow = useSharedValue(0)

  useEffect(() => {
    if (reduceMotion) return
    glow.set(withRepeat(withTiming(1, { duration: 900 }), -1, true))
    return () => cancelAnimation(glow)
  }, [glow, reduceMotion])

  const style = useAnimatedStyle(() => ({ opacity: 0.55 + glow.value * 0.35 }))
  return (
    <Animated.View style={[styles.flex, style]} accessibilityLabel="Chargement des appels">
      <View style={[styles.ghost, { backgroundColor: colors.line }]} />
      <View style={[styles.ghostButton, { backgroundColor: colors.line }]} />
    </Animated.View>
  )
}

/** Cartes fantômes pendant le premier chargement : la mise en page ne saute pas à l'arrivée des données. */
export function SkeletonList({ count = 3 }: { count?: number }) {
  const { colors } = useTheme()
  const reduceMotion = useReducedMotion()
  const glow = useSharedValue(0)

  useEffect(() => {
    if (reduceMotion) return
    glow.set(withRepeat(withTiming(1, { duration: 900 }), -1, true))
    return () => cancelAnimation(glow)
  }, [glow, reduceMotion])

  const style = useAnimatedStyle(() => ({ opacity: 0.55 + glow.value * 0.35 }))
  const block = (width: number | `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.raised }} />
  )

  return (
    <Animated.View style={[styles.skeletons, style]} accessibilityLabel="Chargement des demandes">
      {Array.from({ length: count }, (_, index) => (
        <Card key={index} style={styles.skeleton}>
          <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.raised }} />
          <View style={styles.skeletonText}>
            {block('35%', 10)}
            {block('75%', 16)}
            {block('50%', 12)}
          </View>
        </Card>
      ))}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.xxxl },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  emptyAction: { alignSelf: 'stretch', marginTop: space.lg },
  center: { textAlign: 'center' },
  quiet: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingBottom: space.xxl },
  quietTitle: { fontFamily: fonts.serif, fontSize: 36, lineHeight: 42, letterSpacing: -0.6, textAlign: 'center' },
  quietBody: { maxWidth: 300 },
  quietAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.lg },
  flex: { flex: 1 },
  ghost: { flex: 1, borderRadius: 32 },
  ghostButton: { height: 62, borderRadius: 31, marginTop: 20 },
  skeletons: { gap: space.md },
  skeleton: { flexDirection: 'row', gap: space.md },
  skeletonText: { flex: 1, gap: space.sm, justifyContent: 'center' },
})
