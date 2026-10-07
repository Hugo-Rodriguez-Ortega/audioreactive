import * as ort from 'onnxruntime-web'
import ortWasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import ortMjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import {
  MODELOS,
  STEMS,
  type Stem,
  entradaDelTrozo,
  salidaDelTrozo,
  troceado,
} from './stemModels'

/**
 * Separating the track into stems, off the main thread (2026-09-20).
 *
 * It takes the song's two channels and gives back the audio of each instrument
 * in mono, which is the only thing the rest of the application needs: every
 * analysis starts by mixing down anyway. With that audio in hand, the
 * spectrogram worker already knows what to do with it, so nothing downstream —
 * bands, response, auto-gain, export — has to learn about stems at all.
 *
 * It runs on WASM and not WebGPU on purpose, and that is measured, not assumed:
 * with these models WebGPU spends over two minutes compiling shaders before the
 * first inference (see `docs/SPIKE-STEMS.md`). WASM needs the page to be
 * cross-origin isolated to use threads, which is what the COOP/COEP headers in
 * `vite.config.ts` are for; with one thread this takes eight times longer.
 */

export interface PeticionStems {
  type: 'separate'
  id: number
  key: string
  izq: Float32Array
  der: Float32Array
}

export type RespuestaStems =
  | { type: 'progreso'; id: number; stem: Stem; hecho: number; total: number }
  | { type: 'listo'; id: number; key: string; pistas: Record<Stem, Float32Array> }
  | { type: 'error'; id: number; mensaje: string }

const responder = (msg: RespuestaStems, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(msg, transfer)

/** Where the models are served from. They are not in Git: see `docs/SPIKE-STEMS.md`. */
const RUTA = '/modelos/stems'

const sesiones = new Map<Stem, ort.InferenceSession>()

async function sesionDe(stem: Stem): Promise<ort.InferenceSession> {
  const cacheada = sesiones.get(stem)
  if (cacheada) return cacheada
  const s = await ort.InferenceSession.create(`${RUTA}/${stem}.onnx`, {
    executionProviders: ['wasm'],
  })
  sesiones.set(stem, s)
  return s
}

async function separarStem(
  stem: Stem,
  izq: Float32Array,
  der: Float32Array,
  id: number,
): Promise<Float32Array> {
  const m = MODELOS[stem]
  const sesion = await sesionDe(stem)
  const { trozos } = troceado(izq.length, m)
  const salida = new Float32Array(trozos * m.util)

  for (let i = 0; i < trozos; i++) {
    const x = entradaDelTrozo(izq, der, m, i)
    const tensor = new ort.Tensor('float32', x, [1, 4, m.dimF, m.tramas])
    const r = await sesion.run({ [sesion.inputNames[0]]: tensor })
    const y = r[sesion.outputNames[0]].data as Float32Array
    salida.set(salidaDelTrozo(y, m), i * m.util)
    responder({ type: 'progreso', id, stem, hecho: i + 1, total: trozos })
  }
  // The padding added at the end to complete the last chunk is not audio.
  return salida.subarray(0, izq.length) as Float32Array
}

self.onmessage = async (e: MessageEvent<PeticionStems>) => {
  const msg = e.data
  if (msg.type !== 'separate') return
  try {
    // The number of threads is decided here and not left to chance: with the
    // page not isolated there is no `SharedArrayBuffer` and it has to fall back
    // to one, which is slow but works.
    // ONNX Runtime's own glue as a file apart, not the copy bundled into this
    // worker: its threads are workers that load that glue, and in the build the
    // bundled copy's URL is THIS file, so each thread started a stems worker
    // instead and the separation hung at 0 % (it only worked in development,
    // where nothing is bundled).
    ort.env.wasm.wasmPaths = { wasm: ortWasm, mjs: ortMjs }
    ort.env.wasm.numThreads = self.crossOriginIsolated
      ? Math.min(8, navigator.hardwareConcurrency || 4)
      : 1

    const pistas = {} as Record<Stem, Float32Array>
    for (const stem of STEMS) {
      pistas[stem] = await separarStem(stem, msg.izq, msg.der, msg.id)
    }
    responder(
      { type: 'listo', id: msg.id, key: msg.key, pistas },
      STEMS.map((s) => pistas[s].buffer),
    )
  } catch (error) {
    responder({
      type: 'error',
      id: msg.id,
      mensaje: error instanceof Error ? error.message : String(error),
    })
  }
}
