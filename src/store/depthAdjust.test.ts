import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DEPTH_ADJUST,
  isDefaultDepthAdjust,
  normalizeDepthAdjust,
  remapDepth,
} from './depthAdjust'

describe('ajustes del mapa de profundidad', () => {
  it('sin ajuste, el mapa pasa tal cual', () => {
    expect(remapDepth(0.37, null)).toBe(0.37)
    expect(remapDepth(0.37, DEFAULT_DEPTH_ADJUST)).toBeCloseTo(0.37)
  })

  it('estira el tramo elegido a todo el rango', () => {
    const a = { far: 0.5, near: 0.75, invert: false, edge: 0 }
    expect(remapDepth(0.5, a)).toBeCloseTo(0)
    expect(remapDepth(0.625, a)).toBeCloseTo(0.5)
    expect(remapDepth(0.75, a)).toBeCloseTo(1)
  })

  it('lo que queda fuera se aplana en los extremos', () => {
    const a = { far: 0.5, near: 0.75, invert: false, edge: 0 }
    expect(remapDepth(0.1, a)).toBe(0)
    expect(remapDepth(0.99, a)).toBe(1)
  })

  it('invertir da la vuelta a lo que ya se ha estirado', () => {
    const a = { far: 0.5, near: 0.75, invert: true, edge: 0 }
    expect(remapDepth(0.5, a)).toBeCloseTo(1)
    expect(remapDepth(0.75, a)).toBeCloseTo(0)
  })

  it('con los extremos al revés, el mapa se invierte', () => {
    const a = { far: 1, near: 0, invert: false, edge: 0 }
    expect(remapDepth(0.25, a)).toBeCloseTo(0.75)
  })

  it('con los extremos pegados, corta en seco y no divide por cero', () => {
    const a = { far: 0.5, near: 0.5, invert: false, edge: 0 }
    expect(remapDepth(0.49, a)).toBe(0)
    expect(remapDepth(0.51, a)).toBe(1)
  })

  it('normaliza basura y descarta el ajuste que no ajusta nada', () => {
    expect(normalizeDepthAdjust(null)).toBeNull()
    expect(normalizeDepthAdjust({ far: 0, near: 1, invert: false })).toBeNull()
    expect(normalizeDepthAdjust({ far: -3, near: 9, invert: 'sí' })).toBeNull()
    expect(normalizeDepthAdjust({ far: 0.2, near: 0.8, invert: true })).toEqual({
      far: 0.2,
      near: 0.8,
      invert: true,
      edge: 0,
    })
  })

  it('reconoce el ajuste de siempre', () => {
    expect(isDefaultDepthAdjust(DEFAULT_DEPTH_ADJUST)).toBe(true)
    // Snapping the edges to the image is an adjustment too: it must not be lost.
    expect(isDefaultDepthAdjust({ ...DEFAULT_DEPTH_ADJUST, edge: 0.5 })).toBe(false)
    expect(normalizeDepthAdjust({ edge: 0.5 })).toEqual({ far: 0, near: 1, invert: false, edge: 0.5 })
    expect(isDefaultDepthAdjust({ far: 0, near: 0.9, invert: false, edge: 0 })).toBe(false)
  })
})
