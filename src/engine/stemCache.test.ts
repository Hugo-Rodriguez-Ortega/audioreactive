import { describe, expect, it } from 'vitest'
import { aInt16, deInt16 } from './stemCache'

describe('pistas a 16 bits', () => {
  it('redondea a la rejilla de 16 bits', () => {
    const x = Float32Array.from([0, 0.5, -0.25, 1e-6])
    const y = deInt16(aInt16(x))
    for (let i = 0; i < x.length; i++) expect(Math.abs(y[i] - x[i])).toBeLessThanOrEqual(0.5 / 32767)
  })

  it('ida y vuelta no pierde nada: una pista recién separada y una de disco son iguales', () => {
    const una = aInt16(Float32Array.from({ length: 64 }, (_, i) => Math.sin(i)))
    expect(aInt16(deInt16(una))).toEqual(una)
  })

  it('recorta lo que se sale de ±1 en vez de dar la vuelta', () => {
    expect([...deInt16(aInt16(Float32Array.from([1.5, -2])))]).toEqual([1, -1])
  })
})
