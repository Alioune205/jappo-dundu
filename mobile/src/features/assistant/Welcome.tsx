import React from 'react'
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { VoiceButton } from '@/features/voice/VoiceButton'
import { editorial, fonts, motion, space, useTheme } from '@/theme'
import { ASSISTANT_LINES, FRENCH_LINES, type Question, QUESTIONS, welcomeVoice } from './answers'
import type { Language } from './voiceQuestion'

interface WelcomeProps {
  language: Language
  questions: readonly (typeof QUESTIONS)[number][]
  micOn: boolean
  offline: boolean
  onAsk: (question: Question) => void
  onMemory: () => void
}

/**
 * Ouverture de l'assistant : une question, quatre réponses possibles, et le
 * silence. La voix n'explique le mode d'emploi que si le donneur la demande.
 */
export function Welcome({ language, questions, micOn, offline, onAsk, onMemory }: WelcomeProps) {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  const french = language === 'fr'
  const title = french ? FRENCH_LINES.greeting : ASSISTANT_LINES.greeting.wolof
  // Les deux derniers mots (« xam ? », « savoir ? ») en italique rouge, comme les titres de l'accueil.
  const cut = title.lastIndexOf(' ', title.lastIndexOf(' ') - 1) + 1
  const enter = (index: number) => FadeInDown.duration(motion.slow).delay(index * motion.stagger).easing(motion.easeOut)

  return (
    <View>
      <Animated.View entering={enter(0)}>
        <View style={styles.top}>
          <Text style={styles.eyebrow} tone="brand">
            Jappo IA
          </Text>
          {french ? null : <VoiceButton id="assistant-accueil" sources={welcomeVoice(undefined, micOn)} size={36} />}
        </View>
        <RNText accessibilityRole="header" accessibilityLabel={title} style={[styles.title, { color: ink }]}>
          {title.slice(0, cut)}
          <RNText style={[styles.italic, { color: colors.brand }]}>{title.slice(cut).replace(' ?', '\u00a0?')}</RNText>
        </RNText>
        {offline ? (
          <Text variant="body" tone="muted" style={styles.offline}>
            Vous êtes hors ligne. Ces réponses restent disponibles.
          </Text>
        ) : null}
      </Animated.View>

      <View style={styles.rows}>
        {questions.map((q, index) => (
          <Animated.View key={q.id} entering={enter(index + 1)}>
            <Pressable
              onPress={() => onAsk(q.id)}
              accessibilityRole="button"
              accessibilityLabel={q.label}
              style={({ pressed }) => [
                styles.row,
                index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong } : null,
                pressed && styles.pressed,
              ]}
            >
              <Icon name={q.icon} size={24} color="brand" strokeWidth={1.8} />
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: ink }]}>{french ? q.label : q.wolof}</Text>
                {french ? null : (
                  <Text variant="caption" tone="muted">
                    {q.label}
                  </Text>
                )}
              </View>
              <Icon name="chevron" size={18} color="subtle" />
            </Pressable>
          </Animated.View>
        ))}
      </View>

      <Animated.View entering={enter(questions.length + 1)}>
        <Pressable
          onPress={onMemory}
          accessibilityRole="button"
          accessibilityLabel="Ce que l’assistant retient"
          hitSlop={8}
          style={({ pressed }) => [styles.memory, pressed && styles.pressed]}
        >
          <Text variant="caption" tone="muted" style={styles.link}>
            Ce que l’assistant retient de vous
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.55 },
  top: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 1.6, textTransform: 'uppercase' },
  title: { fontFamily: fonts.serif, fontSize: 38, lineHeight: 44, letterSpacing: -0.5, marginTop: space.md },
  italic: { fontFamily: fonts.serifItalic },
  offline: { marginTop: space.md },
  rows: { marginTop: space.xl },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.md },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24 },
  memory: { alignSelf: 'flex-start', marginTop: space.lg },
  link: { textDecorationLine: 'underline' },
})
