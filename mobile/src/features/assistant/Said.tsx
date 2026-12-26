import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { useReducedMotion } from 'react-native-reanimated'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { playVoice, stopVoice, useVoicePlaying, voiceClock } from '@/features/voice/player'
import { fonts, space, useTheme } from '@/theme'

/** Sans voix, les mots s'éclairent vite : ce rythme, et une durée totale à ne pas dépasser. */
const WORD_MS = 55
const MAX_MS = 1600
/** Avec la voix : lecture de la position, et débit moyen quand la durée n'est pas connue. */
const CLOCK_MS = 80
const LETTERS_PER_S = 13.5
/** La voix tarde (son bloqué par le navigateur) : le texte s'éclaire quand même. */
const PATIENCE_MS = 2500

/** Grands mots pour une phrase, plus petits pour une longue réponse. */
export function wordSize(length: number, width: number, height: number) {
  const [size, w, h, line] =
    length <= 80 ? [40, 0.102, 0.054, 1.16] : length <= 170 ? [31, 0.079, 0.043, 1.22] : length <= 280 ? [26, 0.066, 0.036, 1.28] : [22, 0.056, 0.03, 1.34]
  const fontSize = Math.max(19, Math.min(size, width * w, height * h))
  return { fontSize, lineHeight: Math.round(fontSize * line), letterSpacing: -0.015 * fontSize }
}

/** Nombre de mots éclairés : au rythme de la voix si elle parle, sinon d'eux-mêmes. */
function useLitWords(text: string, playing: boolean) {
  const reduced = useReducedMotion()
  const words = useMemo(() => text.split(/(?<=\s)/), [text])
  const count = words.length
  const [lit, setLit] = useState(0)

  useEffect(() => {
    if (playing) {
      const letters = text.length
      const since = Date.now()
      const timer = setInterval(() => {
        const clock = voiceClock()
        if (!clock) return
        if (clock.elapsed === 0 && Date.now() - since > PATIENCE_MS) return setLit(count)
        const said = clock.total ? (clock.elapsed / clock.total) * letters : clock.elapsed * LETTERS_PER_S
        let index = 0
        for (let from = 0; index < count && from <= said; index++) from += words[index].length
        setLit(index)
      }, CLOCK_MS)
      return () => clearInterval(timer)
    }
    if (reduced) return
    const timer = setInterval(() => {
      setLit((value) => {
        if (value + 1 >= count) clearInterval(timer)
        return Math.min(count, value + 1)
      })
    }, Math.min(WORD_MS, MAX_MS / count))
    return () => clearInterval(timer)
  }, [playing, reduced, text, words, count])

  return { words, lit: reduced && !playing ? count : lit }
}

interface SaidProps {
  /** Lecture à voix haute de cette réponse (bouton en haut de l'écran). */
  id?: string
  text: string
  translation?: string
  /** Langue de la traduction : le bouton l'annonce. */
  translationLabel?: string
  /** Consigne à comprendre tout de suite (pas compris, panne) : traduction toujours visible. */
  explained?: boolean
}

/**
 * Ce que dit l'assistant : de grands mots posés sur la nuit, qui s'éclairent
 * à mesure que la voix les dit. Le texte entier est là dès le départ : rien
 * ne se décale, et le lecteur d'écran lit tout. Traduction à la demande.
 */
export function Said({ id, text, translation, translationLabel = 'En français', explained = false }: SaidProps) {
  const { colors } = useTheme()
  const { width, height } = useWindowDimensions()
  const [translated, setTranslated] = useState(false)
  const playing = useVoicePlaying(id ?? '')
  const { words, lit } = useLitWords(text, playing)
  const style = [styles.words, wordSize(text.length, width, height), { color: colors.fg }]
  return (
    <View style={styles.said} accessibilityLiveRegion="polite">
      {lit >= words.length ? (
        <RNText style={style}>{text}</RNText>
      ) : (
        <RNText style={style}>
          {words.slice(0, lit).join('')}
          <RNText style={styles.next}>{words[lit]}</RNText>
          <RNText style={styles.dim}>{words.slice(lit + 1).join('')}</RNText>
        </RNText>
      )}
      {translation && (explained || translated) ? (
        <Text variant="body" tone="muted" style={styles.translation}>
          {translation}
        </Text>
      ) : null}
      {translation && !explained ? (
        <Pressable
          onPress={() => setTranslated((value) => !value)}
          accessibilityRole="button"
          accessibilityState={{ expanded: translated }}
          hitSlop={12}
          style={({ pressed }) => [styles.start, pressed ? styles.pressed : null]}
        >
          <Text variant="label" tone="muted">
            {translated ? 'Masquer' : translationLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** Haut-parleur en haut de l'écran : écouter la réponse, ou arrêter la voix. */
export function ListenButton({ id, sources, label }: { id: string; sources: readonly AudioSource[]; label: string }) {
  const playing = useVoicePlaying(id)

  // Écran fermé ou conversation effacée : la voix s'arrête avec la réponse.
  useEffect(() => () => stopVoice(id), [id])

  return (
    <Pressable
      onPress={() => (playing ? stopVoice(id) : playVoice(id, sources))}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Arrêter' : label}
      hitSlop={6}
      style={({ pressed }) => [styles.listen, pressed ? styles.pressed : null]}
    >
      <Icon name={playing ? 'stop' : 'speaker'} size={22} strokeWidth={1.9} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  said: { gap: space.lg },
  words: { fontFamily: fonts.serif },
  next: { color: 'rgba(255, 246, 236, 0.72)' },
  dim: { color: 'rgba(255, 246, 236, 0.42)' },
  translation: { fontSize: 17, lineHeight: 25 },
  start: { alignSelf: 'flex-start' },
  listen: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  pressed: { opacity: 0.6 },
})
