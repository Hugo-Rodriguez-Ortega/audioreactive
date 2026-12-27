import { t } from '../i18n'
/**
 * The stems worker's main-thread face.
 *
 * It hides the same three things `spectrogramClient` hides — that there is a
 * worker, that the samples travel once, and what to do if the track changes
 * mid-request — plus two that only stems have: separating a song costs about
 * eighty seconds, so nobody may ask for it twice, and the model was trained at
 * 44.1 kHz, which is NOT the rate the decoded audio comes back at.
 *
 * Once the four tracks are here they are handed to the spectrogram worker under
 * their own key, and from then on the engine asks for rows exactly as it does
 * for the mix. Nothing downstream learns what a stem is.
 */

import { audioEngine } from './audio'
import { spectrogramClient } from './spectrogramClient'
import { RATE_MODELO, STEMS, claveStem, fraccionHecha, type Stem } from './stemModels'
import { cuantizar, guardarPistas, huellaDe, leerPistas } from './stemCache'
import type { PeticionStems, RespuestaStems } from './stems.worker'

export type Pistas = Record<Stem, Float32Array>

/**
 * Where the current song's separation stands, for anyone who wants to show it.
 * It is global on purpose: the separation can be started by the panel's button
 * OR by the first control hooked to an instrument, and both have to see the
 * same bar.
 */
export interface EstadoStems {
  fase: 'nada' | 'separando' | 'lista' | 'error'
  progreso: number
  error: string | null
}

/** Missing models are the one failure worth naming: nothing else explains a 404 here. */
const FALTAN_MODELOS =
  t('No se han podido cargar los modelos de separación. Tienen que estar en `public/modelos/stems` (ver `docs/SPIKE-STEMS.md`).')

class StemsClient {
  private worker: Worker | null = null
  private seq = 0
  private pendientes = new Map<
    number,
    { resolver: (r: RespuestaStems) => void; progreso?: (f: number) => void }
  >()
  /** Tracks already separated, by the key of the song they came from. */
  private pistas = new Map<string, Pistas>()
  /** Separations in flight, so two clicks do not run the models twice. */
  private enCurso = new Map<string, Promise<Pistas | null>>()
  /** Stem keys the spectrogram worker already holds. */
  private entregadas = new Set<string>()

  private _estado: EstadoStems = { fase: 'nada', progreso: 0, error: null }
  private oyentes = new Set<() => void>()

  get estado(): EstadoStems {
    return this._estado
  }

  /** For `useSyncExternalStore`: the state object is replaced, never mutated. */
  suscribir = (fn: () => void) => {
    this.oyentes.add(fn)
    return () => {
      this.oyentes.delete(fn)
    }
  }

  private publicar(patch: Partial<EstadoStems>) {
    this._estado = { ...this._estado, ...patch }
    for (const fn of this.oyentes) fn()
  }

