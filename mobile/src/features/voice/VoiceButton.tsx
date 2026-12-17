import React, { useEffect } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import type { AudioSource } from 'expo-audio'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme'
import { playVoice, stopVoice, useVoicePlaying } from './player'

interface VoiceButtonProps {
  /** Identifie la lecture (une alerte, l'encadré d'aptitude...). */
  id: string
  /** Morceaux à lire dans l'ordre ; vide : pas de bouton. */
  sources: readonly AudioSource[]
  /** `onBrand` : sur le bandeau rouge d'une alerte. */
  tone?: 'brand' | 'onBrand'
  size?: number
}

/**
 * Bouton « Écouter en wolof » : un haut-parleur, qui devient un carré
 * d'arrêt pendant la lecture. Pour les personnes qui ne lisent pas : le
 * message dit la gravité, l'hôpital, le groupe demandé et quoi faire.
 */
export function VoiceButton({ id, sources, tone = 'brand', size = 40 }: VoiceButtonProps) {
  const { colors } = useTheme()
  const playing = useVoicePlaying(id)

  // Écran fermé ou alerte remplacée : le message s'arrête avec elle.
  useEffect(() => () => stopVoice(id), [id])

  if (sources.length === 0) return null

  const onBrand = tone === 'onBrand'
  return (
    <Pressable
      onPress={() => (playing ? stopVoice(id) : playVoice(id, sources))}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Arrêter le message en wolof' : 'Écouter en wolof'}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: onBrand ? 'rgba(255, 255, 255, 0.22)' : colors.brandSoft,
          borderColor: onBrand ? 'rgba(255, 255, 255, 0.55)' : 'transparent',
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Icon name={playing ? 'stop' : 'speaker'} size={Math.round(size * 0.52)} color={onBrand ? 'onBrand' : 'brand'} strokeWidth={2} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
})
