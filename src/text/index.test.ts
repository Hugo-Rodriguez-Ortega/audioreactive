import { describe, expect, it } from 'vitest'
import { TEXT_PARAMS, buildTextStyle, textSignature } from './index'

/**
 * A text layer's conversions, with no browser.
 *
 * What is checked here is not «that it looks good» but the three translations
 * that make a text mean the same thing in any format: size against the SHORT
 * SIDE of the stage, letter spacing relative to the letter size, and line height
 * as a multiplier. If any of them were switched to canvas pixels, the same
 * project would look different in 16:9 than in 9:16, and exported at 4K its
 * outline would come out four times thinner.
 */

const valores = (extra: Record<string, number> = {}) => {
  const base: Record<string, number> = {}
  for (const p of TEXT_PARAMS) if (p.control !== 'text') base[p.key] = p.default
  return { ...base, ...extra }
}

describe('buildTextStyle', () => {
  it('mide el tamaño contra el lado CORTO de la mesa', () => {
    // 10 % of 400 (the short side) = 40 px, be the format landscape or portrait.
    const apaisado = buildTextStyle(valores({ size: 10 }), 'f', { width: 800, height: 400 })
    const vertical = buildTextStyle(valores({ size: 10 }), 'f', { width: 400, height: 800 })
    expect(apaisado.fontSize).toBe(40)
    expect(vertical.fontSize).toBe(40)
  })

  it('el interletraje va en % del tamaño de la letra', () => {
    const s = buildTextStyle(valores({ size: 10, tracking: 25 }), 'f', {
      width: 400,
      height: 400,
    })
    // 25 % of 40 px = 10 px. That way opening the spacing feels the same on a
    // big headline as on a small one.
    expect(s.letterSpacing).toBe(10)
  })

  it('el interlineado es un multiplicador del tamaño', () => {
    const s = buildTextStyle(valores({ size: 10, lineHeight: 1.5 }), 'f', {
      width: 400,
      height: 400,
    })
    expect(s.lineHeight).toBe(60)
  })

  it('pasa el grosor EXACTO, sin redondear a centenas', () => {
    // It is what lets a variable font gain weight continuously with the sound
    // instead of jumping from weight to weight.
    const s = buildTextStyle(valores({ weight: 437 }), 'f', { width: 400, height: 400 })
    expect(s.fontWeight).toBe('437')
  })

  it('sin ancho de caja no parte líneas', () => {
    const sin = buildTextStyle(valores({ wrap: 0 }), 'f', { width: 400, height: 400 })
    expect(sin.wordWrap).toBe(false)
    const con = buildTextStyle(valores({ wrap: 50 }), 'f', { width: 400, height: 400 })
    expect(con.wordWrap).toBe(true)
    expect(con.wordWrapWidth).toBe(200)
  })

  it('sin grosor de contorno no declara contorno', () => {
    expect(buildTextStyle(valores({ stroke: 0 }), 'f', { width: 400, height: 400 }).stroke)
      .toBeUndefined()
    const s = buildTextStyle(valores({ stroke: 2 }), 'f', { width: 400, height: 400 })
    // Also as a % of the short side: 2 % of 400 = 8 px.
    expect(s.stroke).toMatchObject({ width: 8 })
  })

  it('una alineación fuera de la lista cae al centro', () => {
    // It can arrive from a project written by a version with more options.
    const s = buildTextStyle(valores({ align: 9 }), 'f', { width: 400, height: 400 })
    expect(s.align).toBe('center')
  })
})

describe('textSignature', () => {
  const ctx = { width: 400, height: 400 }

  it('cambia al cambiar el contenido', () => {
    const a = textSignature('HOLA', valores(), 'f', ctx, 0)
    const b = textSignature('ADIÓS', valores(), 'f', ctx, 0)
    expect(a).not.toBe(b)
  })

  it('cambia al terminar de cargar una fuente', () => {
    /*
      This is the property that avoids the ugliest silent failure of the lot:
      the font takes a while to load, the text is rasterised with the fallback
      letter and, without this, it stays that way FOREVER. No error, no
      exception; just a headline in the wrong typeface.
    */
    const antes = textSignature('HOLA', valores(), 'f', ctx, 0)
    const despues = textSignature('HOLA', valores(), 'f', ctx, 1)
    expect(antes).not.toBe(despues)
  })

  it('cambia al cambiar el formato', () => {
    const cuadrado = textSignature('HOLA', valores(), 'f', ctx, 0)
    const vertical = textSignature('HOLA', valores(), 'f', { width: 400, height: 800 }, 0)
    expect(cuadrado).not.toBe(vertical)
  })

  it('aguanta el temblor por debajo de lo visible sin re-rasterizar', () => {
    // A modulated control never gives the same number twice. Without
    // quantising, every frame would trigger a fresh rasterisation that looks
    // identical on screen.
    const quieto = textSignature('HOLA', valores({ size: 14 }), 'f', ctx, 0)
    const tembloroso = textSignature('HOLA', valores({ size: 14.001 }), 'f', ctx, 0)
    expect(tembloroso).toBe(quieto)
    // But a change that IS visible, is visible.
    const mayor = textSignature('HOLA', valores({ size: 15 }), 'f', ctx, 0)
    expect(mayor).not.toBe(quieto)
  })
})
