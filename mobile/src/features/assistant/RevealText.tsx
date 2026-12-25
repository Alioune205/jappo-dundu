import React, { useEffect, useState } from 'react'
import { type StyleProp, Text as RNText, type TextStyle } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

/** Rythme de l'écriture, et durée totale à ne pas dépasser pour une longue réponse. */
const WORD_MS = 55
const MAX_MS = 1600

/**
 * Réponse qui s'écrit mot après mot. Le texte entier est posé dès le départ,
 * la suite en transparent : rien ne se décale, et le lecteur d'écran lit tout.
 */
export function RevealText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const reduced = useReducedMotion()
  const words = text.split(/(?<=\s)/)
  const count = words.length
  const [shown, setShown] = useState(0)

  useEffect(() => {
    if (reduced) return
    const timer = setInterval(() => {
      setShown((value) => {
        if (value + 1 >= count) clearInterval(timer)
        return value + 1
      })
    }, Math.min(WORD_MS, MAX_MS / count))
    return () => clearInterval(timer)
  }, [reduced, count])

  if (reduced || shown >= count) return <RNText style={style}>{text}</RNText>
  return (
    <RNText style={style}>
      {words.slice(0, shown).join('')}
      <RNText style={{ color: 'transparent' }}>{words.slice(shown).join('')}</RNText>
    </RNText>
  )
}
