import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as Haptics from 'expo-haptics'
import Svg, { Path } from 'react-native-svg'
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useOnboarding } from '@/context/OnboardingContext'
import { motion } from '@/theme'
import { SLIDES } from './content'
import { CONTROLS_HEIGHT, Controls } from './Controls'
import { onboardingLayout } from './layout'
import { POSTER_RED, Slide } from './Slide'

const COUNT = SLIDES.length
const LAST = COUNT - 1

/**
 * Onboarding du premier lancement : trois affiches plein écran (l'appel, le
 * don, le merci), puis l'inscription.
 *
 * Tout le mouvement dérive de `progress` (position du défilement, sur le
 * thread UI). L'état React ne change qu'au passage d'un écran à l'autre
 * (`active`) : trois rendus pour tout le parcours, pas un par image.
 */
export function OnboardingScreen() {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion()
  const router = useRouter()
  const { complete } = useOnboarding()
  const layout = onboardingLayout(width, height, insets)

  const scrollRef = useRef<Animated.ScrollView>(null)
  const progress = useSharedValue(0)
  const intro = useSharedValue(reduceMotion ? 1 : 0)
  const leave = useSharedValue(0)
  const [active, setActive] = useState(0)
  const [introDone, setIntroDone] = useState(reduceMotion)
  const leaving = useRef(false)

  // Entrée : le logo du splash vient de se poser sur la marque, l'affiche se construit.
  useEffect(() => {
    if (reduceMotion) return
    intro.set(withDelay(
      120,
      withTiming(1, { duration: 1000, easing: motion.easeOut }, (finished) => {
        if (finished) scheduleOnRN(setIntroDone, true)
      })
    ))
  }, [intro, reduceMotion])

  const onScroll = useAnimatedScrollHandler((event) => {
    progress.value = event.contentOffset.x / width
  })

  // Changement d'écran : seul passage par le thread JS (retour haptique, lecteur d'écran).
  useAnimatedReaction(
    () => Math.round(progress.value),
    (current, previous) => {
      if (previous !== null && current !== previous) scheduleOnRN(setActive, current)
    }
  )
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    Haptics.selectionAsync()
    AccessibilityInfo.announceForAccessibility(`Écran ${active + 1} sur ${COUNT} : ${SLIDES[active].title}. ${SLIDES[active].body}`)
  }, [active])

  const goTo = useCallback(
    (index: number) => {
      scrollRef.current?.scrollTo({ x: Math.max(0, Math.min(LAST, index)) * width, animated: !reduceMotion })
    },
    [reduceMotion, width]
  )

  // « Commencer » : l'affiche s'efface, l'inscription prend la place.
  const finish = useCallback(() => {
    if (leaving.current) return
    leaving.current = true
    complete()
    const navigate = () => router.replace('/register')
    if (reduceMotion) return navigate()
    leave.set(withTiming(1, { duration: motion.base, easing: motion.easeInOut }, (finished) => {
      if (finished) scheduleOnRN(navigate)
    }))
  }, [complete, leave, reduceMotion, router])

  // La marque n'apparaît qu'à l'atterrissage du logo du splash (vol de 620 ms ≈ intro 0,5) :
  // jamais deux logos à l'écran. Le nom arrive juste après.
  const markStyle = useAnimatedStyle(() => ({ opacity: interpolate(intro.value, [0.45, 0.55], [0, 1], Extrapolation.CLAMP) }))
  const brandTextStyle = useAnimatedStyle(() => ({
    opacity: interpolate(intro.value, [0.5, 0.8], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: interpolate(intro.value, [0.5, 0.8], [-8, 0], Extrapolation.CLAMP) }],
  }))
  const contentStyle = useAnimatedStyle(() => ({ opacity: 1 - leave.value }))
  const controlsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(intro.value, [0.6, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(intro.value, [0.6, 1], [12, 0], Extrapolation.CLAMP) }],
  }))

  return (
    <View style={styles.screen}>
      {/* Heure et batterie en blanc sur la photo. */}
      <StatusBar style="light" />
      <Animated.View style={[styles.fill, contentStyle]}>
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          accessibilityRole="adjustable"
        >
          {SLIDES.map((slide, index) => (
            <Slide
              key={slide.key}
              slide={slide}
              index={index}
              count={COUNT}
              progress={progress}
              intro={intro}
              width={width}
              height={height}
              layout={layout}
              controlsHeight={CONTROLS_HEIGHT}
              active={active === index}
              ambient={introDone}
              reduceMotion={reduceMotion}
            />
          ))}
        </Animated.ScrollView>

        <View style={[styles.brand, { top: layout.mark.centerY - 15, left: layout.gutter }]} pointerEvents="none">
          <Animated.View style={markStyle}>
            <Svg width={layout.mark.size} height={layout.mark.size} viewBox="0 0 24 24" accessibilityLabel="Jappo Dundu">
              <Path d="M12 1.6c-.3 0-.6.2-.8.5C8.6 6 4.8 11.1 4.8 15.2a7.2 7.2 0 0 0 14.4 0c0-4.1-3.8-9.2-6.4-13.1-.2-.3-.5-.5-.8-.5z" fill="#E3141E" />
            </Svg>
          </Animated.View>
          <Animated.View style={brandTextStyle}>
            <Text style={styles.brandText} allowFontScaling={false}>
              Jappo Dundu
            </Text>
          </Animated.View>
        </View>

        <Animated.View style={[styles.controls, { left: layout.gutter, right: layout.gutter, bottom: layout.controlsBottom }, controlsStyle]}>
          <Controls
            progress={progress}
            count={COUNT}
            isLast={active === LAST}
            onNext={() => goTo(active + 1)}
            onSelect={goTo}
            onStart={finish}
          />
        </Animated.View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: POSTER_RED },
  fill: { flex: 1 },
  brand: { position: 'absolute', height: 30, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandText: {
    fontFamily: 'Lexend_600SemiBold',
    fontSize: 21,
    color: '#FFFFFF',
    letterSpacing: -0.3,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowRadius: 6,
  },
  controls: { position: 'absolute' },
})
