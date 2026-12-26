import React from 'react'
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { fonts, useTheme } from '@/theme'
import type { BadgeView } from './badges'

/** Médailles des badges obtenus, par code (assets/badges/CREDITS.md). */
const MEDALS: Record<string, ImageSourcePropType> = {
  first_donation: require('../../../assets/badges/first_donation.webp'),
  regular_donor: require('../../../assets/badges/regular_donor.webp'),
  bronze_donor: require('../../../assets/badges/bronze_donor.webp'),
  silver_donor: require('../../../assets/badges/silver_donor.webp'),
  gold_donor: require('../../../assets/badges/gold_donor.webp'),
  universal_savior: require('../../../assets/badges/universal_savior.webp'),
  life_saver: require('../../../assets/badges/life_saver.webp'),
}
/** Le disque occupe 88 % de l'image : le reste est son ombre. */
const DISC = 0.885

/** Médaille d'un badge obtenu ; disque pâle avec son palier tant qu'il reste à gagner. */
export function Medal({ view, size }: { view: BadgeView; size: number }) {
  const { colors, scheme } = useTheme()
  const { badge, icon } = view
  const medal = badge.unlocked ? MEDALS[badge.code] : undefined
  if (medal) {
    const box = size / DISC
    return (
      <View style={{ width: size, height: size }}>
        <Image source={medal} style={{ position: 'absolute', width: box, height: box, left: (size - box) / 2, top: (size - box) / 2 }} />
      </View>
    )
  }
  // Badge créé plus tard côté serveur, sans médaille dessinée : disque rouge et pictogramme.
  const plain = badge.unlocked
  const tone = scheme === 'light' ? { back: '#F1EADF', edge: '#E0D5C5', sign: '#8C7F6C' } : { back: colors.raised, edge: colors.lineStrong, sign: colors.muted }
  const sign = badge.code === 'universal_savior' ? 'O−' : badge.category === 'milestone' && badge.required_donations > 0 ? `${badge.required_donations}` : null
  return (
    <View
      style={[
        styles.disc,
        { width: size, height: size, borderRadius: size / 2 },
        plain ? { backgroundColor: colors.brand, borderColor: colors.brand } : { backgroundColor: tone.back, borderColor: tone.edge },
      ]}
    >
      {sign && !plain ? (
        <Text style={[styles.sign, { color: tone.sign, fontSize: size * 0.42, lineHeight: size * 0.56 }]}>{sign}</Text>
      ) : (
        <Icon name={badge.code === 'life_saver' ? 'heart' : icon} size={size * 0.42} color={plain ? 'onBrand' : 'subtle'} strokeWidth={1.8} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  sign: { fontFamily: fonts.serif, textAlign: 'center' },
})
