import React, { memo, useEffect } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { CUTOUT_FRACTION, type Slide as SlideContent } from './content'
import { ANTON, type OnboardingLayout } from './layout'

interface SlideProps {
  slide: SlideContent
  index: number
  count: number
  progress: SharedValue<number>
  /** Entrée de l'onboarding (0 → 1). */
  intro: SharedValue<number>
  width: number
  height: number
  layout: OnboardingLayout
  /** Hauteur réservée en bas aux contrôles (pagination et bouton). */
  controlsHeight: number
  active: boolean
  /** Animations d'ambiance autorisées (après l'entrée de l'onboarding). */
  ambient: boolean
  reduceMotion: boolean
}

/** Durée du lent zoom sur la photo de l'écran actif. */
const KEN_BURNS_MS = 9000

/**
 * Parallaxe (fraction de la largeur ajoutée au déplacement de la page) :
 * la photo traîne, le titre suit à part, la phrase arrive la dernière.
 */
const PARALLAX = { photo: -0.35, title: 0.12, body: 0.28 } as const

/** Fond sous la photo, avant son chargement : le rouge sombre de l'affiche. */
export const POSTER_RED = '#4A040C'

/**
 * Une affiche : la photo plein écran, le grand titre, puis la personne
 * détourée posée par-dessus (même position, même mouvement que la photo) :
 * le titre passe derrière sa tête. En bas, la phrase sur un fondu sombre.
 */
export const Slide = memo(function Slide({
  slide,
  index,
  count,
  progress,
  intro,
  width,
  height,
  layout,
  controlsHeight,
  active,
  ambient,
  reduceMotion,
}: SlideProps) {
  const k = reduceMotion ? 0 : 1
  const zoom = useSharedValue(0)
  const live = active && ambient

  useEffect(() => {
    if (reduceMotion) return
    if (!live) {
      cancelAnimation(zoom)
      zoom.set(withTiming(0, { duration: 600 }))
      return
    }
    zoom.set(withTiming(1, { duration: KEN_BURNS_MS, easing: Easing.out(Easing.quad) }))
  }, [live, reduceMotion, zoom])

  // Photo et détourage : deux styles identiques, pour rester superposés au pixel près.
  const photoStyle = useAnimatedStyle(() => {
    const offset = Math.max(-1, Math.min(1, index - progress.value))
    const reveal = interpolate(intro.value, [0.15, 0.85], [0, 1], Extrapolation.CLAMP)
    return {
      opacity: reveal,
      transform: [{ translateX: offset * width * PARALLAX.photo * k }, { scale: 1 + (0.08 * (1 - reveal) + 0.04 * zoom.value) * k }],
    }
  })
  const cutoutStyle = useAnimatedStyle(() => {
    const offset = Math.max(-1, Math.min(1, index - progress.value))
    const reveal = interpolate(intro.value, [0.15, 0.85], [0, 1], Extrapolation.CLAMP)
    return {
      opacity: reveal,
      transform: [{ translateX: offset * width * PARALLAX.photo * k }, { scale: 1 + (0.08 * (1 - reveal) + 0.04 * zoom.value) * k }],
    }
  })

  const { fontSize, stretch } = layout.title
  const titleStyle = useAnimatedStyle(() => {
    const offset = Math.max(-1, Math.min(1, index - progress.value))
    const enter = interpolate(intro.value, [0.35, 0.8], [0, 1], Extrapolation.CLAMP)
    return {
      opacity: interpolate(Math.abs(offset), [0, 0.6], [1, 0], Extrapolation.CLAMP) * enter,
      transform: [
        { translateX: offset * width * PARALLAX.title * k },
        { translateY: (1 - enter) * 24 * k },
        { scaleY: stretch },
      ],
    }
  })
  const bodyStyle = useAnimatedStyle(() => {
    const offset = Math.max(-1, Math.min(1, index - progress.value))
    const enter = interpolate(intro.value, [0.5, 0.95], [0, 1], Extrapolation.CLAMP)
    return {
      opacity: interpolate(Math.abs(offset), [0, 0.5], [1, 0], Extrapolation.CLAMP) * enter,
      transform: [{ translateX: offset * width * PARALLAX.body * k }, { translateY: (1 - enter) * 16 * k }],
    }
  })

  // Le titre est étiré autour du centre de sa boîte : on place la boîte pour
  // que le bas des lettres (ligne de base) tombe sur `baseline`.
  const ascent = ANTON.ascent * fontSize
  const center = ((ANTON.ascent + ANTON.descent) * fontSize) / 2
  const titleTop = layout.baseline(slide.key) - center - (ascent - center) * stretch

  const { photo } = layout

  return (
    <View
      style={{ width, height, overflow: 'hidden' }}
      accessible
      accessibilityLabel={`Écran ${index + 1} sur ${count}. ${slide.title}. ${slide.body}`}
      importantForAccessibility={active ? 'yes' : 'no-hide-descendants'}
    >
      <Animated.View style={[StyleSheet.absoluteFill, photoStyle]}>
        <Image source={slide.photo} resizeMode="stretch" style={[styles.abs, photo]} />
      </Animated.View>

      <Animated.View style={[styles.title, { top: titleTop, left: layout.gutter }, titleStyle]}>
        <Text style={[styles.titleText, { fontSize }]} numberOfLines={1} allowFontScaling={false}>
          {slide.title}
        </Text>
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, cutoutStyle]} pointerEvents="none">
        <Image
          source={slide.cutout}
          resizeMode="stretch"
          style={[styles.abs, { left: photo.left, top: photo.top, width: photo.width, height: photo.height * CUTOUT_FRACTION }]}
        />
      </Animated.View>

      {/* Haut légèrement assombri (marque lisible), bas fondu au noir rouge pour la phrase. */}
      <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={`shade-${slide.key}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1A0003" stopOpacity={0.45} />
            <Stop offset="0.12" stopColor="#1A0003" stopOpacity={0} />
            <Stop offset="0.55" stopColor="#1A0003" stopOpacity={0} />
            <Stop offset="0.78" stopColor="#1A0003" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#1A0003" stopOpacity={0.9} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#shade-${slide.key})`} />
      </Svg>

      <Animated.View style={[styles.body, { left: layout.gutter, right: layout.gutter, bottom: layout.controlsBottom + controlsHeight + 28 }, bodyStyle]}>
        <Text style={[styles.bodyText, { fontSize: Math.round(Math.min(32, width * 0.074)) }]} maxFontSizeMultiplier={1.25}>
          {slide.body}
        </Text>
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  title: { position: 'absolute' },
  titleText: {
    fontFamily: 'Anton_400Regular',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  body: { position: 'absolute' },
  bodyText: {
    fontFamily: 'Lexend_600SemiBold',
    color: '#FFFFFF',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowRadius: 8,
  },
})
