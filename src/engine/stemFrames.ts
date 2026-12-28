import { t } from '../i18n'
/**
 * Each stem's spectrum over the whole song, as a table the engine can read at
 * any instant (2026-09-26).
 *
 * The mix has the live analyser: whatever is sounding right now. A stem has
 * nothing of the sort — there is no separated audio playing, only four tracks in
 * memory — so its spectrum is computed ONCE for the whole song, at a fixed
 * `STEM_FPS` rows per second, and every consumer reads the same table: the
 * preview while playing, the paused scrub, the export and the videos' time maps.
 * That is stricter than the mix, whose preview and export are two different
 * calculations kept in step by hand; here there is only one, so they cannot
 * drift apart.
 *
 * The rows are the spectrogram worker's, with the same smoothing and the same
 * loudness correction as the mix (see `spectrogramClient.rowsDeClave`), and they
 * are measured at `RATE_MODELO`, the rate the separated tracks come out at.
 */

import { audioEngine } from './audio'
import { RATE_MODELO, STEM_FPS, filaEn, type Stem } from './stemModels'
import { stemsClient } from './stemsClient'

/** The rate a stem row's bins are in hertz at. */
export const STEM_RATE = RATE_MODELO

class StemFrames {
  /** Ready tables, keyed by song, stem and loudness correction. */
  private tablas = new Map<string, Uint8Array[]>()
  /** Tables being built, so asking twice does not compute twice. */
  private pedidas = new Map<string, Promise<Uint8Array[] | null>>()
  /** Last error, for the panel: a missing model should not fail in silence. */
  error: string | null = null

  /**
   * The correction is part of the key: the rows are computed with the decibel
   * window already shifted, so toggling auto-gain makes the old ones wrong.
   */
  private clave(stem: Stem): string | null {
    const url = audioEngine.sourceUrl
    return url ? `${url}#${stem}|${audioEngine.autoGainDb.toFixed(2)}` : null
  }

  /**
   * Builds (or joins the build of) one stem's table. The first time this is
   * what triggers the separation itself, which takes a while: the engine keeps
   * the control still until it lands instead of waiting.
   */
  tabla(stem: Stem): Promise<Uint8Array[] | null> {
    const clave = this.clave(stem)
    if (!clave) return Promise.resolve(null)
    const hecha = this.tablas.get(clave)
    if (hecha) return Promise.resolve(hecha)
    const pedida = this.pedidas.get(clave)
    if (pedida) return pedida

    const trabajo = (async () => {
      try {
        const duracion = audioEngine.duration
        if (!(duracion > 0)) return null
        const filas = await stemsClient.filas(stem, 0, duracion, STEM_FPS)
        // The song or the correction may have changed while it was separating.
        if (this.clave(stem) !== clave || filas.length === 0) return null
        // One table per stem: the ones for another correction are ~40 MB each.
        for (const otra of this.tablas.keys()) {
          if (otra.startsWith(`${audioEngine.sourceUrl}#${stem}|`)) this.tablas.delete(otra)
        }
        this.tablas.set(clave, filas)
        this.error = null
        return filas
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e)
        return null
      } finally {
        this.pedidas.delete(clave)
      }
    })()
    this.pedidas.set(clave, trabajo)
    return trabajo
  }

  /**
   * The row at `time`, or `null` if the table is not there yet — in which case
   * it is requested, so the next frames find it.
   */
  fila(stem: Stem, time: number): Uint8Array | null {
    const clave = this.clave(stem)
    if (!clave) return null
    const filas = this.tablas.get(clave)
    if (!filas) {
      void this.tabla(stem)
      return null
    }
    return filaEn(filas, time)
  }

  /** Waits for every table in `stems`, for the export: it may not start with a control still. */
  async listas(stems: Iterable<Stem>): Promise<void> {
    const tablas = await Promise.all([...new Set(stems)].map((s) => this.tabla(s)))
    // A file with a control standing still must not come out as a good export.
    if (tablas.includes(null)) throw new Error(this.error ?? t('No se ha podido separar el tema.'))
  }

  olvidar() {
    this.tablas.clear()
    this.pedidas.clear()
    this.error = null
  }
}

export const stemFrames = new StemFrames()

audioEngine.onTrackChanged(() => stemFrames.olvidar())

export { STEM_FPS, filaEn, stemsUsados } from './stemModels'
