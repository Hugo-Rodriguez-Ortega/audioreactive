import { AlphaFilter, RenderTexture, Texture, type FilterSystem, type RenderSurface } from 'pixi.js'
import { ShaderFilter } from './shader'

/**
 * Un filtro que recuerda su propia ENTRADA de hace un rato.
 *
 * Lo necesita el retardo escalonado de «Duplicar» (pedido por Hugo, punto 4 del
 * plan): cada columna de copias enseña la capa como estaba unos pasos antes.
 * El eco del motor (`EchoState`) no vale aquí: archiva la capa YA compuesta,
 * con toda su cadena, y lo que hace falta es lo que le llega a este filtro —lo
 * de debajo en la cadena, el fotograma de vídeo que tocaba—, no su salida.
 *
 * Mismo principio que el eco, eso sí: el pasado no se recalcula, se GUARDA.
 * Cada `espaciado` segundos de canción la entrada se copia a un anillo de
 * texturas; el shader lee de ahí. Un salto del reloj (scrub, arranque de un
 * export en mitad del tema) vacía el anillo, porque lo guardado ya no encadena
 * con lo de ahora; mientras se rellena, el shader enseña el presente.
 *
 * El número de ranuras es FIJO (`RANURAS`) y cada una va atada a su propio
 * sampler: cambiar texturas de sitio cada vez que avanza el anillo obligaría a
 * reconstruir el grupo de recursos en cada captura. En su lugar el shader
 * recibe cuál es la ranura más nueva y cuáles están llenas.
 */

/**
 * Pasos de retardo como mucho, más el presente.
 *
 * Eran 5 hasta el 2026-09-19; con el retardo COPIA A COPIA una rejilla 3×3 pide
 * 8, así que suben a 9 (diez samplers, más el de la entrada: WebGL2 garantiza
 * 16 por shader, así que cabe con margen). Las texturas se crean solo hasta el
 * paso que se use de verdad, que en 4K son 33 MB cada una.
 */
export const MAX_PASOS = 9
/**
 * Una ranura MÁS de las que se leen, y no justas: la captura de este fotograma
 * ya ha escrito encima de la más antigua cuando el shader lee, así que con las
 * justas el último paso enseña lo mismo que el anterior (medido con
 * `duplicar-retardo.mjs`, que pasa de tres columnas distintas a dos iguales).
 */
export const RANURAS = MAX_PASOS + 2

/** Declaraciones GLSL que necesita el shader que use el anillo. */
export const DELAY_GLSL = `
${Array.from({ length: RANURAS }, (_, i) => `uniform sampler2D uR${i};`).join('\n')}
uniform float uNuevo;
/** Cuántas ranuras hay en uso ahora mismo (las demás ni se han creado). */
uniform float uRanuras;
${Array.from({ length: RANURAS }, (_, i) => `uniform float uV${i};`).join('\n')}

/**
 * La entrada de hace \`paso\` capturas, en coordenada de filtro. Devuelve alfa
 * -1 si esa ranura todavía no tiene nada (quien llama decide qué enseñar).
 */
vec4 leerPasado(vec2 uv, float paso) {
    // El desplazamiento tiene que ser MÚLTIPLO de las ranuras en uso, que ahora
    // son variables: con una constante fija (12, de cuando eran 6) el índice se
    // iría de sitio en cuanto el anillo no midiera eso.
    float ranuras = max(1.0, uRanuras);
    float idx = mod(uNuevo - paso + ranuras * 4.0, ranuras);
${Array.from({ length: RANURAS - 1 }, (_, i) => `    if (idx < ${i}.5) return uV${i} > 0.5 ? texture(uR${i}, uv) : vec4(-1.0);`).join('\n')}
    return uV${RANURAS - 1} > 0.5 ? texture(uR${RANURAS - 1}, uv) : vec4(-1.0);
}
`

const UNIFORMES_ANILLO = {
  uNuevo: 0,
  uRanuras: RANURAS,
  ...Object.fromEntries(Array.from({ length: RANURAS }, (_, i) => [`uV${i}`, 0])),
} as Record<'uNuevo' | 'uRanuras' | `uV${number}`, number>
type ClaveAnillo = keyof typeof UNIFORMES_ANILLO

export class DelayRingFilter<K extends string = string> extends ShaderFilter<K | ClaveAnillo> {
  /** Instante de canción de ESTE fotograma (lo pone el efecto en `apply`). */
  ahora = 0
  /** Segundos entre capturas. 0 = sin retardo: no se guarda nada. */
  espaciado = 0
  /** Cuántos pasos hacia atrás se van a leer (el anillo guarda uno más). */
  pasos = 0

