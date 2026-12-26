import React, { useEffect, useRef, useState } from 'react'
import { Image, PanResponder, Platform, Pressable, StyleSheet, View, type ImageSourcePropType, type ViewStyle } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { formatGroup, spokenGroup } from '@/components/ui/BloodGroup'
import { Text } from '@/components/ui/Text'
import { alertVoice } from '@/features/voice/messages'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { formatDistance } from '@/lib/location'
import { fonts, motion } from '@/theme'
import type { DonorGroup, NearbyRequest, Urgency } from '@/types/api'
import { shortFacilityName, spokenDeadline, units } from './format'

const LABEL: Record<Urgency, string> = { critical: 'Critique', urgent: 'Urgent', normal: 'Besoin de sang' }
/** Distance du doigt qui vaut une réponse, et vitesse (points par milliseconde) qui la vaut aussi. */
const REACH = 100
const FLICK = { speed: 0.5, reach: 40 }
/** Taille des photos (assets/alerts) ; recadrées un peu au-dessus du centre, pour garder les visages. */
const PHOTO = { width: 800, height: 1143, focus: 0.2 }
/** Écart et réduction de chaque carte derrière la première. */
const STEP = { up: 11, shrink: 0.06 }
/** Sur le web, le navigateur garde le défilement vertical et nous laisse l'horizontal. */
const WEB_PAN = Platform.OS === 'web' ? ({ touchAction: 'pan-y', cursor: 'grab', userSelect: 'none' } as unknown as ViewStyle) : null

interface CallCardProps {
  request: NearbyRequest
  photo: ImageSourcePropType
  donorGroup: DonorGroup
  now: number
  /** Rang dans la pile : 0 pour la carte du dessus. */
  depth: number
  height: number
  width: number
  /** Avancée du geste (0 à 1), partagée : les cartes de derrière montent avec lui. */
  progress: SharedValue<number>
  /** La carte s'en va (« Pas cette fois »). */
  leaving: boolean
  /** Peut-on répondre en glissant ? À droite seulement si le donneur peut donner. */
  canPass: boolean
  canAccept: boolean
  onOpen: () => void
  onAccept: () => void
  onPass: () => void
  onGone: () => void
}

/**
 * Un appel : une grande photo, le groupe demandé, l'établissement, la distance
 * et l'échéance. On la touche pour le détail ; on la glisse à droite pour y
 * aller, à gauche pour passer.
 */
