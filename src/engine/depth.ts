import { Texture } from 'pixi.js'

/**
 * El mapa de PROFUNDIDAD de una foto o de un vídeo (punto 10 del plan).
 *
 * Depth Anything V2 Small (Apache-2.0) con transformers.js, sobre WebGPU si el
 * navegador lo tiene y sobre WASM si no (ver `docs/SPIKE-DEPTH-MAP.md`: ~0,2 s
 * con la GPU del Mac, ~6 s sin ella). Se calcula UNA vez por foto y se guarda:
 * los efectos de profundidad solo leen la textura.
 *
 * La librería se carga a demanda, en su propio trozo: quien no use estos
 * efectos no descarga nada. El modelo (~50 MB) se baja de Hugging Face la
 * primera vez y el navegador lo guarda en su caché.
 *
 * El mapa va de 0 (lejos) a 1 (cerca), normalizado por imagen: el modelo da una
 * profundidad RELATIVA, sin metros, y así «Foco al 0,8» significa lo mismo en
 * cualquier imagen.
 *
 * **Vídeo (2026-09-19):** un mapa por fotograma, con `VideoDepth`. En la vista
 * previa se calcula a 252 px y de forma asíncrona (el mapa puede ir uno o dos
 * fotogramas por detrás, lo que no se nota); al exportar se calcula a 518 px y
 * el bucle ESPERA a cada uno, así que el fichero sale exacto. Cada fotograma se
 * normaliza solo (nada de medias con los anteriores): el mapa depende solo del
 * fotograma, que es lo que mantiene el export determinista.
 */

export type DepthStatus = 'loading' | 'ready' | 'error'

interface Entrada {
  status: DepthStatus
  texture: Texture | null
  promesa: Promise<void>
}

const MODELO = 'onnx-community/depth-anything-v2-small'
/**
 * Lado largo de la entrada al modelo, en píxeles (el procesador lo redondea a
 * múltiplos de 14). Medido en el Mac de Hugo: 518 → ~160 ms por fotograma,
 * 252 → ~35 ms (ver `docs/SPIKE-DEPTH-MAP.md`). Por eso la vista previa de
 * vídeo baja a 252 y el export se queda en la calidad de serie.
 */
export const DEPTH_FULL = 518
export const DEPTH_PREVIEW = 252
/** Cada cuánto vídeo, como mucho, se rehace el mapa en la vista previa. */
const PASO_PREVIA = 0.06
const cache = new Map<string, Entrada>()
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((cb) => cb())

/**
 * Quién se queda con un mapa recién calculado (la sesión, para guardarlo en el
 * proyecto). Se avisa con el LIENZO, no con la textura: quien guarda quiere
 * bytes, no GPU.
 */
let alCalcular: ((url: string, lienzo: HTMLCanvasElement) => void) | null = null

export function onDepthComputed(cb: ((url: string, lienzo: HTMLCanvasElement) => void) | null) {
  alCalcular = cb
}

/** Avisa cuando cambia el estado de algún mapa (para la interfaz). */
export function subscribeDepth(cb: () => void): () => void {
  oyentes.add(cb)
  return () => oyentes.delete(cb)
}

export function depthStatus(url: string): DepthStatus | null {
  return cache.get(url)?.status ?? null
}

/** La textura del mapa, o `null` si todavía no está (o falló). */
export function depthTexture(url: string): Texture | null {
  return cache.get(url)?.texture ?? null
}

/** Espera a todos los mapas pedidos: el export no puede empezar sin ellos. */
export async function depthReady(): Promise<void> {
  await Promise.all([...cache.values()].map((e) => e.promesa))
}

