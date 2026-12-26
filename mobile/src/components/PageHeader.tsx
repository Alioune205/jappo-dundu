import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { editorial, fonts, useTheme } from '@/theme'

/** En-tête d'un écran ouvert depuis Ma carte : retour et titre. */
export function PageHeader({ title, fallback }: { title: string; /** Où aller s'il n'y a pas d'écran précédent (lien ouvert directement). */ fallback: Href }) {
  const { colors, scheme } = useTheme()
  const router = useRouter()
  return (
    <View style={styles.header}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.navigate(fallback))}
        accessibilityRole="button"
        accessibilityLabel="Retour"
        hitSlop={6}
        style={({ pressed }) => [styles.back, { backgroundColor: colors.surface, opacity: pressed ? 0.8 : 1 }]}
      >
        <Icon name="arrowLeft" size={22} color="fg" strokeWidth={2} />
      </Pressable>
      <Text style={[styles.title, { color: editorial(scheme, colors).ink }]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
        {title}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 2px rgba(15, 30, 61, 0.08), 0px 6px 16px rgba(15, 30, 61, 0.07)',
  },
  title: { flex: 1, fontFamily: fonts.serif, fontSize: 34, lineHeight: 44, letterSpacing: -0.5 },
})
