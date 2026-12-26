import React from 'react'
import { StyleSheet, Text as RNText, useWindowDimensions } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Text } from '@/components/ui/Text'
import { fonts, motion, space, useTheme } from '@/theme'
import { ASSISTANT_LINES, FRENCH_LINES } from './answers'
import type { Language } from './voiceQuestion'

/** `open` : la question d'accueil ; `starting` : le micro se prépare ; `listening` : il écoute. */
export type Moment = 'open' | 'starting' | 'listening'

const STARTING: Record<Language, string> = { wo: 'Xaaral tuuti…', fr: 'Un instant…' }
const LISTENING: Record<Language, string> = { wo: 'Maa ngi lay déglu', fr: 'Je vous écoute' }
/** Le micro est souvent prêt aussitôt : « un instant » ne paraît que s'il tarde. */
const PATIENCE_MS = 250

/**
 * Les grands titres de l'assistant : sa question à l'ouverture, puis « Je vous
 * écoute » pendant que le donneur parle, jamais avant que le micro n'écoute
 * vraiment. Rien d'autre à lire.
 */
export function Welcome({ language, moment = 'open', offline = false }: { language: Language; moment?: Moment; offline?: boolean }) {
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const french = language === 'fr'
  const title =
    moment === 'listening'
      ? LISTENING[language]
      : moment === 'starting'
        ? STARTING[language]
        : french
          ? FRENCH_LINES.greeting
          : ASSISTANT_LINES.greeting.wolof
  // Deux lignes, coupées avant la fin de la phrase ; deux mots tiennent sur une seule.
  const words = title.split(' ')
  const cut = words.length < 3 ? 0 : words.length - (moment === 'listening' ? 1 : french ? 2 : 3)
  const lines = [words.slice(0, cut), words.slice(cut)].filter((line) => line.length > 0).map((line) => line.join(' '))
  const fontSize = french ? Math.min(46, width * 0.118) : Math.min(52, width * 0.133)
  return (
    <Animated.View entering={FadeInDown.duration(motion.slow).delay(moment === 'starting' ? PATIENCE_MS : 0).easing(motion.easeOut)} style={styles.block}>
      <RNText
        accessibilityRole="header"
        accessibilityLabel={title}
        accessibilityLiveRegion={moment === 'open' ? 'none' : 'polite'}
        style={[styles.title, { color: colors.fg, fontSize, lineHeight: Math.round(fontSize * 1.08) }]}
      >
        {lines.join('\n').replace(' ?', '\u00a0?')}
      </RNText>
      {offline ? (
        <Text variant="body" tone="muted" style={styles.offline}>
          Vous êtes hors ligne. Les questions ci-dessous répondent quand même.
        </Text>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  block: { alignItems: 'center' },
  title: { fontFamily: fonts.serif, letterSpacing: -1, textAlign: 'center' },
  offline: { marginTop: space.lg, textAlign: 'center' },
})
