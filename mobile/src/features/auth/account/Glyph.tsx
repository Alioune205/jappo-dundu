import React from 'react'
import Svg, { Circle, Path } from 'react-native-svg'
import { ACCOUNT } from './theme'

/** Pictogrammes au trait des écrans « Mon compte » (couleurs fixes, thème clair). */
const PATHS = {
  lock: 'M6.5 10.5h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z',
  eyeOff: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM4.5 4.5l15 15',
  chevronDown: 'M6 9l6 6 6-6',
  arrowRight: 'M4.5 12h15M13.5 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  user: 'M5 19.5c1.3-3 3.9-4.5 7-4.5s5.7 1.5 7 4.5',
} as const

export type GlyphName = keyof typeof PATHS

export function Glyph({
  name,
  size = 22,
  color = ACCOUNT.muted,
  strokeWidth = 1.8,
}: {
  name: GlyphName
  size?: number
  color?: string
  strokeWidth?: number
}) {
  const common = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={PATHS[name]} {...common} />
      {name === 'pin' && <Circle cx={12} cy={10} r={2.3} {...common} />}
      {(name === 'eye' || name === 'eyeOff') && <Circle cx={12} cy={12} r={3} {...common} />}
      {name === 'user' && <Circle cx={12} cy={8.5} r={3.5} {...common} />}
    </Svg>
  )
}

/** Drapeau du Sénégal : vert, jaune à étoile verte, rouge. */
export function SenegalFlag({ width = 30, height = 21 }: { width?: number; height?: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 30 21">
      <Path d="M3 0h7v21H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill="#00853F" />
      <Path d="M10 0h10v21H10z" fill="#FDEF42" />
      <Path d="M20 0h7a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3h-7z" fill="#E31B23" />
      <Path
        d="M15 6.2l1.12 3.45h3.63l-2.94 2.13 1.12 3.45L15 13.1l-2.93 2.13 1.12-3.45-2.94-2.13h3.63z"
        fill="#00853F"
      />
    </Svg>
  )
}
