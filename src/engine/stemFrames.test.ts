import { describe, expect, it } from 'vitest'
import { STEM_FPS, filaEn, stemsUsados } from './stemModels'

describe('stemsUsados', () => {
  it('encuentra los instrumentos en cualquier rincón del documento', () => {
    // Effects, placement, a shape inside a group: the walk does not know where
    // controls live, so a new kind of control is found without touching it.
    const doc = [
      {
        effects: [{ params: { a: { mod: { kind: 'audio', amount: 50, stem: 'drums' } } } }],
        transform: { x: { mod: { kind: 'audio', amount: 10, stem: 'vocals' } } },
        children: [{ shape: { params: { r: { mod: { kind: 'audio', amount: 5, stem: 'bass' } } } } }],
      },
    ]
    expect([...stemsUsados(doc)].sort()).toEqual(['bass', 'drums', 'vocals'])
  })

  it('no cuenta la mezcla, el LFO ni un mando a cero', () => {
    const doc = [
      { a: { kind: 'audio', amount: 50 } },
      { b: { kind: 'lfo', amount: 50, lfoId: 'x' } },
      { c: { kind: 'audio', amount: 0, stem: 'other' } },
    ]
    expect(stemsUsados(doc).size).toBe(0)
  })
})

describe('filaEn', () => {
  const filas = Array.from({ length: 10 }, (_, i) => new Uint8Array([i]))

  it('lee la fila del instante', () => {
    expect(filaEn(filas, 3 / STEM_FPS)?.[0]).toBe(3)
  })

  it('antes del principio da la primera y pasado el final la última', () => {
    expect(filaEn(filas, -1)?.[0]).toBe(0)
    expect(filaEn(filas, 99)?.[0]).toBe(9)
  })

  it('sin filas no inventa nada', () => {
    expect(filaEn([], 1)).toBeNull()
  })
})
