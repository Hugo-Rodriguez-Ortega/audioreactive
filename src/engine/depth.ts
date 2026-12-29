import { Texture } from 'pixi.js'
// The same ONNX Runtime build the stems use (see the override in pnpm-workspace.yaml)
// (its `exports` do not list `dist/`, hence the relative path).
import ortWasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import ortMjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs?url'

/**
 * The DEPTH map of a photo or of a video (item 10 of the plan).
 *
 * Depth Anything V2 Small (Apache-2.0) with transformers.js, over WebGPU if the
 * browser has it and over WASM if not (see `docs/SPIKE-DEPTH-MAP.md`: ~0.2 s
 * with the Mac's GPU, ~6 s without it). It is computed ONCE per photo and
 * stored: the depth effects only read the texture.
 *
 * The library is loaded on demand, in its own chunk: whoever does not use these
 * effects downloads nothing. The model (~27 MB in q8, ~50 MB in fp16) is read
 * from `public/modelos/` when it is there and from Hugging Face otherwise.
 *
 * The map runs from 0 (far) to 1 (near), normalised per image: the model gives a
 * RELATIVE depth, with no metres, and that way «Focus at 0.8» means the same
 * thing on any image.
 *
 * **Video (2026-09-19):** one map per frame, with `VideoDepth`. In the preview it
 * is computed at 252 px and asynchronously (the map can run one or two frames
 * behind, which does not show); when exporting it is computed at 518 px and the
 * loop WAITS for each one, so the file comes out exact. Each frame normalises
 * itself (no averaging with the previous ones): the map depends only on the
 * frame, which is what keeps the export deterministic.
 */

export type DepthStatus = 'loading' | 'ready' | 'error'

interface Entrada {
  status: DepthStatus
  texture: Texture | null
  promesa: Promise<void>
}

const MODELO = 'onnx-community/depth-anything-v2-small'
/**
 * The long side of the model's input, in pixels (the processor rounds it to
 * multiples of 14). Measured on Hugo's Mac: 518 → ~160 ms per frame, 252 →
 * ~35 ms (see `docs/SPIKE-DEPTH-MAP.md`). That is why the video preview drops to
 * 252 and the export stays at the standard quality.
 */
export const DEPTH_FULL = 518
export const DEPTH_PREVIEW = 252
/** How much video, at most, between rebuilds of the map in the preview. */
const PASO_PREVIA = 0.06
const cache = new Map<string, Entrada>()
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((cb) => cb())

/**
 * Who takes a freshly computed map (the session, to store it in the project).
 * The announcement carries the CANVAS, not the texture: whoever is saving wants
 * bytes, not GPU.
 */
let alCalcular: ((url: string, lienzo: HTMLCanvasElement) => void) | null = null

export function onDepthComputed(cb: ((url: string, lienzo: HTMLCanvasElement) => void) | null) {
  alCalcular = cb
}

/** Announces when some map's state changes (for the interface). */
export function subscribeDepth(cb: () => void): () => void {
  oyentes.add(cb)
  return () => oyentes.delete(cb)
}

export function depthStatus(url: string): DepthStatus | null {
  return cache.get(url)?.status ?? null
}

/** The map's texture, or `null` if it is not there yet (or failed). */
export function depthTexture(url: string): Texture | null {
  return cache.get(url)?.texture ?? null
}

/** Waits for every requested map: the export cannot start without them. */
export async function depthReady(): Promise<void> {
  await Promise.all([...cache.values()].map((e) => e.promesa))
}

/** The map the model returns: one byte per pixel, already from 0 to 255. */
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
      // Offline first: the weights are looked for under `/modelos/` (see
      // `docs/SPIKE-DEPTH-MAP.md`) and only fetched from Hugging Face if they are
      // not there, and the ONNX Runtime wasm ships with the build instead of
      // coming from jsdelivr. That is what lets the packaged app run with no
      // network at all.
      tf.env.allowLocalModels = true
      tf.env.localModelPath = '/modelos/'
      const onnx = tf.env.backends.onnx as { wasm?: { wasmPaths?: unknown } }
      if (onnx.wasm) onnx.wasm.wasmPaths = { wasm: ortWasm, mjs: ortMjs }
      const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator
      try {
        return (await tf.pipeline('depth-estimation', MODELO, gpu ? { device: 'webgpu', dtype: 'fp16' } : { dtype: 'q8' })) as never
      } catch {
        // There is `navigator.gpu` but no adapter (or WebGPU fails): WASM.
        return (await tf.pipeline('depth-estimation', MODELO, { dtype: 'q8' })) as never
      }
    })()
  }
  return pipeline
}

/**
 * The estimations go one at a time.
 *
 * There is a single model loaded and its input size is changed right before each
 * call: if two video layers asked for their map at once, the second would change
 * the first one's size halfway through. Queueing also keeps the preview from
 * piling work onto the GPU.
 */
let cola: Promise<unknown> = Promise.resolve()

/**
 * A stand-in for the model, for the tests: that way there is no need to
 * download 50 MB nor to depend on the GPU of whatever machine they run on. It
 * takes the same as the model and returns a map.
 */
let doble: ((entrada: unknown, size: number) => Mapa) | null = null

export function setDepthStub(fn: ((entrada: unknown, size: number) => Mapa) | null) {
  doble = fn
}

