import { describe, expect, it } from 'vitest'
import {
  baseAt,
  copyKeyTime,
  keyIndexAt,
  moveKeyTime,
  neighbourKey,
  normalizeKeys,
  removeKeyAt,
  setKeyAt,
  toggleKey,
  valueAt,
  writeValue,
} from './keyframes'
import { DEFAULT_MODULATION, type Keyframe, type NumberParam } from './tree'

/**
 * Keyframes on a control's base value. What must not break: interpolation and
 * its endpoints, that writing a value into an animated control records a
 * keyframe (and into a fixed one, does not), and that removing the last one
 * leaves the control STILL at the value it had, with no jump.
 */

const k = (t: number, v: number, ease: Keyframe['ease'] = 'linear'): Keyframe => ({ t, v, ease })
const mando = (base: number, keys?: Keyframe[]): NumberParam => ({
  kind: 'number',
  base,
  mod: DEFAULT_MODULATION(0),
  ...(keys ? { keys } : {}),
})

describe('valueAt', () => {
  const keys = [k(1, 0), k(3, 10, 'smooth'), k(5, 0, 'hold'), k(7, 4)]
  it('antes del primero y después del último, el del extremo', () => {
    expect(valueAt(keys, 0)).toBe(0)
    expect(valueAt(keys, 99)).toBe(4)
  })
  it('lineal entre dos', () => {
    expect(valueAt(keys, 2)).toBe(5)
  })
  it('suave: pasa por la mitad en la mitad, pero sale despacio', () => {
    expect(valueAt(keys, 4)).toBeCloseTo(5)
    expect(valueAt(keys, 3.2)).toBeGreaterThan(9)
  })
  it('«hold» se queda hasta el siguiente', () => {
    expect(valueAt(keys, 6.9)).toBe(0)
    expect(valueAt(keys, 7)).toBe(4)
  })
  it('en el keyframe, su valor exacto', () => {
    expect(valueAt(keys, 3)).toBe(10)
  })
})

describe('baseAt', () => {
  it('sin keyframes manda la base', () => {
    expect(baseAt(mando(7), 3)).toBe(7)
  })
  it('con keyframes manda la animación', () => {
    expect(baseAt(mando(7, [k(0, 1), k(2, 3)]), 1)).toBe(2)
  })
})

describe('setKeyAt / removeKeyAt', () => {
  it('pone ordenado y sustituye el del mismo instante', () => {
    const a = setKeyAt([k(2, 1)], 1, 5)
    expect(a.map((x) => x.t)).toEqual([1, 2])
    const b = setKeyAt(a, 1.001, 9)
    expect(b).toHaveLength(2)
    expect(b[0].v).toBe(9)
  })
  it('sustituir conserva la curva', () => {
    expect(setKeyAt([k(1, 0, 'hold')], 1, 3)[0].ease).toBe('hold')
  })
  it('quita el del instante y deja el resto', () => {
    expect(removeKeyAt([k(1, 0), k(2, 1)], 1)).toEqual([k(2, 1)])
  })
})

describe('writeValue (auto-key)', () => {
  it('en un mando fijo cambia la base', () => {
    const p = writeValue(mando(1), 3, 5) as NumberParam
    expect(p.base).toBe(5)
    expect(p.keys).toBeUndefined()
  })
  it('en uno animado graba un keyframe en ese instante', () => {
    const p = writeValue(mando(1, [k(0, 0)]), 3, 5) as NumberParam
    expect(p.keys).toEqual([k(0, 0), k(3, 5)])
    expect(p.base).toBe(1)
  })
})

describe('toggleKey (el rombo)', () => {
  it('el primero se crea con el valor de ahora', () => {
    const p = toggleKey(mando(4), 2) as NumberParam
    expect(p.keys).toEqual([k(2, 4)])
  })
  it('en un mando animado, pone uno con el valor animado de ese instante', () => {
    const p = toggleKey(mando(0, [k(0, 0), k(4, 8)]), 1) as NumberParam
    expect(p.keys?.find((x) => x.t === 1)?.v).toBe(2)
  })
  it('sobre uno existente, lo quita', () => {
    const p = toggleKey(mando(0, [k(0, 0), k(4, 8)]), 4) as NumberParam
    expect(p.keys).toEqual([k(0, 0)])
  })
  it('al quitar el último, el mando se queda fijo en su valor, sin salto', () => {
    const p = toggleKey(mando(99, [k(2, 6)]), 2) as NumberParam
    expect(p.keys).toBeUndefined()
    expect(p.base).toBe(6)
  })
})

describe('navegación', () => {
  const keys = [k(1, 0), k(3, 0), k(5, 0)]
  it('anterior y siguiente, saltándose el de aquí', () => {
    expect(neighbourKey(keys, 3, -1)?.t).toBe(1)
    expect(neighbourKey(keys, 3, 1)?.t).toBe(5)
    expect(neighbourKey(keys, 0.5, -1)).toBeNull()
    expect(neighbourKey(keys, 5, 1)).toBeNull()
  })
  it('encuentra el de este instante con tolerancia de medio fotograma', () => {
    expect(keyIndexAt(keys, 3.004)).toBe(1)
    expect(keyIndexAt(keys, 3.02)).toBe(-1)
  })
})

describe('normalizeKeys', () => {
  it('ordena, quita basura y duplicados; vacío es sin animar', () => {
    expect(normalizeKeys([k(3, 1), { t: 'x', v: 1 }, k(1, 2), k(1.001, 5)])).toEqual([k(1, 2), k(3, 1)])
    expect(normalizeKeys([])).toBeUndefined()
    expect(normalizeKeys('no')).toBeUndefined()
  })
  it('una curva desconocida se lee como lineal', () => {
    expect(normalizeKeys([{ t: 0, v: 0, ease: 'rara' }])).toEqual([k(0, 0)])
  })
})

describe('moveKeyTime', () => {
  it('mueve el keyframe y reordena', () => {
    expect(moveKeyTime([k(1, 0), k(3, 1), k(5, 2)], 3, 6).map((x) => x.t)).toEqual([1, 5, 6])
  })
  it('si cae sobre otro, lo sustituye', () => {
    expect(moveKeyTime([k(1, 0), k(3, 1)], 3, 1)).toEqual([k(1, 1)])
  })
  it('sin keyframe en el origen no cambia nada', () => {
    expect(moveKeyTime([k(1, 0)], 2, 5)).toEqual([k(1, 0)])
  })
})

describe('copyKeyTime', () => {
  it('duplica el keyframe y deja el original', () => {
    expect(copyKeyTime([k(1, 5)], 1, 3)).toEqual([k(1, 5), k(3, 5)])
  })
  it('si cae sobre otro, lo sustituye', () => {
    expect(copyKeyTime([k(1, 5), k(3, 9)], 1, 3)).toEqual([k(1, 5), k(3, 5)])
  })
  it('sobre sí mismo no hace nada', () => {
    expect(copyKeyTime([k(1, 5)], 1, 1)).toEqual([k(1, 5)])
  })
  it('sin keyframe en el origen no cambia nada', () => {
    expect(copyKeyTime([k(1, 5)], 2, 4)).toEqual([k(1, 5)])
  })
})
