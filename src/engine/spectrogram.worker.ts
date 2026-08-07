/**
 * Espectrograma offline, fuera del hilo principal.
 *
 * El análisis sin reproducir (mapas de tiempo, arrastre de la cabeza, export)
 * es la única parte pesada de la aplicación que no la hace la GPU: son miles de
 * FFT seguidas, y en el hilo principal se notan como la pestaña congelada justo
 * después de soltar un deslizador. Con la ventana de 4096 cada una cuesta unas
 * cuatro veces más que antes, así que dejarlo donde estaba no era una opción.
 *
 * **El worker se queda las muestras.** Antes cada análisis empezaba mezclando la
 * canción entera a mono otra vez — una pasada por todas las muestras por cada
 * arrastre de la cabeza. Ahora se mandan una sola vez por pista, y las
 * peticiones siguientes solo llevan el rango.
 *
 * Importa el MISMO `spectrogramOfMono` que usaba el hilo principal, no una copia
 * adaptada: el render offline tiene que ser determinista y dar exactamente los
 * mismos bytes: dos exports del mismo proyecto que no coincidieran serían
 * imposibles de diagnosticar.
 */

import { spectrogramOfMono } from './fft'
import { integratedLufs } from './loudness'

interface Cargadas {
  key: string
  mono: Float32Array
  rate: number
}

let cargadas: Cargadas | null = null

export type PeticionWorker =
  | { type: 'load'; id: number; key: string; mono: Float32Array; rate: number }
  | {
      type: 'rows'
      id: number
      key: string
      start: number
      end: number
      fps: number
      offsetDb: number
    }
  | { type: 'lufs'; id: number; key: string }

export type RespuestaWorker =
  | { type: 'loaded'; id: number }
  // `data` lleva TODOS los fotogramas pegados en un solo buffer en vez de un
  // array de arrays: un export largo son decenas de miles de filas, y
  // transferirlas una a una cuesta más que el análisis.
  | { type: 'rows'; id: number; data: Uint8Array; frames: number; bins: number }
  | { type: 'rows'; id: number; missing: true }
  | { type: 'lufs'; id: number; lufs: number }

const responder = (msg: RespuestaWorker, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(msg, transfer)

self.onmessage = (e: MessageEvent<PeticionWorker>) => {
  const msg = e.data

  if (msg.type === 'load') {
    cargadas = { key: msg.key, mono: msg.mono, rate: msg.rate }
    responder({ type: 'loaded', id: msg.id })
    return
  }

  // Cambiar de pista mientras había una petición en vuelo: se contesta que no
  // están, y el cliente vuelve a cargar. Analizar con las muestras de OTRA
  // canción daría un resultado plausible y silenciosamente equivocado.
  if (!cargadas || cargadas.key !== msg.key) {
    responder({ type: 'rows', id: msg.id, missing: true })
    return
  }

  if (msg.type === 'lufs') {
    // Recorre la pista entera dos veces (los dos filtros de la ponderación) más
    // una tercera para los bloques. En el hilo principal sería otro tirón justo
    // al cargar el tema; aquí no se nota.
    responder({ type: 'lufs', id: msg.id, lufs: integratedLufs(cargadas.mono, cargadas.rate) })
    return
  }

  const filas = spectrogramOfMono(
    cargadas.mono,
    cargadas.rate,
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
