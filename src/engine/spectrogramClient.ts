import { t } from '../i18n'
/**
 * The spectrogram worker's main-thread face.
 *
 * It hides three things none of the three places that ask for an analysis
 * (dragging the playhead, the time maps and the export) should have to know:
 * that there is a worker, that the samples are sent to it once per track, and
 * what to do if the track changes mid-request.
 */

import { audioEngine } from './audio'
import { useStore } from '../store/useStore'
import { toMono } from './fft'
import type { PeticionWorker, RespuestaWorker } from './spectrogram.worker'

/**
 * `Omit` over a union keeps the COMMON keys and throws the rest away, so it has
 * to be distributed member by member to avoid losing `mono` or the range.
 */
type SinId<T> = T extends { id: number } ? Omit<T, 'id'> : never

/** `rows`'s useful answer, with the load acknowledgement and the failure discarded. */
type FilasListas = Extract<RespuestaWorker, { data: Uint8Array }>
const filasDe = (r: RespuestaWorker): FilasListas | null =>
  r.type === 'rows' && !('missing' in r) ? r : null

/**
 * The packed answer as one view per frame.
 *
 * Views over a single buffer, not loose arrays: a long export is tens of
 * thousands of rows and creating a `Uint8Array` for each one costs more than
 * the analysis itself. They are read-only for whoever receives them.
 */
const desempaquetar = ({ data, frames, bins }: FilasListas): Uint8Array[] => {
  const filas: Uint8Array[] = new Array(frames)
  for (let i = 0; i < frames; i++) filas[i] = data.subarray(i * bins, (i + 1) * bins)
  return filas
}

class SpectrogramClient {
  private worker: Worker | null = null
  private seq = 0
  private pendientes = new Map<
    number,
    { ok: (r: RespuestaWorker) => void; fail: (e: Error) => void }
  >()
  /** The track whose samples the worker already has. */
  private cargada: string | null = null
  /** The load in progress, so two simultaneous requests do not send the audio twice. */
  private cargando: { key: string; promesa: Promise<string | null> } | null = null

