/**
 * Lecture des messages vocaux : les morceaux d'un message s'enchaînent, et un
 * seul message joue à la fois dans toute l'application (en lancer un autre
 * arrête le précédent).
 *
 * Un seul lecteur, créé au premier appui et gardé ensuite : quelques
 * secondes d'audio, pas de lecture en arrière-plan.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { useSyncExternalStore } from 'react'
import { type AudioPlayer, type AudioSource, type AudioStatus, createAudioPlayer } from 'expo-audio'

let player: AudioPlayer | null = null
let queue: AudioSource[] = []
let playingId: string | null = null
const listeners = new Set<() => void>()

function setPlaying(id: string | null) {
  if (playingId === id) return
  playingId = id
  listeners.forEach((listener) => listener())
}

function start(source: AudioSource) {
  if (!player) return
  player.replace(source)
  // Le même morceau peut revenir (deux écoutes de suite) : on repart du début.
  player.seekTo(0).catch(() => undefined)
  player.play()
}

function onStatus(status: AudioStatus) {
  if (playingId === null) return
  // Morceau illisible (voix générée indisponible, connexion coupée) : on passe au suivant
  // au lieu de rester bloqué sur « en lecture ». Le champ `error` n'est pas typé par expo-audio.
  const failed = Boolean((status as AudioStatus & { error?: string }).error)
  if (!status.didJustFinish && !failed) return
  const next = queue.shift()
  if (next === undefined) setPlaying(null)
  else start(next)
}

/** Lit les morceaux dans l'ordre ; `id` désigne le bouton qui a lancé la lecture. */
export function playVoice(id: string, sources: readonly AudioSource[]) {
  if (sources.length === 0) return
  if (!player) {
    player = createAudioPlayer(null)
    player.addListener('playbackStatusUpdate', onStatus)
  }
  player.pause()
  queue = sources.slice(1)
  setPlaying(id)
  start(sources[0])
}

/** Arrête la lecture (seulement celle de `id` s'il est donné). */
export function stopVoice(id?: string) {
  if (id !== undefined && playingId !== id) return
  queue = []
  player?.pause()
  setPlaying(null)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Vrai pendant que le message de `id` est lu. */
export function useVoicePlaying(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => playingId === id,
    () => false
  )
}
