import { AlphaFilter, RenderTexture, Texture, type FilterSystem, type RenderSurface } from 'pixi.js'
import { ShaderFilter } from './shader'

/**
 * A filter that remembers its own INPUT from a while back.
 *
 * «Duplicar»'s staggered delay needs it (asked for by Hugo, item 4 of the
 * plan): each column of copies shows the layer as it was a few steps earlier.
 * The engine's echo (`EchoState`) is no good here: it archives the layer ALREADY
 * composed, with its whole chain, and what is needed is what reaches this filter
 * — what is below it in the chain, the video frame that was due — not its
 * output.
 *
 * The same principle as the echo, mind: the past is not recomputed, it is
 * STORED. Every `espaciado` seconds of song the input is copied into a ring of
 * textures; the shader reads from there. A jump of the clock (a scrub, the start
 * of an export mid-track) empties the ring, because what is stored no longer
 * joins up with the present; while it fills, the shader shows the present.
 *
 * The number of slots is FIXED (`RANURAS`) and each is bound to its own sampler:
 * moving textures around every time the ring advances would mean rebuilding the
 * resource group on every capture. Instead the shader is told which slot is the
 * newest and which are full.
 */

/**
 * Delay steps at most, plus the present.
 *
 * It was 5 until 2026-09-19; with the COPY-TO-COPY delay a 3×3 grid asks for 8,
 * so they go up to 9 (ten samplers, plus the input's: WebGL2 guarantees 16 per
 * shader, so it fits with room to spare). The textures are only created up to
 * the step actually used, which at 4K is 33 MB each.
 */
export const MAX_PASOS = 9
/**
 * ONE slot more than are read, and not exactly as many: this frame's capture has
 * already written over the oldest by the time the shader reads, so with exactly
 * as many the last step shows the same as the previous one (measured with
 * `duplicar-retardo.mjs`, which goes from three distinct columns to two
 * identical ones).
 */
export const RANURAS = MAX_PASOS + 2

/** The GLSL declarations a shader using the ring needs. */
export const DELAY_GLSL = `
${Array.from({ length: RANURAS }, (_, i) => `uniform sampler2D uR${i};`).join('\n')}
uniform float uNuevo;
/** How many slots are in use right now (the rest have not even been created). */
uniform float uRanuras;
${Array.from({ length: RANURAS }, (_, i) => `uniform float uV${i};`).join('\n')}

/**
 * The input from \`paso\` captures ago, in filter coordinates. It returns alpha
 * -1 if that slot holds nothing yet (the caller decides what to show).
 */
vec4 leerPasado(vec2 uv, float paso) {
    // The offset has to be a MULTIPLE of the slots in use, which are now
    // variable: with a fixed constant (12, from when there were 6) the index
    // would go off as soon as the ring was not that size.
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
  /** THIS frame's song instant (the effect sets it in `apply`). */
  ahora = 0
  /** Seconds between captures. 0 = no delay: nothing is stored. */
  espaciado = 0
  /** How many steps back are going to be read (the ring stores one more). */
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
    // The same size and resolution as the incoming pooled texture: that way the
    // copy lands with the same layout and the shader reads it with the SAME
    // coordinate. If it changes (another preview quality, another format), what
    // is stored no longer fits and is rebuilt.
    // Only the slots that are going to be read (plus the spare one): each
    // texture at 4K is 33 MB, and with a two-step delay there is no reason to
    // reserve eleven.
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

    // Step k reads slot (newest − k): step 1 is the capture BEFORE the most
    // recent one, as in the echo, so its age is between 1 and 2 spacings. Step 0
    // does not come through here: it is the present input.
    this.set('uNuevo', (this.siguiente - 1 + this.anillo.length) % this.anillo.length)
    for (let i = 0; i < RANURAS; i++) {
      this.set(`uV${i}` as ClaveAnillo, Number.isFinite(this.tiempos[i]) ? 1 : 0)
    }
  }

  /** No delay: nothing to read. The ring stays in case it is needed again. */
  private olvidar() {
    for (let i = 0; i < RANURAS; i++) this.set(`uV${i}` as ClaveAnillo, 0)
    this.ultima = Number.NaN
  }

  /** Forgets what is stored. */
  reiniciar() {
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
