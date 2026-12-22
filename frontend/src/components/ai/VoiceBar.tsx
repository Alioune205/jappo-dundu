import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, X } from 'lucide-react'

const BARS = 36

/** Micro ouvert : la voix se dessine en direct. La question part quand on touche « Envoyer ». */
export const VoiceBar: React.FC<{
  level: React.RefObject<number>
  onCancel: () => void
  onSend: () => void
}> = ({ level, onCancel, onSend }) => {
  const barsRef = useRef<HTMLDivElement>(null)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const clock = setInterval(() => setSeconds((s) => s + 1), 1000)
    const history = new Array<number>(BARS).fill(0)
    const draw = setInterval(() => {
      history.push(level.current ?? 0)
      history.shift()
      const bars = barsRef.current?.children
      if (bars) for (let i = 0; i < BARS; i++) (bars[i] as HTMLElement).style.scale = `1 ${Math.max(0.1, history[i])}`
    }, 70)
    return () => {
      clearInterval(clock)
      clearInterval(draw)
    }
  }, [level])

  return (
    <div className="ai-msg flex h-14 items-center gap-2 rounded-full bg-ink pl-2 pr-2 text-on-ink">
      <button
        type="button"
        onClick={onCancel}
        aria-label="Annuler la question parlée"
        title="Annuler"
        className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-ink/70 transition-colors hover:bg-white/10 hover:text-on-ink"
      >
        <X className="h-4.5 w-4.5" />
      </button>
      <div ref={barsRef} aria-hidden="true" className="flex h-7 min-w-0 flex-1 items-center justify-between overflow-hidden">
        {Array.from({ length: BARS }, (_, i) => (
          <span key={i} className="h-full w-[3px] shrink-0 rounded-full bg-on-ink transition-[scale] duration-75" style={{ scale: '1 0.1' }} />
        ))}
      </div>
      <span className="num w-9 shrink-0 text-right text-xs text-on-ink/70">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
      <button
        type="button"
        onClick={onSend}
        aria-label="Envoyer la question parlée"
        title="Envoyer"
        className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-on-ink text-ink transition-[scale] hover:scale-105 active:scale-95"
      >
        <ArrowUp className="h-4.5 w-4.5" />
      </button>
    </div>
  )
}