/** El mapa que devuelve el modelo: un byte por píxel, ya de 0 a 255. */
interface Mapa {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

type Estimador = ((img: unknown) => Promise<{ depth: Mapa }>) & {
  processor?: { image_processor?: { size?: { width: number; height: number } } }
}

let pipeline: Promise<Estimador> | null = null

function cargarModelo() {
  if (!pipeline) {
    pipeline = (async () => {
      const tf = await import('@huggingface/transformers')
      const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator
      try {
        return (await tf.pipeline('depth-estimation', MODELO, gpu ? { device: 'webgpu', dtype: 'fp16' } : { dtype: 'q8' })) as never
      } catch {
        // Hay `navigator.gpu` pero sin adaptador (o el WebGPU falla): WASM.
        return (await tf.pipeline('depth-estimation', MODELO, { dtype: 'q8' })) as never
      }
    })()
  }
  return pipeline
}

/**
 * Las estimaciones van de una en una.
 *
 * Hay un solo modelo cargado y el tamaño de entrada se le cambia justo antes de
 * cada llamada: si dos capas de vídeo pidieran su mapa a la vez, la segunda le
 * cambiaría el tamaño a la primera a mitad de camino. Encolar también evita que
 * la vista previa amontone trabajo en la GPU.
 */
let cola: Promise<unknown> = Promise.resolve()

/**
 * Sustituto del modelo, para los tests: así no hay que descargar 50 MB ni
 * depender de la GPU de la máquina donde corran. Recibe lo mismo que el modelo
 * y devuelve un mapa.
 */
let doble: ((entrada: unknown, size: number) => Mapa) | null = null

export function setDepthStub(fn: ((entrada: unknown, size: number) => Mapa) | null) {
  doble = fn
}

async function estimar(imagen: unknown, size: number): Promise<Mapa> {
  const siguiente = cola.then(async () => {
    if (doble) return doble(imagen, size)
    const modelo = await cargarModelo()
    // El procesador de los DPT conserva la proporción y redondea a múltiplos de
    // 14: basta con decirle el lado y él calcula el otro.
    const tam = modelo.processor?.image_processor
    if (tam) tam.size = { width: size, height: size }
    const { depth } = await modelo(imagen)
    return depth
  })
  cola = siguiente.catch(() => {})
  return siguiente
}

/**
 * Pasa el mapa (un byte por píxel) a un lienzo en gris.
 *
 * El modelo ya devuelve cada mapa normalizado de 0 a 255 sobre SU imagen, así
 * que aquí solo se reparte el valor en los tres canales.
 */
function aLienzo(depth: Mapa, lienzo: HTMLCanvasElement) {
  lienzo.width = depth.width
  lienzo.height = depth.height
  const ctx = lienzo.getContext('2d')!
  const pix = ctx.createImageData(depth.width, depth.height)
  for (let i = 0; i < depth.data.length; i++) {
    const g = depth.data[i]
    pix.data[i * 4] = g
    pix.data[i * 4 + 1] = g
    pix.data[i * 4 + 2] = g
    pix.data[i * 4 + 3] = 255
  }
  ctx.putImageData(pix, 0, 0)
}

/** Un mapa ya hecho a mano (los tests lo usan para no descargar el modelo). */
export function setDepthMap(url: string, canvas: HTMLCanvasElement | OffscreenCanvas) {
  cache.get(url)?.texture?.destroy(true)
  cache.set(url, { status: 'ready', texture: Texture.from(canvas as HTMLCanvasElement), promesa: Promise.resolve() })
  avisar()
}

/** Pide el mapa de una foto. Idempotente: la segunda vez devuelve lo mismo. */
export function requestDepth(url: string): void {
  if (cache.has(url)) return
  const entrada: Entrada = { status: 'loading', texture: null, promesa: Promise.resolve() }
  cache.set(url, entrada)
  avisar()
  entrada.promesa = (async () => {
    try {
      // Con el doble de los tests no se carga la librería (ni su trozo).
      const img = doble ? url : await (await import('@huggingface/transformers')).RawImage.fromURL(url)
      const depth = await estimar(img, DEPTH_FULL)
      const lienzo = document.createElement('canvas')
      aLienzo(depth, lienzo)
      if (cache.get(url) !== entrada) return
      entrada.texture = Texture.from(lienzo)
      entrada.status = 'ready'
      // Calcularlo cuesta segundos: quien sepa a qué capa pertenece lo guarda.
      alCalcular?.(url, lienzo)
    } catch (error) {
      console.warn('No se pudo calcular la profundidad:', error)
      entrada.status = 'error'
    }
    avisar()
  })()
}

/**
 * El mapa de profundidad de un VÍDEO, fotograma a fotograma.
 *
 * Una instancia por capa de vídeo con efectos de profundidad; el motor la crea
 * y la suelta en `ensureDepth`. Dos formas de usarla, por eso hay dos métodos:
 *
 * - **Vista previa** (`refresh`): se lanza el cálculo y se sigue dibujando. Si
 *   ya hay uno en marcha no se encola otro, así que con un vídeo a 30 fps y
 *   ~35 ms por mapa se renueva más o menos cada dos fotogramas y el mapa puede
 *   ir un pelín por detrás de la imagen. Es el precio de que la vista previa no
 *   se atasque, y no se ve: la profundidad de un vídeo cambia despacio.
 * - **Export** (`frame`): se ESPERA al mapa del fotograma exacto, a resolución
 *   completa, antes de dibujarlo. El fichero no hereda la aproximación de la
 *   vista previa.
 */
export class VideoDepth {
  texture: Texture | null = null
  status: DepthStatus = 'loading'
  /** Los vivos, por capa, para que la interfaz pueda decir cómo van. */
  private static readonly vivos = new Map<string, VideoDepth>()

