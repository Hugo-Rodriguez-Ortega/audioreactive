import { describe, expect, it } from 'vitest'
import { barajada, childIndex, countAt, crossings, unidades } from './sequence'

describe('crossings', () => {
  it('fires once per upward crossing of the level', () => {
    const v = [0, 0.2, 0.9, 0.9, 0.3, 0.6, 0.1, 0.8]
    expect([...crossings(v, 1)]).toEqual([2, 5, 7])
  })

  it('does not fire while the control stays above the level', () => {
    expect([...crossings([0.9, 0.95, 0.99], 1)]).toEqual([])
  })

  it('measures time from the sample step', () => {
    expect([...crossings([0, 1], 0.02)]).toEqual([0.02])
  })
})

describe('countAt', () => {
  const cortes = Float64Array.from([1, 2, 2, 5])

  it('counts the changes at or before the instant', () => {
    expect(countAt(cortes, 0)).toBe(0)
    expect(countAt(cortes, 1)).toBe(1)
    expect(countAt(cortes, 2)).toBe(3)
    expect(countAt(cortes, 4.9)).toBe(3)
    expect(countAt(cortes, 10)).toBe(4)
  })

  it('is zero for an empty list', () => {
    expect(countAt(new Float64Array(0), 5)).toBe(0)
  })
})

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

describe('unidades', () => {
  it('leaves every visible child alone', () => {
    const hijos = [
      { id: 'a', visible: true, mascara: false },
      { id: 'b', visible: true, mascara: false },
    ]
    expect(unidades(hijos)).toEqual([['a'], ['b']])
  })

  it('joins a mask with the node it clips', () => {
    const hijos = [
      { id: 'a', visible: true, mascara: false },
      { id: 'm', visible: true, mascara: true },
      { id: 'b', visible: true, mascara: false },
    ]
    expect(unidades(hijos)).toEqual([['a'], ['m', 'b']])
  })

  it('skips hidden children, and a hidden mask does not clip', () => {
    const hijos = [
      { id: 'm', visible: false, mascara: true },
      { id: 'b', visible: true, mascara: false },
      { id: 'c', visible: false, mascara: false },
    ]
    expect(unidades(hijos)).toEqual([['b']])
  })
})
