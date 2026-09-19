import { Texture } from 'pixi.js'

/**
 * El mapa de PROFUNDIDAD de una foto (punto 10 del plan, 2026-09-19).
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
 * El mapa va de 0 (lejos) a 1 (cerca), normalizado por foto: el modelo da una
 * profundidad RELATIVA, sin metros, y así «Foco al 0,8» significa lo mismo en
 * cualquier imagen.
 */

export type DepthStatus = 'loading' | 'ready' | 'error'

interface Entrada {
  status: DepthStatus
  texture: Texture | null
  promesa: Promise<void>
}

const MODELO = 'onnx-community/depth-anything-v2-small'
const cache = new Map<string, Entrada>()
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((cb) => cb())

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

let pipeline: Promise<(img: unknown) => Promise<{ depth: { width: number; height: number; data: Uint8Array | Uint8ClampedArray } }>> | null = null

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
      const estimar = await cargarModelo()
      const tf = await import('@huggingface/transformers')
      const img = await tf.RawImage.fromURL(url)
      const { depth } = await estimar(img)
      // A 0..1 por foto (el modelo da profundidad relativa).
      let min = 255
      let max = 0
      for (const v of depth.data) {
        if (v < min) min = v
        if (v > max) max = v
      }
      const rango = Math.max(1, max - min)
      const lienzo = document.createElement('canvas')
      lienzo.width = depth.width
      lienzo.height = depth.height
      const ctx = lienzo.getContext('2d')!
      const pix = ctx.createImageData(depth.width, depth.height)
      for (let i = 0; i < depth.data.length; i++) {
        const g = Math.round(((depth.data[i] - min) / rango) * 255)
        pix.data[i * 4] = g
        pix.data[i * 4 + 1] = g
        pix.data[i * 4 + 2] = g
        pix.data[i * 4 + 3] = 255
      }
      ctx.putImageData(pix, 0, 0)
      if (cache.get(url) !== entrada) return
      entrada.texture = Texture.from(lienzo)
      entrada.status = 'ready'
    } catch (error) {
      console.warn('No se pudo calcular la profundidad:', error)
      entrada.status = 'error'
    }
    avisar()
  })()
}
