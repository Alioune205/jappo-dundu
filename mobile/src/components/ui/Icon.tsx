import React from 'react'
import Svg, { Circle, Path } from 'react-native-svg'
import { useTheme, type Palette } from '@/theme'

/**
 * Pictogrammes au trait (grille 24, trait 1,8, extrémités arrondies), dessinés
 * pour l'application : un seul jeu cohérent, sans police d'icônes à charger.
 */
const PATHS = {
  pulse: 'M3 12h4l2.2-5 3.6 10 2.4-5H21',
  alert: 'M12 4.5l8.5 15h-17zM12 10v4.5M12 17.2v.1',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  clock: 'M12 7.5V12l3 2',
  user: 'M5 19.5c1.3-3 3.9-4.5 7-4.5s5.7 1.5 7 4.5',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z',
  phone: 'M6.6 3.5h2.7l1.4 4.1-2 1.3a12 12 0 0 0 6.4 6.4l1.3-2 4.1 1.4v2.7a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z',
  route: 'M5 20l7-16 7 16-7-4z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  chevron: 'M9.5 6l6 6-6 6',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4',
  drop: 'M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z',
  logout: 'M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h9.5',
  edit: 'M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4',
  location: 'M12 3v3M12 18v3M3 12h3M18 12h3',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z',
  eyeOff: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM4.5 4.5l15 15',
  lock: 'M6.5 10.5h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5',
  arrowUp: 'M12 19V5.5M6 11.5l6-6 6 6',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  arrowUpRight: 'M7 17L17 7M9 7h8v8',
  card: 'M4.5 6h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3.5 10h17M7 14.5h4',
  history: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5V8H8M12 8v4l2.5 1.5',
  calendar: 'M5.5 6.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM4.5 10.5h15M9 4.5v4M15 4.5v4',
  shield: 'M12 3.5l7 3v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9v-5z',
  home: 'M4 10.5L12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z',
  qr: 'M4.5 4.5h5v5h-5zM14.5 4.5h5v5h-5zM4.5 14.5h5v5h-5zM14.5 14.5h2v2h-2zM18 18h1.5v1.5H18zM14.5 18.5h1M18.5 14.5v1',
  hospital: 'M4.5 20V8.5l7.5-4 7.5 4V20zM12 9.5v6M9 12.5h6M3 20h18',
  heart: 'M12 19.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z',
  award: 'M8.5 14l-1.5 6.5 5-2.5 5 2.5-1.5-6.5',
  menu: 'M4.5 7h15M4.5 12h15M4.5 17h10',
  sun: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  speaker: 'M4.5 9.5H8l4.5-4v13L8 14.5H4.5zM15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6',
  stop: 'M8 8h8v8H8z',
  mic: 'M9 6.5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 9.5h7M8.5 12.5h4.5',
  glass: 'M7 4h10l-1.4 15.1a1 1 0 0 1-1 .9H9.4a1 1 0 0 1-1-.9zM7.6 10h8.8',
  play: 'M8 5.5v13l10-6.5z',
  grid: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z',
  send: 'M20.5 3.5l-10 10M20.5 3.5l-6.5 17-3.5-7-7-3.5z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.3 15.3L20 20',
  link: 'M10 14a4.5 4.5 0 0 0 6.5.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5M14 10a4.5 4.5 0 0 0-6.5-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
  map: 'M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 4.5l-6 2zM9 4.5v13M15 6.5v13',
  help: 'M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.5M12 16.8v.1',
  expand: 'M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15',
  sliders: 'M4 6.5h8.5M16.5 6.5H20M4 12h3M11 12h9M4 17.5h10.5M18.5 17.5H20M14.5 4.5v4M9 10v4M16.5 15.5v4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
} as const

export type IconName = keyof typeof PATHS

/** Pictogrammes pleins (le triangle de lecture, comme dans les messageries). */
const FILLED: ReadonlySet<IconName> = new Set(['play'])

interface IconProps {
  name: IconName
  size?: number
  color?: keyof Palette
  strokeWidth?: number
}

export function Icon({ name, size = 22, color = 'fg', strokeWidth = 1.8 }: IconProps) {
  const { colors } = useTheme()
  const stroke = colors[color]
  const common = { stroke, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={PATHS[name]} {...common} fill={FILLED.has(name) ? stroke : 'none'} />
      {(name === 'clock' || name === 'help') && <Circle cx={12} cy={12} r={8.5} {...common} />}
      {name === 'user' && <Circle cx={12} cy={8.5} r={3.5} {...common} />}
      {name === 'pin' && <Circle cx={12} cy={10} r={2.3} {...common} />}
      {name === 'location' && <Circle cx={12} cy={12} r={5.5} {...common} />}
      {name === 'award' && <Circle cx={12} cy={9} r={5} {...common} />}
      {(name === 'eye' || name === 'eyeOff') && <Circle cx={12} cy={12} r={3} {...common} />}
      {name === 'sun' && <Circle cx={12} cy={12} r={4.5} {...common} />}
    </Svg>
  )
}
