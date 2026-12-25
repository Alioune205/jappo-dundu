/**
 * Animation d'entrée : le logo se construit sous les yeux du donneur, puis
 * rejoint sa place sur l'écran qui s'ouvre — une seule image continue.
 *
 * - Le scénario et ses instants sont dans timeline.ts. Seules la position,
 *   l'échelle et l'opacité bougent (thread UI) : fluide même sur un téléphone
 *   modeste.
 * - L'application se monte dessous une fois le logo formé (`onSettled`) : ses
 *   propres animations d'arrivée se voient. Si la session n'est pas encore
 *   relue, le cœur bat en attendant.
 * - Toucher l'écran passe l'animation. Ouverture par une notification (urgence)
 *   ou animations limitées par le téléphone : version courte.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Image, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { editorial, useTheme } from '@/theme'
import { type Piece, PIECES, PULSE_X, PULSE_Y, SOURCES } from './pieces'
import { landing, type Landing } from './landing'
import {
  BEAT,
  BEAT_RING_MS,
  beatScale,
  dropAt,
  END,
  glide,
  handAt,
  IMPACT,
  LEAVE,
  letterAt,
  mottoAt,
  personAt,
  pulseAt,
  rippleAt,
  seg,
  splashAt,
  SPLASHES,
  tick,
} from './timeline'

/** Hauteur de la goutte sur l'écran de démarrage natif : la moitié de `imageWidth` (app.json). */
const SPLASH_DROP = 70
/** Les pièces sont locales : au-delà, on part sans attendre leur décodage. */
const LOAD_MS = 900
/** Le logo formé reste un instant : le temps que l'application se monte dessous. */
const HOLD_MS = 180
/** Animation passée ou version courte : les pièces se rejoignent d'un trait. */
const SHORT_MS = 320

const NAME = [
  { word: 'Jappo', from: 0 },
  { word: 'Dundu', from: 5 },
]
const MOTTO = ['CONNECTER', 'SAUVER', 'VIVRE']
const RIPPLES = [
  { start: IMPACT, size: 1, opacity: 0.8 },
  { start: IMPACT + 170, size: 0.76, opacity: 0.65 },
  { start: IMPACT + 360, size: 0.52, opacity: 0.5 },
]
/** L'eau est vue de biais : les ondes sont des ellipses. */
const TILT = 0.3

interface EntranceProps {
  /** Écran ouvert dessous (null : pas encore monté). */
  pathname: string | null
  /** Version courte : application ouverte par une notification. */
  short?: boolean
  /** Première image prête : l'écran de démarrage natif peut disparaître. */
  onReady: () => void
  /** Logo formé : l'application peut se monter dessous. */
  onSettled: () => void
  onDone: () => void
}

