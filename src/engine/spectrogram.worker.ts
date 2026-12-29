/**
 * The offline spectrogram, off the main thread.
 *
 * Analysis without playback (time maps, dragging the playhead, exporting) is the
 * only heavy part of the application the GPU does not do: it is thousands of
 * FFTs in a row, and on the main thread they show up as the tab freezing right
 * after letting go of a slider. With the 4096 window each one costs about four
 * times what it used to, so leaving it where it was stopped being an option.
 *
 * **The worker keeps the samples.** Every analysis used to start by mixing the
 * whole song down to mono again — one pass over every sample for each drag of
 * the playhead. Now they are sent once per track, and later requests only carry
 * the range.
 *
 * It imports the SAME `spectrogramOfMono` the main thread used, not an adapted
 * copy: the offline render has to be deterministic and give exactly the same
 * bytes; two exports of the same project that did not match would be impossible
 * to diagnose.
 */

import { spectrogramOfMono } from './fft'
import { integratedLufs } from './loudness'

interface Cargadas {
  mono: Float32Array
  rate: number
}

/** The song it is holding. Stems are not kept: they come with their request. */
let cargada: ({ key: string } & Cargadas) | null = null

export type PeticionWorker =
  | { type: 'load'; id: number; key: string; mono: Float32Array; rate: number }
  | {
      type: 'rows'
      id: number
      key: string
      /** Another track to analyse instead of the song it holds. */
      track?: Cargadas
      start: number
      end: number
      fps: number
      offsetDb: number
    }
  | { type: 'lufs'; id: number; key: string }
  | { type: 'clear'; id: number }

export type RespuestaWorker =
  | { type: 'loaded'; id: number }
  // `data` carries ALL the frames packed into a single buffer instead of an
  // array of arrays: a long export is tens of thousands of rows, and
  // transferring them one by one costs more than the analysis.
  | { type: 'rows'; id: number; data: Uint8Array; frames: number; bins: number }
  | { type: 'rows'; id: number; missing: true }
  | { type: 'lufs'; id: number; lufs: number }

const responder = (msg: RespuestaWorker, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(msg, transfer)

self.onmessage = (e: MessageEvent<PeticionWorker>) => {
  const msg = e.data

  if (msg.type === 'clear') {
    cargada = null
    responder({ type: 'loaded', id: msg.id })
    return
  }

  if (msg.type === 'load') {
    cargada = { key: msg.key, mono: msg.mono, rate: msg.rate }
    responder({ type: 'loaded', id: msg.id })
    return
  }

  // Switching track while a request was in flight: the answer is that they are
  // missing, and the client loads them again. Analysing with ANOTHER song's
  // samples would give a plausible and silently wrong result.
  const pista =
    (msg.type === 'rows' && msg.track) || (cargada?.key === msg.key ? cargada : null)
  if (!pista) {
    responder({ type: 'rows', id: msg.id, missing: true })
    return
  }

  if (msg.type === 'lufs') {
    // It walks the whole track twice (the two weighting filters) plus a third
    // time for the blocks. On the main thread that would be another stutter
    // right as the track loads; here it goes unnoticed.
    responder({ type: 'lufs', id: msg.id, lufs: integratedLufs(pista.mono, pista.rate) })
    return
  }

  const filas = spectrogramOfMono(
    pista.mono,
    pista.rate,
    msg.start,
    msg.end,
    msg.fps,
    msg.offsetDb,
  )
  const bins = filas.length ? filas[0].length : 0
  const data = new Uint8Array(filas.length * bins)
  for (let i = 0; i < filas.length; i++) data.set(filas[i], i * bins)

  responder({ type: 'rows', id: msg.id, data, frames: filas.length, bins }, [data.buffer])
}