  private readonly nodeId: string

  constructor(nodeId: string) {
    this.nodeId = nodeId
    VideoDepth.vivos.set(nodeId, this)
  }

  static status(nodeId: string): DepthStatus | null {
    return VideoDepth.vivos.get(nodeId)?.status ?? null
  }

  /** El instante de vídeo del mapa que hay ahora mismo (−1: todavía ninguno). */
  private hecho = -1
  private trabajando: Promise<void> | null = null
  private readonly entrada = document.createElement('canvas')
  private readonly salida = document.createElement('canvas')
  private muerto = false

  /**
   * Pide el mapa del fotograma de ahora, sin esperarlo.
   *
   * No se recalcula por menos de `PASO_PREVIA` de vídeo: a 30 fps saldrían 30
   * peticiones por segundo para un mapa que apenas cambia, y cada una ocupa la
   * GPU que está pintando. Con el vídeo en pausa no se recalcula nada.
   */
  refresh(video: HTMLVideoElement, size = DEPTH_PREVIEW): void {
    if (this.muerto || this.trabajando || !this.utilizable(video)) return
    if (this.hecho >= 0 && Math.abs(video.currentTime - this.hecho) < PASO_PREVIA) return
    void this.calcular(video, size)
  }

  /** El mapa de ESTE fotograma, esperando a que esté. */
  async frame(video: HTMLVideoElement, size = DEPTH_FULL): Promise<void> {
    if (this.muerto || !this.utilizable(video)) return
    // Puede haber uno en marcha de la vista previa, con otro tamaño: se espera
    // a que acabe antes de pedir el bueno.
    while (this.trabajando) await this.trabajando
    if (this.muerto || video.currentTime === this.hecho) return
    await this.calcular(video, size)
  }

  destroy() {
    this.muerto = true
    if (VideoDepth.vivos.get(this.nodeId) === this) VideoDepth.vivos.delete(this.nodeId)
    this.texture?.destroy(true)
    this.texture = null
  }

  private utilizable(video: HTMLVideoElement) {
    return video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== this.hecho
  }

  private calcular(video: HTMLVideoElement, size: number): Promise<void> {
    const t = video.currentTime
    const tarea = (async () => {
      try {
        // El fotograma se copia ya reducido: el modelo lo escalaría de todas
        // formas, y así el mapa vuelve al tamaño de esta copia y no al del
        // vídeo entero (el reescalado grande es lo caro, ver el spike).
        const escala = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight))
        this.entrada.width = Math.max(14, Math.round(video.videoWidth * escala))
        this.entrada.height = Math.max(14, Math.round(video.videoHeight * escala))
        const ctx = this.entrada.getContext('2d')!
        ctx.drawImage(video, 0, 0, this.entrada.width, this.entrada.height)
        // Con el doble de los tests no se carga la librería (ni su trozo).
        const entrada = doble
          ? this.entrada
          : (await import('@huggingface/transformers')).RawImage.fromCanvas(this.entrada)
        const depth = await estimar(entrada, size)
        if (this.muerto) return
        aLienzo(depth, this.salida)
        if (!this.texture) {
          this.texture = Texture.from(this.salida)
        } else {
          this.texture.source.resize(this.salida.width, this.salida.height)
          this.texture.source.update()
        }
        this.hecho = t
        this.status = 'ready'
      } catch (error) {
        console.warn('No se pudo calcular la profundidad del vídeo:', error)
        this.status = 'error'
      }
      avisar()
    })()
    this.trabajando = tarea.finally(() => {
      this.trabajando = null
    })
    return this.trabajando
  }
}

/** Cómo va el mapa de una capa de VÍDEO (`null`: esa capa no lo usa). */
export function videoDepthStatus(nodeId: string): DepthStatus | null {
  return VideoDepth.status(nodeId)
}
