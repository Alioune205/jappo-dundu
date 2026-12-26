import React, { useEffect } from 'react'
import { Image, Pressable, StyleSheet, View } from 'react-native'
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { formatGroup, spokenGroup } from '@/components/ui/BloodGroup'
import { QrCode } from '@/components/ui/QrCode'
import { Text } from '@/components/ui/Text'
import { cardQrPayload } from '@/features/donor/content'
import { fonts } from '@/theme'
import type { DonorGroup } from '@/types/api'

const MARK = require('../../../assets/logo-mark.png')

/** Couleurs fixes, dans les deux thèmes : bordeaux de l'accueil, et code sombre sur blanc pour les lecteurs du centre. */
const BURGUNDY = '#6A0610'
const QR_INK = '#0F1E3D'
/** Au recto, le format d'une carte bancaire ; au verso, le code prend presque toute la hauteur. */
const CARD_RATIO = 0.63
const QR_SHARE = 0.72
const FLIP = { duration: 620, easing: Easing.bezier(0.3, 0.75, 0.25, 1) }

interface DonorCardProps {
  name: string
  code: string
  /** Vide : groupe inconnu, la carte affiche « ? ». */
  group: DonorGroup
  width: number
  /** Hauteur du verso : un carré, moins sur un petit téléphone pour que le bouton reste visible dessous. */
  backHeight?: number
  /** Vrai : la carte est retournée, le code est visible. */
  turned: boolean
  onPress: () => void
}

/** Carte du donneur : bordeaux unie ; on la touche, elle se retourne et montre le code à présenter au centre. */
export function DonorCard({ name, code, group, width, backHeight = width, turned, onPress }: DonorCardProps) {
  const turn = useSharedValue(turned ? 1 : 0)
  useEffect(() => {
    turn.set(withTiming(turned ? 1 : 0, FLIP))
  }, [turn, turned])

  const box = useAnimatedStyle(() => ({ height: interpolate(turn.get(), [0, 1], [width * CARD_RATIO, backHeight]) }))
  // La face cachée est masquée à mi-parcours, quand la carte est vue par la tranche (« backfaceVisibility » est inégal selon les téléphones).
  const front = useAnimatedStyle(() => ({
    opacity: turn.get() < 0.5 ? 1 : 0,
    transform: [{ perspective: 1400 }, { rotateY: `${turn.get() * 180}deg` }],
  }))
  const back = useAnimatedStyle(() => ({
    opacity: turn.get() < 0.5 ? 0 : 1,
    transform: [{ perspective: 1400 }, { rotateY: `${turn.get() * 180 - 180}deg` }],
  }))

  const sign = group ? formatGroup(group).slice(-1) : ''
  const letters = group ? formatGroup(group).slice(0, -1) : '?'
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={turned ? `Code de ma carte : ${code}` : `Carte de donneur, ${name}, groupe ${spokenGroup(group)}`}
      accessibilityHint={turned ? 'Retourne la carte' : 'Retourne la carte et montre le code à présenter au centre'}
    >
      <Animated.View style={[{ width }, box]}>
        <Animated.View style={[styles.face, styles.front, front]}>
          <View style={styles.brand}>
            <Image source={MARK} style={styles.mark} resizeMode="contain" tintColor="#FFFFFF" />
            <Text style={styles.brandName}>Jappo Dundu</Text>
          </View>
          <View style={styles.bottom}>
            <View style={styles.identity}>
              <Text style={styles.name} numberOfLines={2}>
                {name}
              </Text>
              <Text style={styles.code} numberOfLines={1}>
                {code}
              </Text>
            </View>
            <View style={styles.group}>
              <Text style={[styles.letters, { fontSize: width * 0.26, lineHeight: width * 0.26 }]}>{letters}</Text>
              {sign ? <Text style={[styles.sign, { fontSize: width * 0.16, lineHeight: width * 0.2 }]}>{sign}</Text> : null}
            </View>
          </View>
        </Animated.View>
        <Animated.View style={[styles.face, styles.back, back]}>
          <QrCode value={cardQrPayload(code)} size={backHeight * QR_SHARE} color={QR_INK} />
          <Text style={styles.backCode}>{code}</Text>
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  face: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 24 },
  front: {
    backgroundColor: BURGUNDY,
    justifyContent: 'space-between',
    paddingTop: 20,
    paddingBottom: 18,
    paddingHorizontal: 22,
    boxShadow: '0px 18px 32px -14px rgba(90, 0, 9, 0.5)',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  mark: { width: 30, height: 30 },
  brandName: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: '#FFFFFF' },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  identity: { flex: 1 },
  name: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 25, color: '#FFFFFF' },
  code: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, letterSpacing: 0.8, color: 'rgba(255, 255, 255, 0.8)' },
  group: { flexDirection: 'row', alignItems: 'flex-end' },
  letters: { fontFamily: fonts.serif, color: '#FFFFFF', letterSpacing: -1 },
  sign: { fontFamily: fonts.medium, color: '#FFFFFF' },
  back: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    boxShadow: '0px 18px 36px -16px rgba(15, 30, 61, 0.32)',
  },
  backCode: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23, letterSpacing: 1.4, color: QR_INK },
})
