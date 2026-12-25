/**
 * Note vocale, comme dans une messagerie : un bouton lecture (arrêt pendant
 * la lecture), l'onde du message et sa durée quand elle est connue. Sert aux
 * réponses de l'assistant et aux questions parlées du donneur, qu'il peut
 * réécouter.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { playVoice, stopVoice, useVoicePlaying } from '@/features/voice/player'
import { space, useTheme } from '@/theme'

/**
 * Hauteur des barres de l'onde (dessin fixe : le message n'est pas analysé).
 * Assez de barres pour remplir les bulles larges ; les dernières sont coupées sur un petit écran.
 */
const PEAKS = [0.35, 0.55, 0.8, 0.5, 1, 0.65, 0.4, 0.9, 0.6, 0.3, 0.75, 1, 0.55, 0.4, 0.85, 0.6, 0.35, 0.7, 0.95, 0.5, 0.4, 0.65, 0.3, 0.55]
const WAVE = [...PEAKS, ...PEAKS, ...PEAKS.slice(0, 12)]
const BUTTON = 44
const WAVE_HEIGHT = 24

interface VoiceNoteProps {
  /** Identifie la lecture (un seul message joue à la fois). */
  id: string
  /** Morceaux lus dans l'ordre ; vide : pas de note. */
  sources: readonly AudioSource[]
  /** `user` : dans la bulle sombre du donneur. */
  tone?: 'assistant' | 'user'
  durationMs?: number
  /** Ce que le bouton fait écouter (lu par le lecteur d'écran). */
  label: string
}

export function VoiceNote({ id, sources, tone = 'assistant', durationMs, label }: VoiceNoteProps) {
  const { colors, scheme } = useTheme()
  const playing = useVoicePlaying(id)

  // Écran fermé ou conversation effacée : le message s'arrête avec la note.
  useEffect(() => () => stopVoice(id), [id])

  if (sources.length === 0) return null

  const user = tone === 'user'
  // Bulle du donneur : bouton clair sur fond sombre (comme sa bulle, inversée en mode sombre).
  const button = user ? (scheme === 'dark' ? colors.fg : colors.surface) : colors.brand
  const glyph = user ? (scheme === 'dark' ? 'lineStrong' : 'fg') : 'onBrand'
  const ink = user ? button : colors.brand

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => (playing ? stopVoice(id) : playVoice(id, sources))}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Arrêter' : label}
        hitSlop={6}
        style={({ pressed }) => [styles.button, { backgroundColor: button, opacity: pressed ? 0.8 : 1 }]}
      >
        <Icon name={playing ? 'stop' : 'play'} size={playing ? 20 : 18} color={glyph} strokeWidth={2.2} />
      </Pressable>
      <View style={styles.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WAVE.map((peak, index) => (
          <View
            key={index}
            style={[styles.bar, { height: Math.max(4, Math.round(peak * WAVE_HEIGHT)), backgroundColor: ink, opacity: playing ? 1 : 0.55 }]}
          />
        ))}
      </View>
      {durationMs != null ? (
        <Text variant="caption" style={{ color: user ? button : colors.muted, opacity: user ? 0.8 : 1 }}>
          {formatDuration(durationMs)}
        </Text>
      ) : null}
    </View>
  )
}

/** 4 200 ms → « 0:04 ». */
export function formatDuration(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  button: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
  wave: { flex: 1, height: WAVE_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 2, overflow: 'hidden' },
  bar: { width: 3, borderRadius: 1.5 },
})