export function CallCard(props: CallCardProps) {
  const { request, photo, donorGroup, now, depth, height, width, progress, leaving, canPass, canAccept, onOpen, onAccept, onPass, onGone } = props
  const top = depth === 0
  const x = useSharedValue(0)
  // Sur le web, relâcher la carte après l'avoir glissée compte aussi comme un toucher : il ne doit pas ouvrir le détail.
  const dragged = useSharedValue(false)

  useEffect(() => {
    if (!leaving) return
    progress.set(withTiming(1, { duration: motion.base }))
    x.set(
      withTiming(-width * 1.4, { duration: motion.base + 60 }, (finished) => {
        if (finished) runOnJS(onGone)()
      })
    )
    // `onGone` change à chaque rendu : la sortie ne part qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])

  // Un seul détecteur pour toute la vie de la carte : la liste peut être relue
  // pendant le geste sans que la carte saute. Il lit les réponses permises du moment.
  const latest = useRef({ canPass: false, canAccept: false, onAccept, onPass })
  useEffect(() => {
    const active = top && !leaving
    latest.current = { canPass: active && canPass, canAccept: active && canAccept, onAccept, onPass }
  })
  // La référence n'est lue que dans les gestes, jamais pendant le rendu.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    const back = () => {
      x.set(withSpring(0, motion.spring))
      progress.set(withTiming(0, { duration: motion.base }))
    }
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        dragged.set(false)
        return false
      },
      onMoveShouldSetPanResponderCapture: (_event, g) => {
        const { canPass: left, canAccept: right } = latest.current
        return (left || right) && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2
      },
      onPanResponderGrant: () => dragged.set(true),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_event, g) => {
        // Sens interdit (donneur qui ne peut pas donner) : la carte résiste.
        const free = g.dx > 0 ? latest.current.canAccept : latest.current.canPass
        x.set(free ? g.dx : g.dx * 0.2)
        progress.set(free ? Math.min(1, Math.abs(g.dx) / 220) : 0)
      },
      onPanResponderRelease: (_event, g) => {
        const { canPass: left, canAccept: right, onAccept: accept, onPass: pass } = latest.current
        const far = Math.abs(g.dx) > REACH || (Math.abs(g.vx) > FLICK.speed && Math.abs(g.dx) > FLICK.reach && Math.sign(g.vx) === Math.sign(g.dx))
        if (far && g.dx < 0 && left) return pass()
        back()
        if (far && g.dx > 0 && right) accept()
      },
      onPanResponderTerminate: back,
    })
  })

  const card = useAnimatedStyle(() => {
    if (depth === 0) return { opacity: 1, transform: [{ translateX: x.value }, { translateY: 0 }, { rotate: `${x.value / 26}deg` }, { scale: 1 }] }
    const level = Math.max(0, depth - progress.value)
    const scale = 1 - level * STEP.shrink
    // Réduite depuis son centre, puis remontée : le haut de la carte dépasse de la pile.
    return {
      opacity: interpolate(level, [2, 2.6], [1, 0], 'clamp'),
      transform: [{ translateX: 0 }, { translateY: -level * STEP.up - (height * (1 - scale)) / 2 }, { rotate: '0deg' }, { scale }],
    }
  })
  const go = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [30, 110], [0, 1], 'clamp') }))
  const skip = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [-110, -30], [1, 0], 'clamp') }))

  const accepted = request.my_response === 'accepted'
  const group = formatGroup(request.blood_group)
  const groupSize = Math.min(132, width * 0.36, height * 0.25)
  const zoom = Math.max(width / PHOTO.width, height / PHOTO.height)
  const image = { width: PHOTO.width * zoom, height: PHOTO.height * zoom }
  const nameSize = Math.min(30, width * 0.084)
  const name = shortFacilityName(request.facility)
  const distance = formatDistance(request.distance_km)
  const when = request.needed_by ? spokenDeadline(request.needed_by, new Date(now)) : units(request.units_remaining)
  const facts = [distance, when].filter(Boolean).join(' · ')
  const label = accepted ? 'On vous attend' : LABEL[request.urgency]
  const note = accepted
    ? 'Venez avec une pièce d’identité.'
    : request.my_response === 'cancelled'
      ? 'Vous aviez annulé votre venue.'
      : donorGroup && donorGroup !== request.blood_group
        ? `Votre groupe ${formatGroup(donorGroup)} convient.`
        : null

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.card, WEB_PAN, card]}
      // Les cartes de derrière ne sont qu'un aperçu.
      accessibilityElementsHidden={!top}
      importantForAccessibility={top ? 'auto' : 'no-hide-descendants'}
      aria-hidden={!top}
      pointerEvents={top ? 'auto' : 'none'}
    >
      <Pressable
        onPress={() => {
          if (!dragged.get()) onOpen()
        }}
        disabled={!top}
        tabIndex={top ? 0 : -1}
        accessibilityRole="button"
        accessibilityHint="Ouvre le détail de l’appel"
        accessibilityLabel={[label, `groupe ${spokenGroup(request.blood_group)}`, name, facts, note].filter(Boolean).join(', ')}
        style={StyleSheet.absoluteFill}
      >
        <Image
          source={photo}
          style={[styles.photo, image, { left: (width - image.width) / 2, top: (height - image.height) * PHOTO.focus }]}
        />
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
          <Defs>
            <LinearGradient id={`shade-${request.id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0.32" stopColor="#1A0104" stopOpacity="0" />
              <Stop offset="0.62" stopColor="#1A0104" stopOpacity="0.55" />
              <Stop offset="0.84" stopColor="#1A0104" stopOpacity="0.86" />
              <Stop offset="1" stopColor="#1A0104" stopOpacity="0.94" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#shade-${request.id})`} />
        </Svg>
        <View style={styles.chip}>
          <Text style={[styles.chipLabel, { color: accepted ? '#067647' : request.urgency === 'normal' ? '#0F1E3D' : '#E4151E' }]}>{label}</Text>
        </View>
        <View style={styles.text}>
          <View style={styles.group}>
            <Text style={[styles.letters, { fontSize: groupSize, lineHeight: groupSize * 1.02 }]}>{group.replace(/[+−]$/, '')}</Text>
            <Text style={[styles.sign, { fontSize: groupSize * 0.5, lineHeight: groupSize * 0.62 }]}>{/[+−]$/.exec(group)?.[0] ?? ''}</Text>
          </View>
          <Text style={[styles.name, { fontSize: nameSize, lineHeight: nameSize * 1.18 }]} numberOfLines={2}>
            {name}
          </Text>
          <Text style={styles.facts}>{facts}</Text>
          {note ? <Text style={styles.facts}>{note}</Text> : null}
        </View>
      </Pressable>
      {top ? (
        <>
          <View style={styles.voice}>
            <VoiceButton id={`request-${request.id}`} sources={alertVoice(request)} tone="onBrand" size={44} />
          </View>
          <Animated.View pointerEvents="none" style={[styles.answer, go]}>
            <Text style={styles.answerLabel}>J’y vais</Text>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.answer, skip]}>
            <Text style={styles.answerLabel}>Pas cette fois</Text>
          </Animated.View>
        </>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  card: {
    ...StyleSheet.absoluteFill,
    borderRadius: 32,
    overflow: 'hidden',
    backgroundColor: '#2A0206',
    boxShadow: '0px 18px 40px -18px rgba(42, 2, 8, 0.65)',
  },
  photo: { position: 'absolute' },
  chip: {
    position: 'absolute',
    left: 18,
    top: 18,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 15,
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  chipLabel: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  voice: { position: 'absolute', right: 16, top: 14 },
  text: { position: 'absolute', left: 24, right: 24, bottom: 22 },
  group: { flexDirection: 'row', alignItems: 'flex-start' },
  letters: { fontFamily: fonts.serif, letterSpacing: -4, color: '#FFFFFF' },
  sign: { fontFamily: fonts.medium, color: '#FFFFFF', marginLeft: 8, marginTop: 4 },
  name: { fontFamily: fonts.serif, letterSpacing: -0.4, color: '#FFFFFF', marginTop: 6 },
  facts: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24, color: 'rgba(255, 255, 255, 0.88)' },
  answer: { position: 'absolute', left: 0, right: 0, top: '38%', alignItems: 'center' },
  answerLabel: {
    fontFamily: fonts.serifItalic,
    fontSize: 46,
    lineHeight: 56,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 18,
  },
})
