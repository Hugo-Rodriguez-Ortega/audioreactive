import { describe, expect, it } from 'vitest'
import { TEXT_PARAMS, buildTextStyle, textSignature } from './index'

/**
 * Las conversiones de una capa de texto, sin navegador.
 *
 * Lo que se comprueba aquí no es «que se vea bien» sino las tres traducciones
 * que hacen que un texto signifique lo mismo en cualquier formato: el tamaño
 * contra el LADO CORTO de la mesa, el interletraje relativo al tamaño de la
 * letra y el interlineado como multiplicador. Si alguna se cambia a píxeles del
 * lienzo, el mismo proyecto se vería distinto en 16:9 que en 9:16 y exportado a
 * 4K saldría con el contorno cuatro veces más fino.
 */

const valores = (extra: Record<string, number> = {}) => {
  const base: Record<string, number> = {}
  for (const p of TEXT_PARAMS) if (p.control !== 'text') base[p.key] = p.default
  return { ...base, ...extra }
}

describe('buildTextStyle', () => {
  it('mide el tamaño contra el lado CORTO de la mesa', () => {
    // 10 % de 400 (el lado corto) = 40 px, sea el formato apaisado o vertical.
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
    // 25 % de 40 px = 10 px. Así abrir el espaciado se siente igual en un
    // titular grande que en uno pequeño.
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
    // Es lo que permite que una fuente variable suba de grosor de forma
    // continua con el sonido en vez de saltar de peso en peso.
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
    // También en % del lado corto: 2 % de 400 = 8 px.
    expect(s.stroke).toMatchObject({ width: 8 })
  })

  it('una alineación fuera de la lista cae al centro', () => {
    // Puede llegar de un proyecto escrito por una versión con más opciones.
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
      Es la propiedad que evita el fallo silencioso más feo de todo esto: la
      fuente tarda en cargar, el texto se rasteriza con la letra de repuesto y,
      sin esto, se queda así PARA SIEMPRE. No hay error, no hay excepción; solo
      un titular con otra tipografía.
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
    // Un mando modulado nunca da dos veces el mismo número. Sin cuantizar, cada
    // fotograma dispararía un rasterizado nuevo que en pantalla no se distingue.
    const quieto = textSignature('HOLA', valores({ size: 14 }), 'f', ctx, 0)
    const tembloroso = textSignature('HOLA', valores({ size: 14.001 }), 'f', ctx, 0)
    expect(tembloroso).toBe(quieto)
    // Pero un cambio que SÍ se ve, se ve.
    const mayor = textSignature('HOLA', valores({ size: 15 }), 'f', ctx, 0)
    expect(mayor).not.toBe(quieto)
  })
})
