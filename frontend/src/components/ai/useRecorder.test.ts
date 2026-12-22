import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRecorder } from './useRecorder'

/** Volume entendu par le faux micro. */
let volume = 0

class FakeRecorder {
  static isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable?: (event: { data: Blob }) => void
  onstop?: () => void
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['voix']) })
    this.onstop?.()
  }
}

class FakeAudioContext {
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (samples: Float32Array) => samples.fill(volume) })
  createMediaStreamSource = () => ({ connect: () => {} })
  close = async () => {}
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

async function open() {
  const onDone = vi.fn()
  const onError = vi.fn()
  const { result } = renderHook(() => useRecorder(onDone, onError))
  await act(() => result.current.start())
  return { result, onDone, onError }
}

describe('Micro de Jappo IA', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } })
    volume = 0
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('attend que la personne envoie, même si elle réfléchit longtemps', async () => {
    const { result, onDone } = await open()
    volume = 0.3
    await wait(1_000)
    volume = 0
    await wait(40_000)
    expect(result.current.recording).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    act(() => result.current.stop())
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('n’envoie rien si personne n’a parlé', async () => {
    const { result, onDone, onError } = await open()
    await wait(10_000)
    expect(result.current.recording).toBe(true)
    act(() => result.current.stop())
    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('rien entendu'))
  })

  it('annule sans rien envoyer', async () => {
    const { result, onDone } = await open()
    volume = 0.3
    await wait(1_000)
    act(() => result.current.cancel())
    expect(onDone).not.toHaveBeenCalled()
    expect(result.current.recording).toBe(false)
  })
})
