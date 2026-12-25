import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { View } from 'react-native'
import { useTheme } from '@/theme'
import type { CentersMapProps } from './CentersMap'
import { mapHtml } from './map'

/** Carte des centres dans le navigateur : la même page MapLibre, dans une iframe. */
export function CentersMap({ data, background, bottomInset = 0, onSelect, onError, style }: CentersMapProps) {
  const { scheme, colors } = useTheme()
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const html = useMemo(() => mapHtml(scheme, colors.brand, background, bottomInset), [scheme, colors.brand, background, bottomInset])

  const push = useCallback(() => {
    if (ready.current) frame.current?.contentWindow?.postMessage(JSON.stringify({ __jdData: data }), '*')
  }, [data])

  useEffect(push, [push])
  useEffect(() => {
    ready.current = false
  }, [html])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Seuls les messages de notre carte comptent.
      if (event.source !== frame.current?.contentWindow || typeof event.data !== 'string') return
      let message: { type?: string; id?: string }
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (message.type === 'ready') {
        ready.current = true
        push()
      } else if (message.type === 'select' && message.id) onSelect(message.id)
      else if (message.type === 'error') onError()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [push, onSelect, onError])

  return (
    <View style={[{ backgroundColor: background }, style]}>
      <iframe
        ref={frame}
        srcDoc={html}
        title="Carte des centres de don et des hôpitaux"
        style={{ border: 0, width: '100%', height: '100%', display: 'block' }}
      />
    </View>
  )
}
