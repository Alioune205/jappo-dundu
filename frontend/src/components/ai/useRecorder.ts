import { useCallback, useEffect, useRef, useState } from 'react'

/** Une question dure quelques secondes ; au-delà, l'enregistrement s'arrête et part. */
const MAX_MS = 30_000
/** Un simple clic par erreur n'est pas une question. */
const MIN_MS = 400
/** Silence après la question : elle est finie, elle part toute seule. */
const SILENCE_MS = 1_500
/** Voix entendue au moins ce temps : un bruit bref n'est pas une question. */
const SPOKEN_MS = 250
/** Personne ne parle : le micro se coupe. */
const NOTHING_MS = 8_000
const SAMPLE_MS = 50

/** Formats acceptés par la transcription, dans l'ordre de préférence (Chrome et Firefox, puis Safari). */
const FORMATS = [
  { mime: 'audio/webm;codecs=opus', extension: 'webm' },
  { mime: 'audio/mp4', extension: 'm4a' },
  { mime: 'audio/ogg;codecs=opus', extension: 'ogg' },
]

/** Le micro exige une page sécurisée (https, ou localhost). */
export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/**
 * Suit le volume du micro : `onLevel` reçoit 0 à 1 ; `onEnd` signale la fin de la
 * phrase (`spoken`), ou que personne n'a parlé. Le seuil s'adapte au bruit de la
 * pièce. Retourne la fonction qui arrête l'écoute.
 */
function watchVoice(stream: MediaStream, onLevel: (level: number) => void, onEnd: (spoken: boolean) => void) {
  if (typeof AudioContext === 'undefined') return () => {}
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  let noise = 0.01
  let spokenMs = 0
  let quietMs = 0
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    const elapsed = now - last
    last = now
    analyser.getFloatTimeDomainData(samples)
    const volume = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)
    // Le bruit de fond descend vite et remonte lentement : une longue phrase ne le relève pas.
    noise = volume < noise ? volume * 0.3 + noise * 0.7 : Math.min(noise * 1.004, 0.05)
    const speaking = volume > Math.max(0.012, noise * 2.5)
    onLevel(Math.min(1, volume * 7))
    if (speaking) {
      spokenMs += elapsed
      quietMs = 0
    } else {
      quietMs += elapsed
    }
    const heard = spokenMs >= SPOKEN_MS
    if (heard ? quietMs >= SILENCE_MS : quietMs >= NOTHING_MS) onEnd(heard)
  }, SAMPLE_MS)
  return () => {
    clearInterval(timer)
    void context.close()
  }
}

/**
 * Enregistrement d'une question au micro. `start` ouvre le micro ; la question
 * part dès que la personne se tait (ou avec `stop`) : `onDone` reçoit le
 * fichier. `cancel` coupe le micro sans rien envoyer. `level` : volume (0 à 1).
 */
export function useRecorder(onDone: (audio: File) => void, onError: (message: string) => void) {
  const [recording, setRecording] = useState(false)
  const level = useRef(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const cancelled = useRef(false)
  /** Numéro de la demande de micro : une autorisation accordée après l'annulation est ignorée. */
  const attempt = useRef(0)
  const handlers = useRef({ onDone, onError })
  useEffect(() => {
    handlers.current = { onDone, onError }
  })

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }, [])

  const cancel = useCallback(() => {
    attempt.current += 1
    cancelled.current = true
    stop()
  }, [stop])

  const start = useCallback(async () => {
    if (recorder.current) return
    const mine = ++attempt.current
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      if (mine === attempt.current) handlers.current.onError('Micro refusé : autorisez-le dans votre navigateur, ou écrivez votre question.')
      return
    }
    const release = () => stream.getTracks().forEach((track) => track.stop())
    if (mine !== attempt.current) return release()

    const format = FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime))
    const current = new MediaRecorder(stream, format ? { mimeType: format.mime } : undefined)
    const chunks: Blob[] = []
    const started = Date.now()
    const limit = setTimeout(() => current.state === 'recording' && current.stop(), MAX_MS)
    cancelled.current = false
    recorder.current = current
    const unwatch = watchVoice(
      stream,
      (value) => {
        level.current = value
      },
      (spoken) => {
        if (current.state !== 'recording') return
        if (!spoken) {
          cancelled.current = true
          handlers.current.onError('Je n’ai rien entendu. Rapprochez-vous du micro et réessayez.')
        }
        current.stop()
      }
    )
    current.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    current.onstop = () => {
      clearTimeout(limit)
      unwatch()
      release()
      level.current = 0
      recorder.current = null
      setRecording(false)
      if (cancelled.current || Date.now() - started < MIN_MS || chunks.length === 0) return
      const type = current.mimeType || 'audio/webm'
      handlers.current.onDone(new File(chunks, `question.${format?.extension ?? 'webm'}`, { type }))
    }
    current.start()
    setRecording(true)
  }, [])

  // Page quittée : le micro se coupe.
  useEffect(() => cancel, [cancel])

  return { recording, level, start, stop, cancel }
}
