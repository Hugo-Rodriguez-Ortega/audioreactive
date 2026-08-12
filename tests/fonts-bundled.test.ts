import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Que las fuentes de fábrica sean las que dicen ser.
 *
 * Este test existe por un fallo que no daba ningún error: las cinco fuentes
 * copiadas de `@fontsource` eran el trozo **latin-ext**, que empieza en U+0100 y
 * NO contiene la A–Z. Cargaban bien, `document.fonts.check()` las daba por
 * buenas, y cualquier palabra normal se dibujaba con la letra de repuesto — o
 * sea, elegir una fuente no cambiaba nada y parecía que el selector estaba roto.
 *
 * No se comprueba mirando dentro del `.woff2` (haría falta descomprimir Brotli y
 * parsear la tabla `cmap`) sino comparando BYTE A BYTE con el fichero de
 * `@fontsource` que toca. Es más estricto: además de cazar el trozo equivocado,
 * caza una copia a medias o un fichero editado a mano.
 */

const raiz = resolve(import.meta.dirname, '..')
const md5 = (p: string) => createHash('md5').update(readFileSync(p)).digest('hex')

/** De qué paquete y con qué patrón de nombre sale cada familia. */
const FAMILIAS: { nombre: string; origen: string }[] = [
  { nombre: 'Anton', origen: '@fontsource/anton/files/anton-{sub}-400-normal.woff2' },
  { nombre: 'Inter', origen: '@fontsource-variable/inter/files/inter-{sub}-wght-normal.woff2' },
  {
    nombre: 'JetBrainsMono',
    origen: '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-{sub}-wght-normal.woff2',
  },
  {
    nombre: 'PlayfairDisplay',
    origen: '@fontsource-variable/playfair-display/files/playfair-display-{sub}-wght-normal.woff2',
  },
  {
    nombre: 'SpaceGrotesk',
    origen: '@fontsource-variable/space-grotesk/files/space-grotesk-{sub}-wght-normal.woff2',
  },
]

const SUBSETS = ['latin', 'latin-ext'] as const

describe('las fuentes de fábrica', () => {
  for (const { nombre, origen } of FAMILIAS) {
    for (const sub of SUBSETS) {
      it(`${nombre}-${sub}.woff2 es el trozo «${sub}» de @fontsource`, () => {
        const nuestro = resolve(raiz, `src/assets/fonts/${nombre}-${sub}.woff2`)
        const suyo = resolve(raiz, 'node_modules', origen.replace('{sub}', sub))
        expect(existsSync(nuestro), `falta ${nombre}-${sub}.woff2`).toBe(true)
        expect(existsSync(suyo), `falta el original de ${nombre} (${sub})`).toBe(true)
        expect(md5(nuestro)).toBe(md5(suyo))
      })
    }
  }

  /*
    El trozo `latin` es el que trae la A–Z. Si alguien vuelve a dejar solo el
    otro, el fallo sería otra vez invisible: por eso se comprueba que ambos
    estén DECLARADOS, no solo que existan los ficheros.
  */
  it('las cinco declaran sus dos trozos', () => {
    const fuente = readFileSync(resolve(raiz, 'src/fonts/index.ts'), 'utf8')
    for (const { nombre } of FAMILIAS) {
      for (const sub of SUBSETS) {
        expect(fuente, `${nombre}-${sub} no se importa`).toContain(`${nombre}-${sub}.woff2`)
      }
    }
  })

  it('los rangos declarados son los de @fontsource', () => {
    const css = readFileSync(
      resolve(raiz, 'node_modules/@fontsource-variable/inter/index.css'),
      'utf8',
    )
    const fuente = readFileSync(resolve(raiz, 'src/fonts/index.ts'), 'utf8')
    for (const sub of SUBSETS) {
      const bloque = css
        .split('@font-face')
        .find((b: string) => b.includes(`inter-${sub}-wght-normal.woff2`))
      const rango = bloque?.match(/unicode-range:\s*([^;]+);/)?.[1].trim()
      expect(rango, `no se encontró el rango de ${sub}`).toBeTruthy()
      // El trozo `latin` tiene que empezar en U+0000: es lo que garantiza la A–Z.
      if (sub === 'latin') expect(rango!.startsWith('U+0000')).toBe(true)
      expect(fuente).toContain(rango!)
    }
  })
})
