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

/** Pasos de retardo como mucho (más el presente). Seis samplers: cabe en cualquier GPU. */
export const MAX_PASOS = 5
export const RANURAS = MAX_PASOS + 1

/** Declaraciones GLSL que necesita el shader que use el anillo. */
export const DELAY_GLSL = `
uniform sampler2D uR0;
uniform sampler2D uR1;
uniform sampler2D uR2;
uniform sampler2D uR3;
uniform sampler2D uR4;
uniform sampler2D uR5;
uniform float uNuevo;
uniform float uV0;
uniform float uV1;
uniform float uV2;
uniform float uV3;
uniform float uV4;
uniform float uV5;

/**
 * La entrada de hace \`paso\` capturas, en coordenada de filtro. Devuelve alfa
 * -1 si esa ranura todavía no tiene nada (quien llama decide qué enseñar).
 */
vec4 leerPasado(vec2 uv, float paso) {
    float idx = mod(uNuevo - paso + 12.0, 6.0);
    if (idx < 0.5) return uV0 > 0.5 ? texture(uR0, uv) : vec4(-1.0);
    if (idx < 1.5) return uV1 > 0.5 ? texture(uR1, uv) : vec4(-1.0);
    if (idx < 2.5) return uV2 > 0.5 ? texture(uR2, uv) : vec4(-1.0);
    if (idx < 3.5) return uV3 > 0.5 ? texture(uR3, uv) : vec4(-1.0);
    if (idx < 4.5) return uV4 > 0.5 ? texture(uR4, uv) : vec4(-1.0);
    return uV5 > 0.5 ? texture(uR5, uv) : vec4(-1.0);
}
`

const UNIFORMES_ANILLO = {
  uNuevo: 0,
  uV0: 0,
  uV1: 0,
  uV2: 0,
  uV3: 0,
  uV4: 0,
  uV5: 0,
}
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
    const primera = this.anillo[0]
    if (
      !primera ||
      primera.source.width !== fuente.width ||
      primera.source.height !== fuente.height ||
      primera.source.resolution !== fuente.resolution
    ) {
      this.soltarAnillo()
      for (let i = 0; i < RANURAS; i++) {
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

    const salto =
      !Number.isFinite(this.ultima) ||
      this.ahora < this.ultima ||
      this.ahora - this.ultima > this.espaciado * (this.pasos + 2)
    if (this.espaciadoAnillo !== this.espaciado || salto) this.reiniciar()

    if (!Number.isFinite(this.ultima) || this.ahora - this.ultima >= this.espaciado) {
      filterManager.applyFilter(this.copiador, input, this.anillo[this.siguiente], true)
      this.tiempos[this.siguiente] = this.ahora
      this.siguiente = (this.siguiente + 1) % RANURAS
      this.ultima = this.ahora
    }

    // El paso k lee la ranura (más nueva − k): el paso 1 es la captura ANTERIOR
    // a la más reciente, como en el eco, así que su edad está entre 1 y 2
    // espaciados. El paso 0 no pasa por aquí: es la entrada de ahora.
    this.set('uNuevo', (this.siguiente - 1 + RANURAS) % RANURAS)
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