  private arrancar(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./spectrogram.worker.ts', import.meta.url), {
        type: 'module',
      })
      this.worker.onmessage = (e: MessageEvent<RespuestaWorker>) => {
        const resolver = this.pendientes.get(e.data.id)
        if (!resolver) return
        this.pendientes.delete(e.data.id)
        resolver.ok(e.data)
      }
      // A dead worker never answers: fail what is waiting and start a fresh one.
      this.worker.onerror = this.worker.onmessageerror = () => this.reiniciar()
    }
    return this.worker
  }

  private reiniciar() {
    this.worker?.terminate()
    this.worker = null
    this.cargada = null
    const huerfanos = [...this.pendientes.values()]
    this.pendientes.clear()
    for (const p of huerfanos) p.fail(new Error(t('Ha fallado el análisis de audio. Vuelve a intentarlo.')))
  }

  private pedir(msg: SinId<PeticionWorker>, transfer: Transferable[] = []) {
    const worker = this.arrancar()
    const id = ++this.seq
    return new Promise<RespuestaWorker>((ok, fail) => {
      this.pendientes.set(id, { ok, fail })
      worker.postMessage({ ...msg, id } as PeticionWorker, transfer)
    })
  }

  /** Drops every track the worker holds: a previous song's are dead weight. */
  olvidar() {
    this.cargada = null
    if (this.worker) void this.pedir({ type: 'clear' }).catch(() => {})
  }

  /**
   * Makes sure the worker has the current track's samples, and returns its
   * key.
   *
   * The mixdown to mono happens here, once per track, and the result is
   * TRANSFERRED: the main thread does not need it afterwards, and copying it
   * would be tens of megabytes per analysis.
   */
  private async asegurarCargada(): Promise<string | null> {
    const key = audioEngine.sourceUrl
    if (!key) return null
    if (this.cargada === key) return key
    if (this.cargando?.key === key) return this.cargando.promesa

    const promesa = (async () => {
      const buffer = await audioEngine.decode()
      // Another song arrived while decoding: these samples are not `key`'s.
      if (audioEngine.sourceUrl !== key) return this.asegurarCargada()
      const mono = toMono(buffer)
      await this.pedir({ type: 'load', key, mono, rate: buffer.sampleRate }, [mono.buffer])
      this.cargada = key
      return key
    })().finally(() => {
      if (this.cargando?.key === key) this.cargando = null
    })

    this.cargando = { key, promesa }
    return promesa
  }

  /**
   * The spectrum every 1/fps between `start` and `end`, computed in the worker.
   */
  async rows(start: number, end: number, fps: number): Promise<Uint8Array[]> {
    const key = await this.asegurarCargada()
    if (!key) return []

    // The loudness correction travels with the request: the worker shifts the
    // decibel window just as the live analyser does, or the exported video would
    // react differently from the preview.
    const offsetDb = audioEngine.autoGainDb
    let listas = filasDe(await this.pedir({ type: 'rows', key, start, end, fps, offsetDb }))

    // The track changed between the load and the request: it reloads and
    // retries ONCE. Without the cap, two track changes in a row would leave this
    // spinning.
    if (!listas) {
      this.cargada = null
      const otra = await this.asegurarCargada()
      if (!otra) return []
      listas = filasDe(await this.pedir({ type: 'rows', key: otra, start, end, fps, offsetDb }))
      if (!listas) return []
    }

    return desempaquetar(listas)
  }

  /**
   * Hands the worker a track that is NOT the loaded song — today, a stem.
   *
   * The samples are transferred, so whoever calls this gives them up. The
   * worker holds several tracks at once, so the mix does not have to be resent
   * every time a stem is asked about.
   */
  async cargarPista(key: string, mono: Float32Array, rate: number): Promise<void> {
    await this.pedir({ type: 'load', key, mono, rate }, [mono.buffer])
  }

  /**
   * The same analysis as `rows`, for a track loaded by key with `cargarPista`.
   *
   * It returns `null` — and not an empty array — when the worker no longer has
   * that track, because the two cases need different handling: no rows is a
   * silence, a missing track has to be sent again by whoever owns it. This does
   * not reload on its own, since the samples do not belong to it.
   */
  async rowsDeClave(
    key: string,
    start: number,
    end: number,
    fps: number,
  ): Promise<Uint8Array[] | null> {
    // The same loudness correction as the mix: the stem is a part of that song,
    // and measuring it on its own would make a quiet instrument react as if it
    // were the whole track.
    const offsetDb = audioEngine.autoGainDb
    const listas = filasDe(await this.pedir({ type: 'rows', key, start, end, fps, offsetDb }))
    return listas ? desempaquetar(listas) : null
  }

  /**
   * Measures the track's loudness and publishes it in the store.
   *
   * Only MEASURING happens here. Whether to apply the correction is the
   * interface's call, since it is the one that knows the document's setting —
   * if this applied it on its own, two places would rule over the same number.
   *
   * It fails silently on purpose: with no measurement there is no correction,
   * which is exactly how the application behaved before.
   */
  async medirSonoridad(): Promise<number | null> {
    const key = await this.asegurarCargada()
    if (!key) return null
    const respuesta = await this.pedir({ type: 'lufs', key })
    if (respuesta.type !== 'lufs') return null
    // The track may have changed while it was being measured: publishing the
    // previous one's number now would be worse than having none.
    if (audioEngine.sourceUrl !== key) return null
    useStore.getState().setTrackLufs(Number.isFinite(respuesta.lufs) ? respuesta.lufs : null)
    return respuesta.lufs
  }
}

export const spectrogramClient = new SpectrogramClient()

/**
 * When the track changes, its loudness is measured again.
 *
 * It is wired here and not in `audio.ts` because the dependency can only run
 * this way. And it happens on load, not the first time someone asks for an
 * analysis: during normal playback nobody asks for spectrograms, so waiting
 * would leave auto-gain unapplied exactly when it is most noticeable.
 */
audioEngine.onTrackChanged(() => {
  // The old measurement is no good for the new track.
  useStore.getState().setTrackLufs(null)
  spectrogramClient.olvidar()
  void spectrogramClient.medirSonoridad().catch(() => {})
})
