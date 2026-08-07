/**
 * Cara del hilo principal del worker de espectrograma.
 *
 * Esconde tres cosas que ninguno de los tres sitios que piden un análisis (el
 * arrastre de la cabeza, los mapas de tiempo y el export) debería tener que
 * saber: que hay un worker, que las muestras se le mandan una sola vez por
 * pista, y qué hacer si la pista cambia a mitad de una petición.
 */

import { audioEngine } from './audio'
import { useStore } from '../store/useStore'
import { toMono } from './fft'
import type { PeticionWorker, RespuestaWorker } from './spectrogram.worker'

/**
 * `Omit` sobre una unión se queda con las claves COMUNES y tira el resto, así
 * que hay que repartirlo miembro a miembro para no perder `mono` ni el rango.
 */
type SinId<T> = T extends { id: number } ? Omit<T, 'id'> : never

/** La respuesta útil de `rows`, ya descartados el acuse de carga y el fallo. */
type FilasListas = Extract<RespuestaWorker, { data: Uint8Array }>
const filasDe = (r: RespuestaWorker): FilasListas | null =>
  r.type === 'rows' && !('missing' in r) ? r : null

class SpectrogramClient {
  private worker: Worker | null = null
  private seq = 0
  private pendientes = new Map<number, (r: RespuestaWorker) => void>()
  /** Pista cuyas muestras tiene ya el worker. */
  private cargada: string | null = null
  /** Carga en curso, para que dos peticiones a la vez no manden el audio dos veces. */
  private cargando: Promise<string | null> | null = null

  private arrancar(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./spectrogram.worker.ts', import.meta.url), {
        type: 'module',
      })
      this.worker.onmessage = (e: MessageEvent<RespuestaWorker>) => {
        const resolver = this.pendientes.get(e.data.id)
        if (!resolver) return
        this.pendientes.delete(e.data.id)
        resolver(e.data)
      }
    }
    return this.worker
  }

  private pedir(msg: SinId<PeticionWorker>, transfer: Transferable[] = []) {
    const worker = this.arrancar()
    const id = ++this.seq
    return new Promise<RespuestaWorker>((resolve) => {
      this.pendientes.set(id, resolve)
      worker.postMessage({ ...msg, id } as PeticionWorker, transfer)
    })
  }

  /**
   * Se asegura de que el worker tiene las muestras de la pista actual, y
   * devuelve su clave.
   *
   * La mezcla a mono se hace aquí, una vez por pista, y el resultado se
   * TRANSFIERE: el hilo principal no lo necesita después, y copiarlo serían
   * decenas de megas por cada análisis.
   */
  private async asegurarCargada(): Promise<string | null> {
    const key = audioEngine.sourceUrl
    if (!key) return null
    if (this.cargada === key) return key
    if (this.cargando) return this.cargando

    this.cargando = (async () => {
      try {
        const buffer = await audioEngine.decode()
        // La pista pudo cambiar mientras se decodificaba.
        const actual = audioEngine.sourceUrl
        if (!actual) return null
        const mono = toMono(buffer)
        await this.pedir({ type: 'load', key: actual, mono, rate: buffer.sampleRate }, [
          mono.buffer,
        ])
        this.cargada = actual
        return actual
      } finally {
        this.cargando = null
      }
    })()

    return this.cargando
  }

  /**
   * Espectro de cada 1/fps entre `start` y `end`, calculado en el worker.
   *
   * Devuelve vistas sobre un único buffer, no arrays sueltos: un export largo
   * son decenas de miles de filas y crear un `Uint8Array` por cada una cuesta
   * más que el propio análisis. Son de solo lectura para quien las recibe.
   */
  async rows(start: number, end: number, fps: number): Promise<Uint8Array[]> {
    const key = await this.asegurarCargada()
    if (!key) return []

    // La corrección de sonoridad viaja con la petición: el worker desplaza la
    // ventana de decibelios igual que el analizador en vivo, o el vídeo
    // exportado reaccionaría distinto de la preview.
    const offsetDb = audioEngine.autoGainDb
    let listas = filasDe(await this.pedir({ type: 'rows', key, start, end, fps, offsetDb }))

    // La pista cambió entre la carga y la petición: se recarga y se reintenta
    // UNA vez. Sin el tope, dos cambios de pista seguidos dejarían esto girando.
    if (!listas) {
      this.cargada = null
      const otra = await this.asegurarCargada()
      if (!otra) return []
      listas = filasDe(await this.pedir({ type: 'rows', key: otra, start, end, fps, offsetDb }))
      if (!listas) return []
    }

    const { data, frames, bins } = listas
    const filas: Uint8Array[] = new Array(frames)
    for (let i = 0; i < frames; i++) filas[i] = data.subarray(i * bins, (i + 1) * bins)
    return filas
  }

  /**
   * Mide la sonoridad de la pista y la publica en el store.
   *
   * Aquí solo se MIDE. Aplicar o no la corrección lo decide la interfaz, que es
   * la que conoce el ajuste del documento — si esto la aplicara por su cuenta,
   * habría dos sitios mandando sobre el mismo número.
   *
   * Falla en silencio a propósito: sin medida no se corrige, que es exactamente
   * cómo se comportaba la aplicación antes.
   */
  async medirSonoridad(): Promise<number | null> {
    const key = await this.asegurarCargada()
    if (!key) return null
    const respuesta = await this.pedir({ type: 'lufs', key })
    if (respuesta.type !== 'lufs') return null
    // La pista pudo cambiar mientras se medía: publicar ahora el número de la
    // anterior sería peor que no tener ninguno.
    if (audioEngine.sourceUrl !== key) return null
    useStore.getState().setTrackLufs(Number.isFinite(respuesta.lufs) ? respuesta.lufs : null)
    return respuesta.lufs
  }
}

export const spectrogramClient = new SpectrogramClient()

/**
 * Al cambiar de pista se vuelve a medir su sonoridad.
 *
 * Se cablea aquí y no en `audio.ts` porque la dependencia solo puede ir en este
 * sentido. Y se hace al cargar, no la primera vez que alguien pida un análisis:
 * durante la reproducción normal nadie pide espectrogramas, así que esperar
 * dejaría el auto-gain sin aplicar justo cuando más se nota.
 */
audioEngine.onTrackChanged(() => {
  // La medida vieja no vale para la pista nueva.
  useStore.getState().setTrackLufs(null)
  void spectrogramClient.medirSonoridad().catch(() => {})
})
