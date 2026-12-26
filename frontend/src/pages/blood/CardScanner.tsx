import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Modal } from '@/components/ui/Modal'

interface CardScannerProps {
  isOpen: boolean
  onClose: () => void
  /** Dit si le texte lu est bien une carte donneur ; les autres QR codes sont ignorés. */
  accepts: (value: string) => boolean
  onScan: (value: string) => void
}

/** Largeur d'analyse : assez pour lire un QR code tenu devant la caméra, sans ralentir le poste. */
const SCAN_WIDTH = 640
const SCAN_EVERY_MS = 200

const cameraErrorMessage = (err: unknown) => {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Caméra refusée. Autorisez-la dans le navigateur, ou saisissez le numéro de la carte.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'Aucune caméra trouvée sur ce poste. Saisissez le numéro de la carte.'
  if (name === 'NotReadableError') return 'La caméra est déjà utilisée par une autre application.'
  return 'Impossible d’ouvrir la caméra. Saisissez le numéro de la carte.'
}

/** Image de la caméra, analysée cinq fois par seconde. Monté seulement quand la fenêtre est ouverte. */
const ScannerView: React.FC<Pick<CardScannerProps, 'accepts' | 'onScan'>> = ({ accepts, onScan }) => {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [foreign, setForeign] = useState(false)

  const handleRead = useEffectEvent((value: string) => {
    if (accepts(value)) {
      onScan(value)
      return true
    }
    setForeign(true)
    return false
  })

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | undefined

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Ce navigateur ne donne pas accès à la caméra. Saisissez le numéro de la carte.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        const { default: jsQR } = await import('jsqr')
        const video = videoRef.current
        if (stopped || !video) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        video.srcObject = stream
        await video.play().catch(() => undefined)

        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return

        timer = setInterval(() => {
          if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return
          const scale = Math.min(1, SCAN_WIDTH / video.videoWidth)
          canvas.width = Math.round(video.videoWidth * scale)
          canvas.height = Math.round(video.videoHeight * scale)
          context.drawImage(video, 0, 0, canvas.width, canvas.height)
          const frame = context.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(frame.data, frame.width, frame.height)
          if (code?.data && handleRead(code.data)) clearInterval(timer)
        }, SCAN_EVERY_MS)
      } catch (err) {
        if (!stopped) setError(cameraErrorMessage(err))
      }
    }
    void start()

    return () => {
      stopped = true
      clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  if (error) return <p className="text-sm text-critical">{error}</p>

  return (
    <>
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} muted playsInline aria-label="Image de la caméra" className="h-full w-full object-cover" />
        {/* Cadre de visée */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-auto h-3/5 aspect-square rounded-xl border-2 border-white/80"
        />
      </div>
      <p className="text-xs text-muted" role="status">
        {foreign
          ? 'Ce code n’est pas une carte Jappo Dundu. Présentez le code de l’écran « Ma carte ».'
          : 'Placez le code de la carte du donneur dans le cadre.'}
      </p>
    </>
  )
}

/** Lecture de la carte donneur avec la caméra du poste (sans douchette). */
export const CardScanner: React.FC<CardScannerProps> = ({ isOpen, onClose, accepts, onScan }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="Scanner la carte" description="Écran « Ma carte » de l’application du donneur.">
    <ScannerView accepts={accepts} onScan={onScan} />
  </Modal>
)
