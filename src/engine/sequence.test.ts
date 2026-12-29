import { describe, expect, it } from 'vitest'
import { barajada, childIndex } from './sequence'

describe('childIndex in order', () => {
  it('walks the children and wraps around', () => {
    const seq = [0, 1, 2, 3, 4].map((c) => childIndex(c, 1, 3, false, 0.5))
    expect(seq).toEqual([0, 1, 2, 0, 1])
  })

  it('changes every N beats', () => {
    const seq = [0, 1, 2, 3, 4, 5].map((c) => childIndex(c, 2, 2, false, 0.5))
    expect(seq).toEqual([0, 0, 1, 1, 0, 0])
  })

  it('returns -1 with no children', () => {
    expect(childIndex(3, 1, 0, false, 0.5)).toBe(-1)
  })
})

describe('shuffled order', () => {
  it('shows every child once before repeating', () => {
    for (const n of [2, 5, 50]) {
      for (let ciclo = 0; ciclo < 3; ciclo++) {
        const orden = barajada(n, 0.42, ciclo)
        expect([...orden].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i))
      }
    }
    const primeros = Array.from({ length: 6 }, (_, c) => childIndex(c, 1, 6, true, 0.42))
    expect(new Set(primeros).size).toBe(6)
  })

  it('is stable for the same seed and cycle', () => {
    expect(barajada(8, 0.3, 2)).toEqual(barajada(8, 0.3, 2))
  })

  it('changes between seeds', () => {
    expect(barajada(8, 0.3, 0)).not.toEqual(barajada(8, 0.7, 0))
  })
})
