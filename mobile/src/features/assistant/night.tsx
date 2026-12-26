import React, { type ReactNode, useMemo } from 'react'
import { ThemeContext } from '@/context/ThemeContext'
import { palettes, type Palette, useTheme } from '@/theme'

/**
 * Jappo IA se passe toujours la nuit, quel que soit le thème choisi : un fond
 * presque noir où seule la voix est éclairée. Les cartes qui portent une
 * action (`Day`) restent blanches.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export const NIGHT: Palette = {
  ...palettes.dark,
  canvas: '#0C0406',
  surface: '#1B0B10',
  raised: 'rgba(255, 255, 255, 0.15)',
  line: 'rgba(255, 255, 255, 0.10)',
  lineStrong: 'rgba(255, 255, 255, 0.20)',
  fg: '#FFF6EC',
  muted: 'rgba(255, 246, 236, 0.74)',
  subtle: 'rgba(255, 255, 255, 0.65)',
  brand: palettes.light.brand,
  brandSoft: 'rgba(255, 255, 255, 0.12)',
}

export function Night({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const value = useMemo(() => ({ ...theme, scheme: 'dark' as const, colors: NIGHT }), [theme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function Day({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const value = useMemo(() => ({ ...theme, scheme: 'light' as const, colors: palettes.light }), [theme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
