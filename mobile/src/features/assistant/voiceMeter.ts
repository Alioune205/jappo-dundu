/**
 * Volume de la voix du donneur pendant l'écoute, lu par la vague de la barre
 * (Glow). Une valeur simple, hors de React : elle change onze fois par
 * seconde et rien d'autre à l'écran n'en dépend.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { useEffect } from 'react'
import type { AudioRecorder } from 'expo-audio'

const READ_MS = 90
/** Voix absente et voix bien présente, en décibels. */
const QUIET_DB = -48
const LOUD_DB = -14
/** Volume inconnu (appareil qui ne le donne pas) : une vague moyenne. */
const UNKNOWN = 0.4

/** De 0 (silence) à 1 (voix forte). */
export const voiceMeter = { value: 0 }

/** Volume du micro (décibels) ramené entre 0 (silence) et 1 (voix forte). */
export function voiceLevel(metering: number | undefined): number {
  if (metering === undefined || Number.isNaN(metering)) return UNKNOWN
  return Math.min(1, Math.max(0, (metering - QUIET_DB) / (LOUD_DB - QUIET_DB)))
}

/** Suit le micro pendant l'écoute ; retombe à zéro ensuite. */
export function useVoiceMeter(recorder: AudioRecorder, active: boolean) {
  useEffect(() => {
    if (!active) return
    const read = () => {
      try {
        voiceMeter.value = voiceLevel(recorder.getStatus().metering)
      } catch {
        // Enregistreur en cours d'arrêt : la vague garde une hauteur moyenne.
        voiceMeter.value = UNKNOWN
      }
    }
    read()
    const timer = setInterval(read, READ_MS)
    return () => {
      clearInterval(timer)
      voiceMeter.value = 0
    }
  }, [active, recorder])
}
