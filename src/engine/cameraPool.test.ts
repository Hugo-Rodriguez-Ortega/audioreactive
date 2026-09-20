import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCameraPool } from './cameraPool'

/**
 * The camera pool, with fake timers.
 *
 * What is watched is what you notice on the workbench: that the camera light
 * does not blink when deleting and undoing, that two layers do not open the
 * same camera twice, that a failure does not stick around, and that it is
 * switched off in the end.
 */

const falsa = () => {
  const pista = { stop: vi.fn(), addEventListener: vi.fn() }
  const stream = { getTracks: () => [pista], getVideoTracks: () => [pista] } as unknown as MediaStream
  return { stream, pista }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createCameraPool', () => {
  it('dos peticiones a la vez abren la cámara una sola vez', async () => {
    const { stream } = falsa()
    const open = vi.fn(async () => stream)
    const pool = createCameraPool({ open })
    const [a, b] = await Promise.all([pool.acquire('cam'), pool.acquire('cam')])
    expect(open).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(pool.stats()).toEqual({ entries: 1, active: 1 })
  })

  it('soltar apaga tras el margen, no antes', async () => {
    const { stream, pista } = falsa()
    const pool = createCameraPool({ open: async () => stream, releaseDelayMs: 1500 })
    await pool.acquire('cam')
    pool.release('cam')
    await vi.advanceTimersByTimeAsync(1000)
    expect(pista.stop).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(600)
    expect(pista.stop).toHaveBeenCalled()
    expect(pool.stats().entries).toBe(0)
  })

  it('borrar y deshacer dentro del margen reutiliza la cámara sin apagarla', async () => {
    const { stream, pista } = falsa()
    const open = vi.fn(async () => stream)
    const pool = createCameraPool({ open })
    await pool.acquire('cam')
    pool.release('cam')
    await vi.advanceTimersByTimeAsync(500)
    await pool.acquire('cam')
    await vi.advanceTimersByTimeAsync(5000)
    expect(open).toHaveBeenCalledTimes(1)
    expect(pista.stop).not.toHaveBeenCalled()
  })

  it('con dos capas, soltar una no apaga la de la otra', async () => {
    const { stream, pista } = falsa()
    const pool = createCameraPool({ open: async () => stream })
    await pool.acquire('cam')
    await pool.acquire('cam')
    pool.release('cam')
    await vi.advanceTimersByTimeAsync(5000)
    expect(pista.stop).not.toHaveBeenCalled()
  })

  it('un fallo no se queda guardado', async () => {
    const { stream } = falsa()
    const open = vi
      .fn<(id: string) => Promise<MediaStream>>()
      .mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }))
      .mockResolvedValueOnce(stream)
    const pool = createCameraPool({ open })
    await expect(pool.acquire('cam')).rejects.toThrow('x')
    await expect(pool.acquire('cam')).resolves.toBe(stream)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('adoptar la cámara que abrió el botón evita abrirla otra vez', async () => {
    const { stream, pista } = falsa()
    const open = vi.fn(async () => falsa().stream)
    const pool = createCameraPool({ open })
    pool.adopt('cam', stream)
    await expect(pool.acquire('cam')).resolves.toBe(stream)
    expect(open).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(pista.stop).not.toHaveBeenCalled()
  })

  it('una adoptada que nadie reclama se apaga', async () => {
    const { stream, pista } = falsa()
    const pool = createCameraPool({ open: async () => stream })
    pool.adopt('cam', stream)
    await vi.advanceTimersByTimeAsync(2000)
    expect(pista.stop).toHaveBeenCalled()
  })

  it('stopAll lo apaga todo al momento', async () => {
    const { stream, pista } = falsa()
    const pool = createCameraPool({ open: async () => stream })
    await pool.acquire('cam')
    pool.stopAll()
    await vi.advanceTimersByTimeAsync(0)
    expect(pista.stop).toHaveBeenCalled()
    expect(pool.stats()).toEqual({ entries: 0, active: 0 })
  })
})