export function Entrance({ pathname, short = false, onReady, onSettled, onDone }: EntranceProps) {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const { colors, scheme } = useTheme()
  const { paper, ink } = editorial(scheme, colors)
  const reduced = useReducedMotion()
  const falling = Platform.OS === 'web'

  const size = Math.round(Math.min(236, width * 0.58, height * 0.34))
  const centerY = height * 0.42
  const t = useSharedValue(0)
  /** Battements d'attente, une fois le logo formé. */
  const idle = useSharedValue(0)
  /** Départ vers l'écran ouvert, de 0 à 1. */
  const leave = useSharedValue(0)
  const out = useDerivedValue(() => glide(leave.get()))
  /** Vitesse de l'horloge : 1, ou plus si l'animation est passée. */
  const pace = useSharedValue(1)
  const leaving = useSharedValue(false)
  const [started, setStarted] = useState(false)
  const [settled, setSettled] = useState(false)
  const loaded = useRef(0)
  const start = useCallback(() => setStarted(true), [])

  useEffect(() => {
    const timer = setTimeout(start, LOAD_MS)
    return () => clearTimeout(timer)
  }, [start])

  const brief = short || reduced
  // Une seule horloge pour le logo qui se forme puis s'envole.
  const clock = useFrameCallback(({ timeSincePreviousFrame }) => {
    const step = tick(timeSincePreviousFrame)
    if (t.get() < END) {
      t.set(Math.min(END, t.get() + step * pace.get()))
      if (t.get() >= END) scheduleOnRN(setSettled, true)
    } else if (leaving.get()) {
      leave.set(Math.min(1, leave.get() + step / (reduced ? 240 : LEAVE)))
      if (leave.get() >= 1) {
        leaving.set(false)
        scheduleOnRN(onDone)
      }
    }
  }, false)
  useEffect(() => {
    if (!started) return
    onReady()
    pace.set(brief ? END / SHORT_MS : 1)
    clock.setActive(true)
    return () => clock.setActive(false)
  }, [started, brief, onReady, pace, clock])

  const skip = () => {
    if (started && !settled) pace.set(END / SHORT_MS)
  }

  useEffect(() => {
    if (!settled) return
    onSettled()
    if (!reduced) idle.set(withRepeat(withDelay(900, withSequence(withTiming(520, { duration: 520, easing: Easing.linear }), withTiming(0, { duration: 0 }))), -1, false))
    return () => cancelAnimation(idle)
  }, [settled, onSettled, reduced, idle])

  // Écran connu : le logo part le rejoindre.
  const open = settled && pathname !== null
  const [target, setTarget] = useState<Landing | null>(null)
  useEffect(() => {
    if (!open || target) return
    // L'aiguillage (« / ») redirige aussitôt ; s'il tarde, simple fondu.
    const timer = setTimeout(() => setTarget(landing(pathname, width, height, insets)), pathname === '/' ? 1200 : HOLD_MS)
    return () => clearTimeout(timer)
  }, [open, target, pathname, insets, width, height])
  useEffect(() => {
    if (!target) return
    cancelAnimation(idle)
    idle.set(withTiming(0, { duration: 80 }))
    leaving.set(true)
  }, [target, idle, leaving])

  // Au bout des doigts : l'impact de la goutte, puis les deux temps du cœur.
  useAnimatedReaction(
    () => (t.get() >= BEAT + 250 ? 3 : t.get() >= BEAT ? 2 : t.get() >= IMPACT ? 1 : 0),
    (step, previous) => {
      if (!brief && previous !== null && step > previous) scheduleOnRN(tap)
    }
  )

  const drop = PIECES.drop
  const dropHeight = drop.height * size
  /** Du centre de l'écran (point d'impact) à la place de la goutte dans le logo. */
  const climb = height / 2 - (centerY - size / 2 + (drop.y + drop.height / 2) * size)
  const above = height / 2 + dropHeight
  const bigger = SPLASH_DROP / dropHeight
  const flies = target !== null && target.piece !== 'none' && !reduced
  const alone = target?.piece === 'drop' && flies
  const to = target?.mark
  const melts = target?.melts === true

  const dropTo = alone && to ? { x: to.centerX - width / 2 - (drop.x + drop.width / 2 - 0.5) * size, y: to.centerY - (height / 2 - climb), scale: to.size / dropHeight } : null
  const markTo = flies && !alone && to ? { x: to.centerX - width / 2, y: to.centerY - centerY, scale: to.size / size } : null

  const backdropStyle = useAnimatedStyle(() => ({ opacity: interpolate(out.get(), flies ? [0.9, 0.998] : [0.1, 0.9], [1, 0], 'clamp') }))
  const markStyle = useAnimatedStyle(() => {
    const k = out.get()
    const beat = beatScale(t.get() - BEAT) * beatScale(idle.get())
    if (!markTo) return { opacity: alone ? 1 : 1 - k, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: beat * (alone ? 1 : 1 + 0.05 * k) }] }
    return { opacity: 1, transform: [{ translateX: markTo.x * k }, { translateY: markTo.y * k }, { scale: beat * (1 + (markTo.scale - 1) * k) }] }
  })
  const dropStyle = useAnimatedStyle(() => {
    const d = dropAt(t.get(), falling)
    const k = dropTo ? out.get() : 0
    const grow = bigger + (1 - bigger) * d.rise
    // Écrasée, la goutte reste posée sur sa base.
    const seat = (dropHeight * grow * (1 - d.scaleY)) / 2
    const y = climb * (1 - d.rise) - above * (1 - d.fall) - 26 * d.wind + seat
    const scale = dropTo ? 1 + (dropTo.scale - 1) * k : 1
    return {
      opacity: melts ? 1 - seg(k, 0.975, 1) : 1,
      transform: [
        { translateX: dropTo ? dropTo.x * k : 0 },
        { translateY: y + (dropTo ? dropTo.y * k : 0) },
        { scaleX: grow * d.scaleX * scale },
        { scaleY: grow * d.scaleY * scale },
      ],
    }
  })
  /** Reste du logo quand la goutte part seule. */
  const restStyle = useAnimatedStyle(() => ({ opacity: alone ? 1 - seg(out.get(), 0, 0.45) : 1 }))
  const leftStyle = useAnimatedStyle(() => {
    const { place, opacity } = personAt(t.get(), 0)
    return { opacity, transform: [{ translateX: -0.2 * size * (1 - place) }, { rotate: `${-44 * (1 - place)}deg` }] }
  })
  const rightStyle = useAnimatedStyle(() => {
    const { place, opacity } = personAt(t.get(), 70)
    return { opacity, transform: [{ translateX: 0.2 * size * (1 - place) }, { rotate: `${44 * (1 - place)}deg` }] }
  })
  const handStyle = useAnimatedStyle(() => {
    const { place, opacity } = handAt(t.get())
    return { opacity, transform: [{ translateY: 0.26 * size * (1 - place) }, { rotate: `${10 * (1 - place)}deg` }] }
  })
  const pulse = PIECES.pulse
  const pulseWidth = pulse.width * size
  // Le trait se découvre : la fenêtre glisse, l'image reste en place.
  const pulseClip = useAnimatedStyle(() => ({ transform: [{ translateX: pulseWidth * (pulseAt(t.get()) - 1) }] }))
  const pulseImage = useAnimatedStyle(() => ({ transform: [{ translateX: pulseWidth * (1 - pulseAt(t.get())) }] }))
  const tipStyle = useAnimatedStyle(() => {
    const k = pulseAt(t.get())
    const x = pulse.x + pulse.width * k
    return {
      opacity: Math.min(1, k * 12) * (1 - seg(k, 0.9, 1)),
      transform: [{ translateX: x * size - TIP / 2 }, { translateY: interpolate(x, PULSE_X, PULSE_Y, 'clamp') * size - TIP / 2 }],
    }
  })
  const wordsStyle = useAnimatedStyle(() => {
    const k = seg(out.get(), 0, 0.38)
    return { opacity: 1 - k, transform: [{ translateY: -10 * k }] }
  })

  const water = Math.min(width * 1.25, 640)
  /** La surface de l'eau : le bas de la goutte à l'impact. */
  const surface = height / 2 + SPLASH_DROP / 2
  const layer = [styles.layer, { width: size, height: size }]
  const onLoad = () => {
    loaded.current += 1
    if (loaded.current >= Object.keys(PIECES).length) start()
  }
  const piece = (name: Piece) => <PieceImage name={name} size={size} scheme={scheme} onLoad={onLoad} />

  return (
    <Pressable
      style={[StyleSheet.absoluteFill, { pointerEvents: target ? 'none' : 'auto' }]}
      onPress={skip}
      accessibilityRole="image"
      accessibilityLabel="Jappo Dundu"
      testID="entrance"
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: paper }, backdropStyle]} />

      {/* Rien ne se voit avant que toutes les pièces soient prêtes. */}
      <View style={[StyleSheet.absoluteFill, { opacity: started ? 1 : 0 }]}>
        {brief ? null : (
          <Animated.View style={[StyleSheet.absoluteFill, restStyle]}>
            {RIPPLES.map((ripple) => (
              <Ripple key={ripple.start} t={t} start={ripple.start} duration={1500} size={water * ripple.size} centerX={width / 2} centerY={surface} opacity={ripple.opacity} color={colors.brand} tilt={TILT} />
            ))}
            {SPLASHES.map((_, i) => (
              <Splash key={i} t={t} index={i} left={width / 2} top={surface} color={colors.brand} />
            ))}
            <Ripple t={t} start={BEAT} duration={BEAT_RING_MS} size={size * 2} centerX={width / 2} centerY={centerY} opacity={0.6} color={colors.brand} from={0.5} />
          </Animated.View>
        )}

        <Animated.View style={[styles.mark, { width: size, height: size, left: (width - size) / 2, top: centerY - size / 2 }, markStyle]}>
          <Animated.View style={[layer, restStyle]}>
            <Animated.View style={[layer, styles.hinge, leftStyle]}>{piece('left')}</Animated.View>
            <Animated.View style={[layer, styles.hinge, rightStyle]}>{piece('right')}</Animated.View>
            <Animated.View style={[layer, handStyle]}>{piece('hand')}</Animated.View>
            <Animated.View style={[styles.clip, { left: pulse.x * size, top: pulse.y * size, width: pulseWidth, height: pulse.height * size }, pulseClip]}>
              <Animated.View style={pulseImage}>
                <Image source={SOURCES[scheme].pulse} onLoad={onLoad} style={{ width: pulseWidth, height: pulse.height * size }} resizeMode="stretch" />
              </Animated.View>
            </Animated.View>
            <Animated.View style={[styles.tip, { backgroundColor: colors.brand }, tipStyle]} />
          </Animated.View>
          <Animated.View
            style={[styles.layer, { left: drop.x * size, top: drop.y * size, width: drop.width * size, height: dropHeight }, dropStyle]}
          >
            <Image source={SOURCES[scheme].drop} onLoad={onLoad} style={{ width: drop.width * size, height: dropHeight }} resizeMode="stretch" />
          </Animated.View>
        </Animated.View>

        <Animated.View style={[styles.words, { top: centerY + size / 2 + 22 }, wordsStyle]}>
          <View style={styles.name}>
            {NAME.map(({ word, from }) => (
              <View key={word} style={styles.word}>
                {[...word].map((letter, i) => (
                  <Letter key={i} t={t} index={from + i} letter={letter} fontSize={size * 0.19} color={from ? colors.brand : ink} />
                ))}
              </View>
            ))}
          </View>
          <View style={styles.motto}>
            {MOTTO.map((word, i) => (
              <Motto key={word} t={t} index={i} word={word} color={ink} dot={colors.brand} />
            ))}
          </View>
        </Animated.View>
      </View>
    </Pressable>
  )
}

