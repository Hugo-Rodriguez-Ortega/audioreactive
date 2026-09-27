import { describe, expect, it } from 'vitest'
import { cuantizar } from './stemCache'

describe('cuantizar', () => {
  it('redondea a 16 bits: lo mismo que guarda la caché', () => {
    const x = Float32Array.from([0, 0.5, -0.25, 1e-6])
    const y = cuantizar(x)
    for (let i = 0; i < x.length; i++) expect(Math.abs(y[i] - x[i])).toBeLessThanOrEqual(0.5 / 32767)
    // Every value lands exactly on the 16-bit grid.
    for (const v of y) expect(Math.abs(v * 32767 - Math.round(v * 32767))).toBeLessThan(1e-2)
  })

  it('es idempotente: cuantizar lo ya cuantizado no cambia nada', () => {
    // It is what makes a fresh separation and a cached one give the same rows.
    const x = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i))
    const una = cuantizar(x)
    expect(cuantizar(una)).toEqual(una)
  })

  it('recorta lo que se sale de ±1 en vez de dar la vuelta', () => {
    const y = cuantizar(Float32Array.from([1.5, -2]))
    expect(y[0]).toBe(1)
    expect(y[1]).toBe(-1)
  })
})
