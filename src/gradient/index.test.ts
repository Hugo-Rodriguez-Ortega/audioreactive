import { describe, expect, it } from 'vitest'
import { GRADIENT_PARAMS, GRADIENT_PRESETS, LUT_STEPS, buildGradientLut } from '.'
import { normalizeStops } from '../store/tree'

const px = (lut: Uint8ClampedArray, i: number) => [lut[i * 4], lut[i * 4 + 1], lut[i * 4 + 2]]

describe('buildGradientLut', () => {
  const bn = [
    { at: 0, color: 0x000000 },
    { at: 1, color: 0xffffff },
  ]

  it('the ends are exactly the end colours', () => {
    const lut = buildGradientLut(bn, 100)
    expect(px(lut, 0)).toEqual([0, 0, 0])
    expect(px(lut, LUT_STEPS - 1)).toEqual([255, 255, 255])
  })

  it('at full softness it is the plain linear blend', () => {
    const lut = buildGradientLut(bn, 100)
    const medio = px(lut, 128)[0]
    expect(medio).toBeGreaterThan(120)
    expect(medio).toBeLessThan(135)
  })

  it('at zero softness it becomes solid bands', () => {
    const lut = buildGradientLut(bn, 0)
    expect(px(lut, 100)).toEqual([0, 0, 0])
    expect(px(lut, 160)).toEqual([255, 255, 255])
  })

  it('less softness tightens the transition, it does not move it', () => {
    const suave = buildGradientLut(bn, 100)
    const dura = buildGradientLut(bn, 40)
    // Before the middle, darker; after it, lighter.
    expect(px(dura, 90)[0]).toBeLessThan(px(suave, 90)[0])
    expect(px(dura, 170)[0]).toBeGreaterThan(px(suave, 170)[0])
  })

  it('it is opaque everywhere', () => {
    const lut = buildGradientLut(GRADIENT_PRESETS[4].stops, 70)
    for (let i = 0; i < LUT_STEPS; i++) expect(lut[i * 4 + 3]).toBe(255)
  })

  it('past the first and last stop it holds their colour', () => {
    const lut = buildGradientLut(
      [
        { at: 0.25, color: 0xff0000 },
        { at: 0.75, color: 0x0000ff },
      ],
      100,
    )
    expect(px(lut, 10)).toEqual([255, 0, 0])
    expect(px(lut, 250)).toEqual([0, 0, 255])
  })
})

describe('the gradient registry', () => {
  it('every factory gradient survives normalisation unchanged', () => {
    for (const p of GRADIENT_PRESETS) expect(normalizeStops(p.stops)).toEqual(p.stops)
  })

  it('the keys are unique and there is exactly one ramp', () => {
    const keys = GRADIENT_PARAMS.map((p) => p.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(GRADIENT_PARAMS.filter((p) => p.control === 'ramp')).toHaveLength(1)
  })

  it('every numeric default is within its range', () => {
    for (const p of GRADIENT_PARAMS) {
      expect(p.default).toBeGreaterThanOrEqual(p.min)
      expect(p.default).toBeLessThanOrEqual(p.max)
    }
  })
})