function tap() {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
}

function PieceImage({ name, size, scheme, onLoad }: { name: Piece; size: number; scheme: 'light' | 'dark'; onLoad: () => void }) {
  const { x, y, width, height } = PIECES[name]
  return (
    <Image
      source={SOURCES[scheme][name]}
      onLoad={onLoad}
      style={{ position: 'absolute', left: x * size, top: y * size, width: width * size, height: height * size }}
      resizeMode="stretch"
    />
  )
}

interface RippleProps {
  t: SharedValue<number>
  start: number
  duration: number
  size: number
  centerX: number
  centerY: number
  opacity: number
  color: string
  tilt?: number
  /** Échelle de départ. */
  from?: number
}

function Ripple({ t, start, duration, size, centerX, centerY, opacity, color, tilt = 1, from = 0.04 }: RippleProps) {
  const style = useAnimatedStyle(() => {
    const wave = rippleAt(t.get(), start, duration, from)
    return { opacity: opacity * wave.opacity, transform: [{ scaleX: wave.scale }, { scaleY: wave.scale * tilt }] }
  })
  return (
    <Animated.View
      style={[styles.ripple, { width: size, height: size, borderRadius: size / 2, left: centerX - size / 2, top: centerY - size / 2, borderColor: color }, style]}
    >
      <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: color, opacity: 0.07 }]} />
    </Animated.View>
  )
}

