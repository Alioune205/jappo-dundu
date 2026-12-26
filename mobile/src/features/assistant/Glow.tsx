/**
 * La lumière de Jappo IA, au bas de l'écran, derrière la barre : la vague vit
 * dans la barre et suit la voix du donneur, respire pendant que l'assistant
 * cherche, et bat pendant qu'il parle. Dessin : glowShader.ts.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import React, { useEffect, useRef, useState } from 'react'
import { PixelRatio, Platform, StyleSheet, View } from 'react-native'
import { type ExpoWebGLRenderingContext, GLView } from 'expo-gl'
import { useReducedMotion } from 'react-native-reanimated'
import { FRAGMENT, VERTEX } from './glowShader'
import { voiceMeter } from './voiceMeter'

export type GlowMode = 'rest' | 'listen' | 'think' | 'speak'

/** La barre, en points : position depuis le bas de l'écran. */
export interface BarFrame {
  x: number
  bottom: number
  width: number
  height: number
}

interface Scene {
  mode: GlowMode
  bar: BarFrame | null
  width: number
  still: boolean
}

const HEIGHT = 360
/** Deux pixels par point suffisent à un dégradé : les écrans très fins ne travaillent pas pour rien. */
const SCALE = Math.min(1, 2 / PixelRatio.get())
/** Une image à 60 par seconde. */
const FRAME_MS = 1000 / 60
/** Barre absente (accord du donneur affiché) : dessinée hors de l'écran. */
const AWAY: BarFrame = { x: -4000, bottom: -4000, width: 2, height: 2 }

/** Force de la vague selon le moment ; la voix de l'assistant n'est pas mesurée, elle est imitée. */
function strength(mode: GlowMode, t: number): number {
  switch (mode) {
    case 'listen':
      return 0.1 + 0.9 * voiceMeter.value
    case 'think':
      return 0.2 + 0.12 * Math.sin(t * 2.2)
    case 'speak':
      return 0.2 + 0.66 * Math.abs(Math.sin(t * 5.1)) * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.3 + 0.6)))
    case 'rest':
      return 0
  }
}

function program(gl: ExpoWebGLRenderingContext) {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }
  const result = gl.createProgram()!
  gl.attachShader(result, compile(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(result, compile(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(result)
  return gl.getProgramParameter(result, gl.LINK_STATUS) ? result : null
}

/** Lance le dessin et rend de quoi l'arrêter. */
function run(gl: ExpoWebGLRenderingContext, scene: () => Scene): () => void {
  const shader = program(gl)
  if (!shader) return () => undefined
  gl.useProgram(shader)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(shader, 'a')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  const at = (name: string) => gl.getUniformLocation(shader, name)
  const [uR, uP, uT, uN, uL, uD] = ['uR', 'uP', 'uT', 'uN', 'uL', 'uD'].map(at)

  let request = 0
  let before = 0
  let time = 5
  let force = 0
  let light = 0
  let even = false

  const draw = (now: number) => {
    request = requestAnimationFrame(draw)
    const { mode, bar, width, still } = scene()
    const lit = mode === 'rest' ? 0 : 1
    // Au repos, le filet de lumière est lent : une image sur deux suffit.
    even = !even
    if (even && lit === 0 && light === 0 && force < 0.01) return
    const w = gl.drawingBufferWidth
    const h = gl.drawingBufferHeight
    const step = before ? Math.min(3, (now - before) / FRAME_MS) : 1
    before = now
    if (w < 2 || h < 2 || width < 1) return
    if (still) {
      light = lit
      force = lit * 0.4
    } else {
      const target = strength(mode, now / 1000)
      force += (target - force) * Math.min(1, (target > force ? 0.16 : 0.07) * step)
      light += Math.sign(lit - light) * Math.min(Math.abs(lit - light), 0.03 * step)
      // La voix entraîne la vague : elle avance un peu plus vite quand on parle.
      time += (step * FRAME_MS) / 1000 + force * 0.022 * step
    }
    const { x, bottom, width: long, height } = bar ?? AWAY
    gl.viewport(0, 0, w, h)
    gl.uniform2f(uR, w, h)
    gl.uniform4f(uP, x, bottom, long, height)
    gl.uniform1f(uD, w / width)
    gl.uniform1f(uT, time)
    gl.uniform1f(uN, force)
    gl.uniform1f(uL, light * light * (3 - 2 * light))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.endFrameEXP()
  }
  request = requestAnimationFrame(draw)
  return () => cancelAnimationFrame(request)
}

/** Un vieux navigateur peut ne pas savoir dessiner : la barre reste alors un simple bloc sombre. */
function canDraw() {
  if (Platform.OS !== 'web') return true
  try {
    return document.createElement('canvas').getContext('webgl') !== null
  } catch {
    return false
  }
}

export function Glow({ mode, bar, width }: { mode: GlowMode; bar: BarFrame | null; width: number }) {
  const still = useReducedMotion()
  const [drawable] = useState(canDraw)
  const scene = useRef<Scene>({ mode, bar, width, still })
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    scene.current = { mode, bar, width, still }
  }, [mode, bar, width, still])
  useEffect(() => () => stop.current?.(), [])

  const start = (gl: ExpoWebGLRenderingContext) => {
    stop.current?.()
    stop.current = run(gl, () => scene.current)
  }

  return (
    <View pointerEvents="none" style={styles.area} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {drawable ? (
        <GLView
          style={{ width: width * SCALE, height: HEIGHT * SCALE, transformOrigin: 'left top', transform: [{ scale: 1 / SCALE }] }}
          msaaSamples={0}
          onContextCreate={start}
        />
      ) : bar ? (
        <View style={[styles.plain, { left: bar.x, bottom: bar.bottom, width: bar.width, height: bar.height }]} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  area: { position: 'absolute', left: 0, right: 0, bottom: 0, height: HEIGHT, overflow: 'hidden' },
  plain: { position: 'absolute', borderRadius: 38, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.2)', backgroundColor: '#2A0D13' },
})
