import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useTheme } from '@/theme'
import { mapHtml, type MapData } from './map'

/** U+2028 et U+2029 : valides en JSON, mais fins de ligne pour un vieux moteur JavaScript. */
const LINE_SEPARATORS = new RegExp('[\\u2028\\u2029]', 'g')

/** Ce que l'écran utilise de la WebView : sa page et l'injection de JavaScript. */
interface MapWebViewHandle {
  injectJavaScript: (script: string) => void
}
interface MapWebViewProps {
  ref: React.Ref<MapWebViewHandle>
  source: { html: string }
  originWhitelist: string[]
  onMessage: (event: WebViewMessageEvent) => void
  onError: () => void
  style?: StyleProp<ViewStyle>
  containerStyle?: StyleProp<ViewStyle>
  scrollEnabled?: boolean
  overScrollMode?: 'always' | 'content' | 'never'
  setSupportMultipleWindows?: boolean
  accessibilityLabel?: string
}
/**
 * Les types de react-native-webview 14 se réduisent à « never » avec ceux de
 * React Native 0.88 : on décrit ici les seules propriétés employées.
 */
const MapWebView = WebView as unknown as React.ComponentType<MapWebViewProps>

export interface CentersMapProps {
  data: MapData
  background: string
  /** Hauteur de carte cachée sous la fiche (mention des sources au-dessus). */
  bottomInset?: number
  onSelect: (id: string) => void
  /** Carte injoignable (hors connexion) : l'écran repasse en liste. */
  onError: () => void
  style?: StyleProp<ViewStyle>
}

/** Carte des centres sur téléphone : la page MapLibre dans une WebView (fonctionne dans Expo Go). */
export function CentersMap({ data, background, bottomInset = 0, onSelect, onError, style }: CentersMapProps) {
  const { scheme, colors } = useTheme()
  const ref = useRef<MapWebViewHandle>(null)
  const ready = useRef(false)
  const html = useMemo(() => mapHtml(scheme, colors.brand, background, bottomInset), [scheme, colors.brand, background, bottomInset])

  const push = useCallback(() => {
    if (!ready.current) return
    // JSON.stringify donne un littéral JavaScript valide ; U+2028/2029 échappés par prudence.
    const json = JSON.stringify(data).replace(LINE_SEPARATORS, (c) => `\\u${c.charCodeAt(0).toString(16)}`)
    ref.current?.injectJavaScript(`window.__jd && window.__jd.setData(${json}); true;`)
  }, [data])

  useEffect(push, [push])
  // Nouvelle page (thème changé) : on attend son « ready » avant de la remplir.
  useEffect(() => {
    ready.current = false
  }, [html])

  const onMessage = (event: WebViewMessageEvent) => {
    let message: { type?: string; id?: string }
    try {
      message = JSON.parse(event.nativeEvent.data)
    } catch {
      return
    }
    if (message.type === 'ready') {
      ready.current = true
      push()
    } else if (message.type === 'select' && message.id) onSelect(message.id)
    else if (message.type === 'error') onError()
  }

  return (
    <MapWebView
      ref={ref}
      source={{ html }}
      originWhitelist={['*']}
      onMessage={onMessage}
      onError={onError}
      style={[{ backgroundColor: background }, style]}
      containerStyle={style}
      scrollEnabled={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
      accessibilityLabel="Carte des centres de don et des hôpitaux"
    />
  )
}