  private anillo: RenderTexture[] = []
  private tiempos: number[] = []
  private siguiente = 0
  private ultima = Number.NaN
  private espaciadoAnillo = Number.NaN
  private copiador = new AlphaFilter({ alpha: 1 })

  constructor(name: string, fragment: string, uniforms: Record<K, number>) {
    const vacias = Object.fromEntries(
      Array.from({ length: RANURAS }, (_, i) => [`uR${i}`, Texture.EMPTY.source]),
    )
    super(
      name,
      `${DELAY_GLSL}\n${fragment}`,
      { ...uniforms, ...UNIFORMES_ANILLO } as Record<K | ClaveAnillo, number>,
      {},
      false,
      vacias,
    )
  }

  override apply(
    filterManager: FilterSystem,
    input: Texture,
    output: RenderSurface,
    clearMode: boolean,
  ): void {
    if (this.espaciado > 0 && this.pasos > 0) this.capturar(filterManager, input)
    else this.olvidar()
    super.apply(filterManager, input, output, clearMode)
  }

  private capturar(filterManager: FilterSystem, input: Texture) {
    const fuente = input.source
    // Mismo tamaño y resolución que la textura del pool que llega: así la copia
    // cae con la misma disposición y el shader la lee con la MISMA coordenada.
    // Si cambia (otra calidad de previsualización, otro formato), lo guardado
    // ya no encaja y se rehace.
    // Solo las ranuras que se van a leer (más la de margen): cada textura en 4K
    // son 33 MB, y con un retardo de dos pasos no hay por qué reservar once.
    const quiere = Math.min(RANURAS, Math.max(2, Math.floor(this.pasos) + 2))
    const primera = this.anillo[0]
    if (
      !primera ||
      this.anillo.length !== quiere ||
      primera.source.width !== fuente.width ||
      primera.source.height !== fuente.height ||
      primera.source.resolution !== fuente.resolution
    ) {
      this.soltarAnillo()
      for (let i = 0; i < quiere; i++) {
        const rt = RenderTexture.create({
          width: fuente.width,
          height: fuente.height,
          resolution: fuente.resolution,
        })
        this.anillo.push(rt)
        this.tiempos.push(Number.NaN)
        this.resources[`uR${i}`] = rt.source
        this.resources[`uR${i}Sampler`] = rt.source.style
      }
      this.reiniciar()
    }

    this.set('uRanuras', this.anillo.length)
    const salto =
      !Number.isFinite(this.ultima) ||
      this.ahora < this.ultima ||
      this.ahora - this.ultima > this.espaciado * (this.pasos + 2)
    if (this.espaciadoAnillo !== this.espaciado || salto) this.reiniciar()

    if (!Number.isFinite(this.ultima) || this.ahora - this.ultima >= this.espaciado) {
      filterManager.applyFilter(this.copiador, input, this.anillo[this.siguiente], true)
      this.tiempos[this.siguiente] = this.ahora
      this.siguiente = (this.siguiente + 1) % this.anillo.length
      this.ultima = this.ahora
    }

    // El paso k lee la ranura (más nueva − k): el paso 1 es la captura ANTERIOR
    // a la más reciente, como en el eco, así que su edad está entre 1 y 2
    // espaciados. El paso 0 no pasa por aquí: es la entrada de ahora.
    this.set('uNuevo', (this.siguiente - 1 + this.anillo.length) % this.anillo.length)
    for (let i = 0; i < RANURAS; i++) {
      this.set(`uV${i}` as ClaveAnillo, Number.isFinite(this.tiempos[i]) ? 1 : 0)
    }
  }

  /** Sin retardo: nada que leer. El anillo se queda por si vuelve a hacer falta. */
  private olvidar() {
    for (let i = 0; i < RANURAS; i++) this.set(`uV${i}` as ClaveAnillo, 0)
    this.ultima = Number.NaN
  }

  private reiniciar() {
    for (let i = 0; i < this.tiempos.length; i++) this.tiempos[i] = Number.NaN
    this.siguiente = 0
    this.ultima = Number.NaN
    this.espaciadoAnillo = this.espaciado
  }

  private soltarAnillo() {
    for (let i = 0; i < RANURAS; i++) {
      this.resources[`uR${i}`] = Texture.EMPTY.source
      this.resources[`uR${i}Sampler`] = Texture.EMPTY.source.style
    }
    for (const rt of this.anillo) rt.destroy(true)
    this.anillo = []
    this.tiempos = []
  }

  override destroy() {
    this.soltarAnillo()
    this.copiador.destroy()
    super.destroy()
  }
}