  private arrancar(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./stems.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (e: MessageEvent<RespuestaStems>) => {
        const pendiente = this.pendientes.get(e.data.id)
        if (!pendiente) return
        // Progress is not an answer: the request stays open.
        if (e.data.type === 'progreso') {
          pendiente.progreso?.(fraccionHecha(e.data.stem, e.data.hecho, e.data.total))
          return
        }
        this.pendientes.delete(e.data.id)
        pendiente.resolver(e.data)
      }
      this.worker.onerror = this.worker.onmessageerror = () =>
        this.cortar({ type: 'error', id: 0, mensaje: t('Ha fallado la separación del tema.') })
    }
    return this.worker
  }

  /** Whether the current track's stems are already in memory. */
  get separadas(): boolean {
    const key = audioEngine.sourceUrl
    return !!key && this.pistas.has(key)
  }

  /**
   * The song's two channels at the model's rate.
   *
   * `OfflineAudioContext` does the resampling because it is the same code path
   * the browser uses when decoding, and writing an interpolator here would be
   * one more thing that has to match. The copies are deliberate: the arrays are
   * transferred to the worker, and transferring what `getChannelData` returns
   * would detach the `AudioBuffer` the rest of the application is still using.
   */
  private async canalesParaElModelo(buffer: AudioBuffer): Promise<{
    izq: Float32Array
    der: Float32Array
  }> {
    let origen = buffer
    if (buffer.sampleRate !== RATE_MODELO) {
      const largo = Math.ceil((buffer.length * RATE_MODELO) / buffer.sampleRate)
      const ctx = new OfflineAudioContext(2, largo, RATE_MODELO)
      const nodo = ctx.createBufferSource()
      nodo.buffer = buffer
      nodo.connect(ctx.destination)
      nodo.start()
      origen = await ctx.startRendering()
    }
    const izq = origen.getChannelData(0).slice()
    // A mono file is fed to the model as two identical channels: it always
    // expects stereo, and duplicating is what the reference implementation does.
    const der =
      origen.numberOfChannels > 1 ? origen.getChannelData(1).slice() : (izq.slice() as Float32Array)
    return { izq, der }
  }

  /**
   * Separates the loaded track into its four instruments.
   *
   * It runs ONCE per song: the result stays in memory for the session, and a
   * second call while the first is still running joins the one in flight
   * instead of starting another. Between sessions the tracks live on disk
   * (`stemCache.ts`), keyed by the file's own bytes.
   */
  async separar(onProgreso?: (f: number) => void): Promise<Pistas | null> {
    const key = audioEngine.sourceUrl
    if (!key) return null

    const hechas = this.pistas.get(key)
    if (hechas) {
      onProgreso?.(1)
      return hechas
    }

    const enCurso = this.enCurso.get(key)
    if (enCurso) return enCurso

    this.publicar({ fase: 'separando', progreso: 0, error: null })
    // The panel's bar, whoever started it; and the caller's own, if it passed one.
    const avisar = (f: number) => {
      this.publicar({ progreso: f })
      onProgreso?.(f)
    }
    const trabajo = (async () => {
      try {
        // Separated before, in this session or another: from disk in a second.
        const hash = await huellaDe(key).catch(() => null)
        if (hash) {
          const guardadas = await leerPistas(hash)
          if (audioEngine.sourceUrl !== key) return null
          if (guardadas) {
            this.pistas.set(key, guardadas)
            avisar(1)
            this.publicar({ fase: 'lista' })
            return guardadas
          }
        }

        const buffer = await audioEngine.decode()
        // The track may have changed while it was being decoded.
        if (audioEngine.sourceUrl !== key) return null

        const { izq, der } = await this.canalesParaElModelo(buffer)
        const worker = this.arrancar()
        const id = ++this.seq
        const respuesta = await new Promise<RespuestaStems>((resolver) => {
          this.pendientes.set(id, { resolver, progreso: avisar })
          worker.postMessage({ type: 'separate', id, key, izq, der } satisfies PeticionStems, [
            izq.buffer,
            der.buffer,
          ])
        })

        if (respuesta.type === 'error') {
          throw new Error(/404|fetch|load/i.test(respuesta.mensaje) ? FALTAN_MODELOS : respuesta.mensaje)
        }
        if (respuesta.type !== 'listo' || respuesta.key !== key) return null

        // Rounded to 16 bits exactly as the disk copy is, so a fresh separation
        // and a cached one give the same rows — and the same export.
        const pistas = Object.fromEntries(
          STEMS.map((st) => [st, cuantizar(respuesta.pistas[st])]),
        ) as Pistas
        if (hash) void guardarPistas(hash, pistas)
        this.pistas.set(key, pistas)
        avisar(1)
        this.publicar({ fase: 'lista' })
        return pistas
      } catch (e) {
        this.publicar({
          fase: 'error',
          error: e instanceof Error ? e.message : t('No se ha podido separar el tema.'),
        })
        throw e
      } finally {
        this.enCurso.delete(key)
      }
    })()

    this.enCurso.set(key, trabajo)
    return trabajo
  }

  /**
   * Hands one stem's track to the spectrogram worker and returns its key.
   *
   * Whoever holds that key asks for rows exactly as it does for the mix. The
   * handover happens once per stem: the worker keeps several tracks at a time
   * precisely so that alternating between the mix and a stem — which is what a
   * project with layers on different stems does every frame — does not resend
   * megabytes of samples.
   */
  async usarStem(stem: Stem): Promise<string | null> {
    const key = audioEngine.sourceUrl
    if (!key) return null
    const clave = claveStem(key, stem)
    if (this.entregadas.has(clave)) return clave

    const pistas = this.pistas.get(key) ?? (await this.separar())
    if (!pistas || audioEngine.sourceUrl !== key) return null

    // A copy, because the worker takes ownership of what it is sent and this
    // track has to stay here for the next stem that asks for it.
    await spectrogramClient.cargarPista(clave, pistas[stem].slice(), RATE_MODELO)
    this.entregadas.add(clave)
    return clave
  }

  /**
   * One stem's spectrogram over a range, the same shape `spectrogramClient.rows`
   * returns for the mix.
   *
   * If the worker has dropped that track — it only holds so many — it is handed
   * over again and the request is retried ONCE. Without the cap, two evictions
   * in a row would leave this spinning.
   */
  async filas(stem: Stem, start: number, end: number, fps: number): Promise<Uint8Array[]> {
    const clave = await this.usarStem(stem)
    if (!clave) return []

    const filas = await spectrogramClient.rowsDeClave(clave, start, end, fps)
    if (filas) return filas

    this.entregadas.delete(clave)
    const otra = await this.usarStem(stem)
    if (!otra) return []
    return (await spectrogramClient.rowsDeClave(otra, start, end, fps)) ?? []
  }

  /** The separated track, for anyone who needs the samples themselves (listening, saving). */
  pistaDe(stem: Stem): Float32Array | null {
    const key = audioEngine.sourceUrl
    return key ? (this.pistas.get(key)?.[stem] ?? null) : null
  }

  /** Stops the worker and answers whoever was waiting on it. */
  private cortar(respuesta: RespuestaStems) {
    this.worker?.terminate()
    this.worker = null
    const huerfanos = [...this.pendientes.values()]
    this.pendientes.clear()
    for (const p of huerfanos) p.resolver(respuesta)
  }

  olvidar() {
    // The previous song's separation would keep eight threads busy and report
    // its progress as the new one's. The answer carries its old key, so it is
    // discarded.
    if (this.pendientes.size > 0) this.cortar({ type: 'listo', id: 0, key: '', pistas: {} } as never)
    this.enCurso.clear()
    this.pistas.clear()
    this.entregadas.clear()
    this.publicar({ fase: 'nada', progreso: 0, error: null })
  }
}

export const stemsClient = new StemsClient()

/**
 * Another song means the separation is no good: both the tracks and what the
 * spectrogram worker was told about them.
 */
audioEngine.onTrackChanged(() => stemsClient.olvidar())
