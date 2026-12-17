import React, { useEffect } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { motion } from '@/theme'
import { ACCOUNT, LEXEND, titleTop, type HeroLayout } from './theme'

const PHOTO = require('../../../../assets/auth/hero.webp')
const CUTOUT = require('../../../../assets/auth/hero-cutout.webp')

interface AccountHeroProps {
  layout: HeroLayout
  width: number
  /** Les deux lignes du grand titre (« MON », « COMPTE »). */
  lines: [string, string]
  onBack?: () => void
  onHelp: () => void
}

/**
 * Affiche du haut : fond rouge, photo, grand titre en Anton qui passe
 * derrière la personne (photo, puis titre, puis la personne détourée posée
 * exactement sur la photo), barre retour · marque · aide.
 *
 * À l'arrivée, la photo se pose (léger dézoom) et le titre glisse de la
 * gauche pour venir se cacher derrière la personne.
 */
export function AccountHero({ layout, width, lines, onBack, onHelp }: AccountHeroProps) {
  const reduceMotion = useReducedMotion()
  const photoIn = useSharedValue(reduceMotion ? 1 : 0)
  const titleIn = useSharedValue(reduceMotion ? 1 : 0)
  const barIn = useSharedValue(reduceMotion ? 1 : 0)

  useEffect(() => {
    if (reduceMotion) return
    photoIn.set(withTiming(1, { duration: 1100, easing: motion.easeOut }))
    titleIn.set(withDelay(180, withTiming(1, { duration: 900, easing: motion.easeOut })))
    barIn.set(withDelay(120, withTiming(1, { duration: 600, easing: motion.easeOut })))
  }, [reduceMotion, photoIn, titleIn, barIn])

  // Photo et personne détourée : exactement le même mouvement, sinon la découpe se verrait.
  const photoStyle = useAnimatedStyle(() => ({
    opacity: 0.2 + 0.8 * photoIn.value,
    transform: [{ scale: 1.07 - 0.07 * photoIn.value }],
  }))
  const barStyle = useAnimatedStyle(() => ({ opacity: barIn.value, transform: [{ translateY: -8 * (1 - barIn.value) }] }))

  const { image } = layout
  return (
    <View style={[styles.hero, { height: layout.height + 40 }]}>
      <Svg style={StyleSheet.absoluteFill} width={width} height={layout.height + 40}>
        <Defs>
          <LinearGradient id="heroBg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={ACCOUNT.heroTop} />
            <Stop offset="1" stopColor={ACCOUNT.heroBottom} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#heroBg)" />
      </Svg>

      <Animated.View style={[styles.layer, { left: image.left, top: image.top, width: image.width, height: image.height }, photoStyle]}>
        <Image source={PHOTO} style={styles.fill} resizeMode="stretch" accessibilityIgnoresInvertColors />
      </Animated.View>

      <View style={StyleSheet.absoluteFill} accessible accessibilityRole="header" accessibilityLabel={lines.join(' ').toLowerCase()}>
        {lines.map((line, i) => (
          <TitleLine key={line + i} text={line} index={i} progress={titleIn} layout={layout} />
        ))}
      </View>

      <Animated.View
        pointerEvents="none"
        style={[styles.layer, { left: image.left, top: image.top, width: image.width, height: image.height }, photoStyle]}
      >
        <Image source={CUTOUT} style={styles.fill} resizeMode="stretch" accessibilityIgnoresInvertColors />
      </Animated.View>

      {/* Voile sombre en haut : la barre reste lisible sur le foulard. */}
      <Svg pointerEvents="none" style={[styles.topShade, { height: layout.barCenter + 48 }]} width={width} height={layout.barCenter + 48}>
        <Defs>
          <LinearGradient id="topShade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#2A0005" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#2A0005" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#topShade)" />
      </Svg>

      <Animated.View style={[styles.bar, { top: layout.barCenter - 24 }, barStyle]}>
        {onBack ? (
          <RoundButton label="Retour" onPress={onBack}>
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Path d="M19 12H5M11 6l-6 6 6 6" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </RoundButton>
        ) : (
          <View style={styles.round} />
        )}
        <View style={styles.brand} accessible accessibilityLabel="Jappo Dundu">
          <BrandDrop />
          <Text style={styles.brandName} allowFontScaling={false}>
            Jappo Dundu
          </Text>
        </View>
        <RoundButton label="Aide" onPress={onHelp}>
          <Text style={styles.help} allowFontScaling={false}>
            ?
          </Text>
        </RoundButton>
      </Animated.View>
    </View>
  )
}

function TitleLine({ text, index, progress, layout }: { text: string; index: number; progress: SharedValue<number>; layout: HeroLayout }) {
  const { fontSize, stretch, left, baselines } = layout.title
  const top = titleTop(baselines[index], fontSize, stretch)
  // Deuxième ligne un peu en retard : le titre se range ligne après ligne.
  const style = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, progress.value * 1.15 - index * 0.15))
    return { opacity: p, transform: [{ translateX: -36 * (1 - p) }, { scaleY: stretch }] }
  })
  return (
    <Animated.Text
      allowFontScaling={false}
      style={[styles.title, { top, left, fontSize, letterSpacing: fontSize * 0.005 }, style]}
      importantForAccessibility="no"
    >
      {text}
    </Animated.Text>
  )
}

function RoundButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, styles.roundBorder, pressed && styles.roundPressed]}
    >
      {children}
    </Pressable>
  )
}

/** Goutte blanche à croix rouge, la marque de la maquette. */
function BrandDrop() {
  return (
    <Svg width={22} height={26} viewBox="0 0 22 26">
      <Path d="M11 1.5C11 1.5 2 11.2 2 16.6a9 9 0 0 0 18 0C20 11.2 11 1.5 11 1.5z" fill="#FFFFFF" />
      <Path d="M11 12.4v8M7 16.4h8" stroke={ACCOUNT.red} strokeWidth={2.6} strokeLinecap="round" />
    </Svg>
  )
}

const styles = StyleSheet.create({
  hero: { overflow: 'hidden', backgroundColor: ACCOUNT.heroTop },
  layer: { position: 'absolute' },
  fill: { width: '100%', height: '100%' },
  title: {
    position: 'absolute',
    fontFamily: 'Anton_400Regular',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  topShade: { position: 'absolute', left: 0, right: 0, top: 0 },
  bar: { position: 'absolute', left: 20, right: 20, height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  roundBorder: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' },
  roundPressed: { backgroundColor: 'rgba(255,255,255,0.16)' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandName: { fontFamily: LEXEND.semibold, fontSize: 21, color: '#FFFFFF', letterSpacing: -0.2 },
  help: { fontFamily: LEXEND.semibold, fontSize: 20, color: '#FFFFFF', marginTop: -1 },
})
