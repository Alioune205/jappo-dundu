import { useCallback, useEffect, useRef, useState } from 'react'

/** Une question dure quelques secondes ; au-delà, l'enregistrement s'arrête et part. */
const MAX_MS = 30_000
/** Un simple clic par erreur n'est pas une question. */
const MIN_MS = 400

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
 * Enregistrement d'une question au micro. `start` puis `stop` : `onDone`
 * reçoit le fichier. `cancel` coupe le micro sans rien envoyer.
 */
export function useRecorder(onDone: (audio: File) => void, onError: (message: string) => void) {
  const [recording, setRecording] = useState(false)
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
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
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
    current.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    current.onstop = () => {
      clearTimeout(limit)
      release()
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

  return { recording, start, stop, cancel }
}
