/**
 * L'écoute du donneur, dans la barre de l'assistant : une onde pleine et souple
 * qui suit le volume réel de sa voix (posée quand il se tait, ample quand il
 * parle), et un halo autour du bouton d'envoi qui respire avec elle.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useEffect, useId, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import type { AudioRecorder } from 'expo-audio'
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { Text } from '@/components/ui/Text'
import { motion, space, useTheme } from '@/theme'

/** Volume lu environ onze fois par seconde, puis adouci : l'onde reste fluide. */
const READ_MS = 90
/** Voix absente et voix bien présente, en décibels. */
const QUIET_DB = -48
const LOUD_DB = -14
/** Volume inconnu (appareil qui ne le donne pas) : une onde moyenne. */
const UNKNOWN = 0.4

/** Volume du micro (décibels) ramené entre 0 (silence) et 1 (voix forte). */
export function voiceLevel(metering: number | undefined): number {
  if (metering === undefined || Number.isNaN(metering)) return UNKNOWN
  return Math.min(1, Math.max(0, (metering - QUIET_DB) / (LOUD_DB - QUIET_DB)))
}

/** Volume de la voix pendant l'écoute ; retombe à zéro ensuite. */
export function useVoiceLevel(recorder: AudioRecorder, active: boolean): SharedValue<number> {
  const level = useSharedValue(0)
  useEffect(() => {
    if (!active) return
    const read = () => {
      let next = UNKNOWN
      try {
        next = voiceLevel(recorder.getStatus().metering)
      } catch {
        // Enregistreur en cours d'arrêt : l'onde garde une hauteur moyenne.
      }
      // Suit la voix, ce n'est pas une décoration : reste actif si les animations sont limitées.
      level.set(withTiming(next, { duration: READ_MS * 2, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never }))
    }
    read()
    const timer = setInterval(read, READ_MS)
    return () => {
      clearInterval(timer)
      level.set(withTiming(0, { duration: motion.base }))
    }
  }, [active, recorder, level])
  return level
}

/** Durée écoulée et onde de la voix, à la place du champ pour écrire. */
export function Listening({ level, maxMs }: { level: SharedValue<number>; maxMs: number }) {
  const { colors } = useTheme()
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const since = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 250)
    return () => clearInterval(timer)
  }, [])
  const left = Math.max(0, Math.round(maxMs / 1000) - seconds)
  const ending = left <= ENDING_S
  return (
    <Animated.View
      entering={FadeIn.duration(motion.base)}
      style={styles.row}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text variant="bodyStrong" tone={ending ? 'brand' : undefined} style={styles.time}>
        {/* Sur la fin, le compteur dit ce qui reste avant l'envoi automatique. */}
        {ending ? `−${left} s` : `0:${String(seconds).padStart(2, '0')}`}
      </Text>
      <Wave level={level} color={colors.brand} paper={colors.surface} />
    </Animated.View>
  )
}

const ENDING_S = 5
const TILE = 180
const TILES = 4
const HEIGHT = 38

/**
 * Silhouette d'une voix : des fuseaux lisses de tailles inégales. Le motif se
 * raccorde à lui-même tous les TILE points, pour défiler sans couture.
 */
function silhouette(lobes: number, phase: number): string {
  const top: string[] = []
  const bottom: string[] = []
  for (let x = 0; x <= TILE * TILES; x += 3) {
    const u = x / TILE
    const lobe = Math.abs(Math.sin(Math.PI * lobes * u)) ** 1.4
    const swell = 0.62 + 0.38 * Math.sin(2 * Math.PI * u + phase)
    const half = (HEIGHT / 2) * lobe * swell
    top.push(`${x} ${(HEIGHT / 2 - half).toFixed(2)}`)
    bottom.unshift(`${x} ${(HEIGHT / 2 + half).toFixed(2)}`)
  }
  return `M${top.join('L')}L${bottom.join('L')}Z`
}

/** Trois voiles superposés, à des allures différentes : l'onde paraît vivante, jamais mécanique. */
const VEILS = [
  { path: silhouette(2, 2.2), opacity: 0.16, ms: 5200, gain: 1, back: true },
  { path: silhouette(3, 0.9), opacity: 0.3, ms: 3600, gain: 0.86, back: false },
  { path: silhouette(4, 0), opacity: 1, ms: 2600, gain: 0.62, back: false },
]

function Wave({ level, color, paper }: { level: SharedValue<number>; color: string; paper: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <View style={styles.wave}>
      <View style={[styles.line, { backgroundColor: color }]} />
      {VEILS.map((veil) => (
        <Veil key={veil.ms} {...veil} level={level} color={color} />
      ))}
      {/* L'onde naît et s'efface dans la barre, sans bord coupé. */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 10">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={paper} stopOpacity={1} />
            <Stop offset="0.22" stopColor={paper} stopOpacity={0} />
            <Stop offset="0.78" stopColor={paper} stopOpacity={0} />
            <Stop offset="1" stopColor={paper} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="10" fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}

interface VeilProps {
  path: string
  opacity: number
  ms: number
  gain: number
  back: boolean
  level: SharedValue<number>
  color: string
}

function Veil({ path, opacity, ms, gain, back, level, color }: VeilProps) {
  const reduced = useReducedMotion()
  const slide = useSharedValue(0)
  useEffect(() => {
    if (!reduced) slide.set(withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1, false))
    return () => cancelAnimation(slide)
  }, [reduced, slide, ms])
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: -TILE * (back ? 1 - slide.get() : slide.get()) },
      { scaleY: gain * (0.18 + 0.82 * level.get()) },
    ],
  }))
  return (
    <Animated.View style={[styles.veil, { opacity }, style]}>
      <Svg width={TILE * TILES} height={HEIGHT}>
        <Path d={path} fill={color} />
      </Svg>
    </Animated.View>
  )
}

/** Halo autour du bouton d'envoi : s'élargit avec la voix. */
export function VoiceHalo({ level, color, size }: { level: SharedValue<number>; color: string; size: number }) {
  const style = useAnimatedStyle(() => ({
    opacity: 0.12 + 0.14 * level.get(),
    transform: [{ scale: 1.06 + 0.3 * level.get() }],
  }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.halo, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]}
    />
  )
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  time: { minWidth: 40, fontVariant: ['tabular-nums'] },
  wave: { flex: 1, height: HEIGHT, overflow: 'hidden', justifyContent: 'center' },
  line: { position: 'absolute', left: 0, right: 0, height: 1.5, opacity: 0.35 },
  veil: { position: 'absolute', left: 0, top: 0, width: TILE * TILES, height: HEIGHT },
  halo: { position: 'absolute' },
})
