import { describe, expect, it } from 'vitest'
import { isRandomizable, randomSignal, withRandom } from './randomizer'
import { normalizeEffectRandom } from '../store/migrations'
import { DEFAULT_TEMPO, type EffectRandom } from '../store/tree'
import type { ParamDef } from '../effects/types'

/**
 * The per-effect randomizer. What must not break: that it is REPRODUCIBLE (the
 * export has to match the preview), that it only changes when the cycle turns
 * over, that each control draws its own value and that it never leaves its
 * range.
 */

const tempo = { ...DEFAULT_TEMPO(), bpm: 120, offset: 0 } // compás de 2 s
const azar = (patch: Partial<EffectRandom> = {}): EffectRandom => ({
  division: 1,
  amount: 50,
  smooth: false,
  ...patch,
})

describe('randomSignal', () => {
  it('es reproducible: el mismo instante da siempre lo mismo', () => {
    expect(randomSignal('fx1', 'a', azar(), tempo, 3.3)).toBe(randomSignal('fx1', 'a', azar(), tempo, 3.3))
  })

  it('va de −1 a 1', () => {
    for (let i = 0; i < 400; i++) {
      const v = randomSignal('fx1', 'a', azar(), tempo, i * 0.37)
      expect(v).toBeGreaterThanOrEqual(-1)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('sin deslizar, se queda quieto dentro del ciclo y cambia al pasar de compás', () => {
    const a = randomSignal('fx1', 'a', azar(), tempo, 0.1)
    expect(randomSignal('fx1', 'a', azar(), tempo, 1.9)).toBe(a)
    const cambios = new Set([0.1, 2.1, 4.1, 6.1, 8.1].map((t) => randomSignal('fx1', 'a', azar(), tempo, t)))
    expect(cambios.size).toBeGreaterThan(3)
  })

  it('cada mando y cada efecto sortea lo suyo', () => {
    const t = 5
    const valores = new Set([
      randomSignal('fx1', 'a', azar(), tempo, t),
      randomSignal('fx1', 'b', azar(), tempo, t),
      randomSignal('fx2', 'a', azar(), tempo, t),
    ])
    expect(valores.size).toBe(3)
  })

  it('deslizando no salta: dos instantes seguidos están cerca', () => {
    let anterior = randomSignal('fx1', 'a', azar({ smooth: true }), tempo, 0)
    for (let i = 1; i < 800; i++) {
      const v = randomSignal('fx1', 'a', azar({ smooth: true }), tempo, i * 0.01)
      expect(Math.abs(v - anterior)).toBeLessThan(0.05)
      anterior = v
    }
  })
})

describe('withRandom', () => {
  it('suma a los dos lados en % del recorrido', () => {
    expect(withRandom(50, 1, 20, 0, 100)).toBe(70)
    expect(withRandom(50, -1, 20, 0, 100)).toBe(30)
  })

  it('nunca se sale del recorrido', () => {
    expect(withRandom(95, 1, 50, 0, 100)).toBe(100)
    expect(withRandom(5, -1, 50, 0, 100)).toBe(0)
  })
})

describe('isRandomizable', () => {
  const def = (patch: Partial<ParamDef> = {}): ParamDef =>
    ({ key: 'k', label: 'k', min: 0, max: 1, step: 0.01, default: 0, amount: 0, amountMax: 100, ...patch }) as ParamDef
  it('solo los deslizadores numéricos', () => {
    expect(isRandomizable(def())).toBe(true)
    expect(isRandomizable(def({ control: 'color' }))).toBe(false)
    expect(isRandomizable(def({ control: 'options' }))).toBe(false)
    expect(isRandomizable(def({ control: 'ramp' }))).toBe(false)
  })
})

describe('normalizeEffectRandom', () => {
  it('lo que no es un objeto queda apagado', () => {
    expect(normalizeEffectRandom(undefined)).toBeNull()
    expect(normalizeEffectRandom(null)).toBeNull()
    expect(normalizeEffectRandom('sí')).toBeNull()
  })

  it('acota los números y rellena lo que falte', () => {
    expect(normalizeEffectRandom({ division: 0, amount: 900 })).toEqual({ division: 1, amount: 100, smooth: false })
    expect(normalizeEffectRandom({ division: 1000, amount: -5, smooth: true })).toEqual({
      division: 16,
      amount: 0,
      smooth: true,
    })
  })
})
