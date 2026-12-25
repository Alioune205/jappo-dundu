import React, { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { playVoice, stopVoice, useVoicePlaying } from '@/features/voice/player'
import { SoundBars } from '@/features/voice/SoundBars'
import { editorial, fonts, radius, space, useTheme } from '@/theme'
import { RevealText } from './RevealText'

interface SaidProps {
  /** Lecture à voix haute ; sans enregistrement, pas de bouton. */
  id?: string
  sources?: readonly AudioSource[]
  text: string
  translation?: string
  /** Langue de la traduction : le bouton l'annonce. */
  translationLabel?: string
  /** Consigne à comprendre tout de suite (pas compris, panne) : traduction toujours visible. */
  explained?: boolean
}

/** Ce que dit l'assistant : la phrase, posée sur la page, puis « Écouter » et la traduction à la demande. */
export function Said({ id, sources = [], text, translation, translationLabel = 'En français', explained = false }: SaidProps) {
  const { colors, scheme } = useTheme()
  const { ink } = editorial(scheme, colors)
  const [translated, setTranslated] = useState(false)
  const listen = id !== undefined && sources.length > 0
  return (
    <View style={styles.said} accessibilityLiveRegion="polite">
      <RevealText text={text} style={[styles.text, { color: ink }]} />
      {translation && (explained || translated) ? (
        <Text variant="body" tone="muted">
          {translation}
        </Text>
      ) : null}
      {listen || (translation && !explained) ? (
        <View style={styles.tools}>
          {listen ? <ListenButton id={id} sources={sources} /> : null}
          {translation && !explained ? (
            <Pressable
              onPress={() => setTranslated((value) => !value)}
              accessibilityRole="button"
              accessibilityState={{ expanded: translated }}
              hitSlop={10}
              style={({ pressed }) => (pressed ? styles.pressed : null)}
            >
              <Text variant="label" tone="muted">
                {translated ? 'Masquer' : translationLabel}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

/** « Écouter » ; pendant la lecture, l'onde bat et un toucher arrête la voix. */
export function ListenButton({ id, sources }: { id: string; sources: readonly AudioSource[] }) {
  const { colors } = useTheme()
  const playing = useVoicePlaying(id)

  // Écran fermé ou conversation effacée : la voix s'arrête avec la réponse.
  useEffect(() => () => stopVoice(id), [id])

  return (
    <Pressable
      onPress={() => (playing ? stopVoice(id) : playVoice(id, sources))}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Arrêter' : 'Écouter la réponse'}
      hitSlop={6}
      style={({ pressed }) => [styles.listen, { backgroundColor: colors.brandSoft }, pressed && styles.pressed]}
    >
      {playing ? (
        <SoundBars active color={colors.brand} height={16} bars={4} width={2.5} />
      ) : (
        <Icon name="speaker" size={18} color="brand" strokeWidth={2} />
      )}
      <Text variant="label" tone="brand">
        {playing ? 'Arrêter' : 'Écouter'}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  said: { gap: space.md },
  text: { fontFamily: fonts.medium, fontSize: 19, lineHeight: 29, letterSpacing: -0.1 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  listen: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36, paddingHorizontal: space.md + 2, borderRadius: radius.pill },
  pressed: { opacity: 0.6 },
})