async function estimar(imagen: unknown, size: number): Promise<Mapa> {
  const siguiente = cola.then(async () => {
    if (doble) return doble(imagen, size)
    const modelo = await cargarModelo()
    // The DPT processor keeps the aspect ratio and rounds to multiples of 14:
    // telling it one side is enough and it works out the other.
    const tam = modelo.processor?.image_processor
    if (tam) tam.size = { width: size, height: size }
    const { depth } = await modelo(imagen)
    return depth
  })
  cola = siguiente.catch(() => {})
  return siguiente
}

/**
 * Turns the map (one byte per pixel) into a greyscale canvas.
 *
 * The model already returns each map normalised from 0 to 255 over ITS image, so
 * here the value is only spread across the three channels.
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

/** A map already made by hand (the tests use it to avoid downloading the model). */
export function setDepthMap(url: string, canvas: HTMLCanvasElement | OffscreenCanvas) {
  cache.get(url)?.texture?.destroy(true)
  cache.set(url, { status: 'ready', texture: Texture.from(canvas as HTMLCanvasElement), promesa: Promise.resolve() })
  avisar()
}

/** Requests a photo's map. Idempotent: the second time it returns the same. */
export function requestDepth(url: string): void {
  if (cache.has(url)) return
  const entrada: Entrada = { status: 'loading', texture: null, promesa: Promise.resolve() }
  cache.set(url, entrada)
  avisar()
  entrada.promesa = (async () => {
    try {
      // With the tests' stand-in the library (and its chunk) is not loaded.
      const img = doble ? url : await (await import('@huggingface/transformers')).RawImage.fromURL(url)
      const depth = await estimar(img, DEPTH_FULL)
      const lienzo = document.createElement('canvas')
      aLienzo(depth, lienzo)
      if (cache.get(url) !== entrada) return
      entrada.texture = Texture.from(lienzo)
      entrada.status = 'ready'
      // Computing it costs seconds: whoever knows which layer it belongs to stores it.
      alCalcular?.(url, lienzo)
    } catch (error) {
      console.warn('No se pudo calcular la profundidad:', error)
      entrada.status = 'error'
    }
    avisar()
  })()
}

/**
 * A VIDEO's depth map, frame by frame.
 *
 * One instance per video layer with depth effects; the engine creates and
 * releases it in `ensureDepth`. Two ways of using it, hence two methods:
 *
 * - **Preview** (`refresh`): the computation is launched and drawing carries on.
 *   If one is already running another is not queued, so with a video at 30 fps
 *   and ~35 ms per map it is renewed roughly every two frames and the map can
 *   run a touch behind the image. That is the price of the preview not
 *   clogging, and it does not show: a video's depth changes slowly.
 * - **Export** (`frame`): the exact frame's map is AWAITED, at full resolution,
 *   before drawing it. The file does not inherit the preview's
 *   approximation.
 */
export class VideoDepth {
  texture: Texture | null = null
  status: DepthStatus = 'loading'
  /** The live ones, per layer, so the interface can say how they are doing. */
  private static readonly vivos = new Map<string, VideoDepth>()

  private readonly nodeId: string

  constructor(nodeId: string) {
    this.nodeId = nodeId
    VideoDepth.vivos.set(nodeId, this)
  }

  static status(nodeId: string): DepthStatus | null {
    return VideoDepth.vivos.get(nodeId)?.status ?? null
  }

  /** The video instant of the map currently held (−1: none yet). */
  private hecho = -1
  private trabajando: Promise<void> | null = null
  private readonly entrada = document.createElement('canvas')
  private readonly salida = document.createElement('canvas')
  private muerto = false

  /**
   * Requests the current frame's map, without waiting for it.
   *
   * It is not recomputed for less than `PASO_PREVIA` of video: at 30 fps that
   * would be 30 requests per second for a map that barely changes, and each one
   * occupies the GPU that is painting. With the video paused nothing is
   * recomputed.
   */
  refresh(video: HTMLVideoElement, size = DEPTH_PREVIEW): void {
    if (this.muerto || this.trabajando || !this.utilizable(video)) return
    if (this.hecho >= 0 && Math.abs(video.currentTime - this.hecho) < PASO_PREVIA) return
    void this.calcular(video, size)
  }

  /** THIS frame's map, waiting for it to be there. */
  async frame(video: HTMLVideoElement, size = DEPTH_FULL): Promise<void> {
    if (this.muerto || !this.utilizable(video)) return
    // There may be one running from the preview, at another size: it is awaited
    // before asking for the good one.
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
        // The frame is copied already scaled down: the model would rescale it
        // anyway, and this way the map comes back at this copy's size and not at
        // the whole video's (the large rescale is the expensive part, see the
        // spike).
        const escala = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight))
        this.entrada.width = Math.max(14, Math.round(video.videoWidth * escala))
        this.entrada.height = Math.max(14, Math.round(video.videoHeight * escala))
        const ctx = this.entrada.getContext('2d')!
        ctx.drawImage(video, 0, 0, this.entrada.width, this.entrada.height)
        // With the tests' stand-in the library (and its chunk) is not loaded.
        const entrada = doble
          ? this.entrada
          : (await import('@huggingface/transformers')).RawImage.fromCanvas(this.entrada)
        const depth = await estimar(entrada, size)
        if (this.muerto) return
        aLienzo(depth, this.salida)
        if (!this.texture) {
          this.texture = Texture.from(this.salida)
          // The map changes size between the preview and the export: without
          // this, the sprite painting it keeps the first one's geometry.
          this.texture.dynamic = true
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

/** How a VIDEO layer's map is doing (`null`: that layer does not use it). */
export function videoDepthStatus(nodeId: string): DepthStatus | null {
  return VideoDepth.status(nodeId)
}
