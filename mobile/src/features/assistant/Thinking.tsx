import React, { useEffect, useState } from 'react'
import { StyleSheet, Text as RNText, useWindowDimensions } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { Text } from '@/components/ui/Text'
import { fonts, motion, space, useTheme } from '@/theme'
import { wordSize } from './Said'

/** Au-delà, l'attente se dit : le donneur sait que sa question n'est pas perdue. */
const SLOW_MS = 5000

/** L'assistant cherche : la vague de la barre respire, ces mots le disent. */
export function Thinking({ french }: { french: boolean }) {
  const { colors } = useTheme()
  const { width, height } = useWindowDimensions()
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [])

  const wait = slow ? 'Encore un petit instant…' : 'Je cherche la réponse…'
  return (
    <Animated.View entering={FadeIn.duration(motion.slow)} style={styles.wait} accessibilityLiveRegion="polite">
      <RNText style={[styles.words, wordSize(0, width, height), { color: colors.fg }]}>{french ? wait : 'Xaaral tuuti…'}</RNText>
      {french ? null : (
        <Text variant="body" tone="muted">
          {wait}
        </Text>
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wait: { gap: space.sm },
  words: { fontFamily: fonts.serif },
})