function Splash({ t, index, left, top, color }: { t: SharedValue<number>; index: number; left: number; top: number; color: string }) {
  const side = SPLASHES[index].size
  const style = useAnimatedStyle(() => {
    const { x, y, opacity } = splashAt(t.get(), index)
    return { opacity, transform: [{ translateX: x }, { translateY: y }] }
  })
  return <Animated.View style={[styles.layer, { left: left - side / 2, top: top - side / 2, width: side, height: side, borderRadius: side / 2, backgroundColor: color }, style]} />
}

function Letter({ t, index, letter, fontSize, color }: { t: SharedValue<number>; index: number; letter: string; fontSize: number; color: string }) {
  const lineHeight = fontSize * 1.36
  const style = useAnimatedStyle(() => {
    const k = letterAt(t.get(), index)
    return { opacity: Math.min(1, k * 2), transform: [{ translateY: lineHeight * (1 - k) }] }
  })
  return (
    <Animated.View style={style}>
      <Text allowFontScaling={false} style={[styles.letter, { fontSize, lineHeight, color }]}>
        {letter}
      </Text>
    </Animated.View>
  )
}

function Motto({ t, index, word, color, dot }: { t: SharedValue<number>; index: number; word: string; color: string; dot: string }) {
  const style = useAnimatedStyle(() => {
    const k = mottoAt(t.get(), index)
    return { opacity: k, transform: [{ translateY: 8 * (1 - k) }] }
  })
  return (
    <Animated.View style={[styles.mottoWord, style]}>
      {index > 0 ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text allowFontScaling={false} style={[styles.mottoText, { color }]}>
        {word}
      </Text>
    </Animated.View>
  )
}

const TIP = 9

const styles = StyleSheet.create({
  mark: { position: 'absolute' },
  layer: { position: 'absolute' },
  /** Les deux personnes pivotent autour de la pointe du cœur. */
  hinge: { transformOrigin: '50% 88%' },
  clip: { position: 'absolute', overflow: 'hidden' },
  tip: { position: 'absolute', left: 0, top: 0, width: TIP, height: TIP, borderRadius: TIP / 2 },
  ripple: { position: 'absolute', borderWidth: 2 },
  words: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 10 },
  name: { flexDirection: 'row', gap: 9 },
  word: { flexDirection: 'row', overflow: 'hidden' },
  letter: { fontFamily: 'Lexend_600SemiBold', letterSpacing: -0.4 },
  motto: { flexDirection: 'row', gap: 8 },
  mottoWord: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mottoText: { fontFamily: 'Lexend_500Medium', fontSize: 10.5, lineHeight: 16, letterSpacing: 2.2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
})
