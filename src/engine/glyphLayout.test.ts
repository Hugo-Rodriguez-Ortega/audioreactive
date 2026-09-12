import { describe, expect, it } from 'vitest'
import { MAX_GLYPHS, atlasGrid, glyphSignature, quantizeWeight, splitGlyphs } from './glyphLayout'

/**
 * La tira de glifos de las Bolas, sin navegador.
 *
 * Lo caro de verdad (dibujar y subir la textura) solo pasa cuando cambia la
 * firma, así que lo que hay que vigilar es que la firma cambie cuando debe y
 * NO cambie cuando no: una firma demasiado fina redibuja en cada fotograma, y
 * una demasiado gruesa deja las letras viejas en pantalla.
 */

describe('splitGlyphs', () => {
  it('parte por caracteres visibles', () => {
    expect(splitGlyphs('AUDIO')).toEqual(['A', 'U', 'D', 'I', 'O'])
  })

  it('una cadena vacía no da ningún carácter', () => {
    expect(splitGlyphs('')).toEqual([])
  })

  it('no rompe un acento escrito con dos puntos de código', () => {
    // «e» + acento combinante: dos unidades, un solo carácter en pantalla.
    expect(splitGlyphs('éa')).toEqual(['é', 'a'])
  })

  it('no rompe un emoji compuesto', () => {
    const familia = '\u{1F468}‍\u{1F469}‍\u{1F467}'
    expect(splitGlyphs(`${familia}x`)).toEqual([familia, 'x'])
  })

  it('quita los saltos de línea pero conserva los espacios', () => {
    expect(splitGlyphs('A B\nC')).toEqual(['A', ' ', 'B', 'C'])
  })

  it('recorta al tope', () => {
    expect(splitGlyphs('x'.repeat(MAX_GLYPHS + 10))).toHaveLength(MAX_GLYPHS)
  })
})

describe('atlasGrid', () => {
  it('siempre cuadrada y potencia de dos', () => {
    expect([0, 1, 2, 4, 5, 16, 17, 64].map(atlasGrid)).toEqual([1, 1, 2, 2, 4, 4, 8, 8])
  })

  it('el tope cabe en la tira más grande', () => {
    const lado = atlasGrid(MAX_GLYPHS)
    expect(lado * lado).toBeGreaterThanOrEqual(MAX_GLYPHS)
    expect(lado).toBe(8)
  })
})

describe('glyphSignature', () => {
  const firma = (weight: number, generation = 0, font = 'b-inter', glyphs = ['A', 'B']) =>
    glyphSignature(glyphs, font, weight, generation)

  it('el temblor de un grosor modulado no obliga a redibujar', () => {
    expect(firma(400)).toBe(firma(403))
  })

  it('un cambio de grosor que se ve sí obliga', () => {
    expect(firma(400)).not.toBe(firma(410))
  })

  it('cambia al terminar de cargar una fuente', () => {
    expect(firma(400, 0)).not.toBe(firma(400, 1))
  })

  it('cambia con la fuente y con los caracteres', () => {
    expect(firma(400, 0, 'b-inter')).not.toBe(firma(400, 0, 'b-anton'))
    expect(firma(400, 0, 'b-inter', ['A', 'B'])).not.toBe(firma(400, 0, 'b-inter', ['AB']))
  })

  it('el grosor se queda dentro de lo que acepta CSS', () => {
    expect(quantizeWeight(0)).toBe(1)
    expect(quantizeWeight(2000)).toBe(1000)
  })
})
