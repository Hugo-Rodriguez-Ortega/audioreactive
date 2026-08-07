import { audioEngine } from './audio'
import { useStore } from '../store/useStore'
import { downscale, engineRef } from './VisualEngine'
import { spectrogramClient } from './spectrogramClient'
import type { SequenceTarget } from './saveTarget'

/**
 * Export de vídeo.
 *
 * La grabación es EN TIEMPO REAL (canvas.captureStream + MediaRecorder): dura
 * lo mismo que el fragmento. Es a propósito — toda la reacción visual se cocina
 * con el análisis FFT en vivo, así que renderizar más rápido que el reloj
 * exigiría rehacer el análisis en un OfflineAudioContext y desacoplar el motor
 * del ticker. Mientras el export sea de segundos, no compensa.
 */

/** Qué se produce: un vídeo, una secuencia, o el fotograma actual como imagen. */
export type ExportFormat = 'mp4' | 'seq' | 'png' | 'jpeg'

export const IS_VIDEO: Record<ExportFormat, boolean> = {
  mp4: true,
  seq: false,
  png: false,
  jpeg: false,
}

/**
 * Formatos que recorren el fragmento entero en vez de capturar un instante.
 *
 * Va aparte de `IS_VIDEO` porque una secuencia comparte con el vídeo casi todo
 * —el rango, los fotogramas por segundo, el bucle de render— pero no es un
 * fichero ni lleva audio, y tratarla como vídeo la metería por el camino del
 * codificador.
 */
export const IS_SEQUENCE: Record<ExportFormat, boolean> = {
  mp4: false,
  seq: true,
  png: false,
  jpeg: false,
}

/**
 * Candidatos de MP4 según lleve audio o no. Sin audio hay que pedir un mime
 * SOLO de vídeo: si se pide `avc1,mp4a` y no se adjunta pista de audio,
 * MediaRecorder falla al arrancar.
 */
const MP4_CANDIDATES = {
  withAudio: [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ],
  videoOnly: ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'],
}

/** Mejor mime de MP4 disponible, o `null` si el navegador no puede grabarlo. */
export function pickMimeType(withAudio: boolean): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  const list = MP4_CANDIDATES[withAudio ? 'withAudio' : 'videoOnly']
  return list.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

/** ¿Puede este navegador grabar vídeo MP4? (para pintar la UI) */
export function supportsMp4(): boolean {
  return pickMimeType(true) !== null || pickMimeType(false) !== null
}

export interface ExportOptions {
  range: { start: number; end: number }
  fps: number
  withAudio: boolean
  onProgress: (progress: number) => void
  isCancelled: () => boolean
}

/** Graba el fragmento indicado. Devuelve `null` si el usuario lo cancela. */
export async function exportVideo(opts: ExportOptions): Promise<Blob | null> {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')

  const mimeType = pickMimeType(opts.withAudio)
  if (!mimeType) {
    throw new Error('Este navegador no puede grabar MP4. Prueba con Chrome actualizado.')
  }

  const { start, end } = opts.range
  if (!(end > start)) throw new Error('El fragmento a exportar está vacío')

  const stream = engine.beginExport(opts.fps)
  if (opts.withAudio) {
    for (const track of audioEngine.recordingStream().getAudioTracks()) {
      stream.addTrack(track)
    }
  }

  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })

  // Durante la grabación no hay bucle: la pasada es de un solo tiro.
  const previousLoop = audioEngine.loopRange
  audioEngine.setLoop(null)

  try {
    audioEngine.seek(start)
    await audioEngine.play()
    recorder.start(200)

    const cancelled = await playUntil(end, start, opts)

    recorder.stop()
    audioEngine.pause()
    await stopped

    return cancelled ? null : new Blob(chunks, { type: mimeType })
  } finally {
    // Solo la pista de vídeo: la de audio cuelga de un nodo permanente y
    // detenerla dejaría mudos los exports siguientes.
    for (const track of stream.getVideoTracks()) track.stop()
    audioEngine.setLoop(previousLoop)
    engine.endExport()
  }
}

/** Espera a que la reproducción alcance `end`. Devuelve `true` si se canceló. */
function playUntil(
  end: number,
  start: number,
  opts: ExportOptions,
): Promise<boolean> {
  return new Promise((resolve) => {
    const tick = () => {
      if (opts.isCancelled()) return resolve(true)
      const t = audioEngine.currentTime
      opts.onProgress(Math.max(0, Math.min((t - start) / (end - start), 1)))
      if (t >= end - 0.01) return resolve(false)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

/** ¿Puede este navegador codificar sin grabar en tiempo real? */
export function supportsOffline(): boolean {
  return typeof VideoEncoder !== 'undefined'
}

export interface OfflineOptions extends ExportOptions {
  onStage: (stage: 'analizando' | 'renderizando' | 'cerrando') => void
  /** Supermuestreo: se dibuja a este factor y se reduce al codificar. */
  scale: number
  /** Bits por segundo del vídeo. */
  bitrate: number
}

/**
 * Bitrate recomendado para un tamaño y unos fotogramas por segundo.
 *
 * Se calcula por BITS POR PÍXEL, no con un número fijo: lo que come bitrate es
 * la cantidad de píxeles nuevos por segundo. 0.12 bpp es sobrado para imagen
 * limpia; esto genera grano, trazados y glitch, que es justo lo que peor
 * comprime, así que se va bastante por encima.
 */
export function suggestedBitrate(width: number, height: number, fps: number): number {
  return Math.round(width * height * fps * 0.22)
}

/**
 * Export OFFLINE: analiza el audio entero, luego dibuja y codifica fotograma a
 * fotograma con marcas de tiempo exactas.
 *
 * La diferencia con la grabación en tiempo real es de fondo: MediaRecorder va
 * contra el reloj de pared, así que un fotograma lento queda cocido en el
 * vídeo como un tirón. Aquí cada fotograma vale exactamente 1/fps pase lo que
 * pase, tarde lo que tarde en dibujarse.
 */
export async function exportVideoOffline(opts: OfflineOptions): Promise<Blob | null> {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')

  const { start, end } = opts.range
  if (!(end > start)) throw new Error('El fragmento a exportar está vacío')

  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, QUALITY_HIGH } =
    await import('mediabunny')

  opts.onStage('analizando')
  const buffer = await audioEngine.decode()
  const spectrogram = await spectrogramClient.rows(start, end, opts.fps)

  // Se para la reproducción: en offline no suena nada, se lee de las muestras.
  audioEngine.pause()

  const { format } = useStore.getState()
  const canvas = engine.beginOffline(opts.scale, start)
  // El codificador recibe SIEMPRE el tamaño final: si se supermuestrea, se
  // dibuja grande y se reduce aquí, que es de donde sale la nitidez.
  const salida = opts.scale > 1 ? downscale(canvas, format) : canvas
  const contexto = opts.scale > 1 ? salida.getContext('2d')! : null

  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
  const video = new CanvasSource(salida, { codec: 'avc', bitrate: opts.bitrate })
  output.addVideoTrack(video, { frameRate: opts.fps })

  const audio = opts.withAudio
    ? new AudioBufferSource({ codec: 'aac', bitrate: QUALITY_HIGH })
    : null
  if (audio) output.addAudioTrack(audio)

  try {
    await output.start()

    if (audio) await audio.add(sliceBuffer(buffer, start, end))

    opts.onStage('renderizando')
    // Los shaders se compilan en el primer uso: si eso cae dentro del vídeo,
    // se ve como un parón. Se hace antes de empezar a contar fotogramas.
    audioEngine.setFrozenSpectrum(spectrogram[0], buffer.sampleRate)
    // Y los mapas de tiempo de los vídeos con efecto de velocidad tienen que
    // estar terminados ANTES del primer fotograma: si no, los primeros
    // saldrían con la tabla vieja (o a velocidad natural) y el resto con la
    // nueva, y ese corte quedaría grabado en el fichero.
    await engine.timeMapsReady()
    engine.warmUp()

    const dt = 1 / opts.fps
    for (let i = 0; i < spectrogram.length; i++) {
      if (opts.isCancelled()) return null
      audioEngine.setFrozenSpectrum(spectrogram[i], buffer.sampleRate)
      // Las capas de vídeo no se reproducen aquí: hay que llevarlas al
      // fotograma exacto y esperar a que estén, o se codificaría el anterior.
      await engine.seekVideos(start + i * dt)
      // El instante de canción de ESTE fotograma, no el número de fotogramas
      // dibujados: es lo que hace que los LFOs caigan en el mismo sitio del
      // compás que en la vista previa. Sin esto, exportar un fragmento que
      // empieza en el segundo 30 los arrancaría desde cero y el vídeo saldría
      // desfasado respecto a lo que se había ajustado en pantalla.
      engine.renderFrame(dt, start + i * dt)
      if (contexto) contexto.drawImage(canvas, 0, 0, format.width, format.height)
      await video.add(i * dt, dt)
      opts.onProgress((i + 1) / spectrogram.length)
    }

    opts.onStage('cerrando')
    await output.finalize()
    const bytes = output.target.buffer
    return bytes ? new Blob([bytes], { type: 'video/mp4' }) : null
  } finally {
    audioEngine.setFrozenSpectrum(null)
    engine.endOffline()
    if (output.state === 'started') await output.cancel()
  }
}

/** Recorta el trozo de audio del fragmento exportado. */
function sliceBuffer(buffer: AudioBuffer, start: number, end: number): AudioBuffer {
  const rate = buffer.sampleRate
  const from = Math.max(0, Math.floor(start * rate))
  const length = Math.max(1, Math.floor((end - start) * rate))
  const out = new AudioBuffer({
    length,
    sampleRate: rate,
    numberOfChannels: buffer.numberOfChannels,
  })
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c).subarray(from, from + length)
    out.copyToChannel(src, c)
  }
  return out
}

/** Captura el fotograma actual como imagen. */
export async function exportFrame(format: 'png' | 'jpeg', scale = 1): Promise<Blob> {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')
  // El JPEG no tiene transparencia; la calidad 0.92 es la del propio navegador.
  return engine.snapshot(format === 'png' ? 'image/png' : 'image/jpeg', 0.92, scale)
}

// El guardado del fichero vive ahora en `saveTarget.ts`: hay que elegir el
// destino ANTES de exportar (mientras el clic del usuario sigue vigente), así
// que ya no puede ser una función suelta que se llama al final.

/**
 * Secuencia de imágenes: un PNG por fotograma, escritos según salen.
 *
 * Es lo primero que se pide para meter esto en After Effects o Resolve, y por
 * dentro es el MISMO bucle determinista que el vídeo — mismo espectrograma
 * pre-calculado, mismos instantes de canción, mismos mapas de tiempo. Solo
 * cambia dónde acaba cada fotograma. Reutilizarlo no es pereza: dos bucles
 * distintos acabarían dando dos resultados distintos, y descubrirlo costaría
 * comparar un vídeo con una secuencia fotograma a fotograma.
 *
 * Los fotogramas se escriben UNO A UNO en la carpeta, no se acumulan: 3.600
 * fotogramas de 4K en PNG son varios gigas y guardarlos para el final tumbaría
 * la pestaña justo al terminar el render.
 *
 * No lleva audio: una secuencia de imágenes no tiene dónde meterlo, y quien la
 * exporta ya trae su pista en el montaje de destino.
 */
export interface SequenceOptions extends Omit<ExportOptions, 'withAudio'> {
  onStage: (stage: 'analizando' | 'renderizando' | 'cerrando') => void
  scale: number
  /** Nombre base de cada fichero: `<base>_0001.png`. */
  baseName: string
  target: SequenceTarget
}

/** Devuelve cuántos fotogramas se escribieron, o `null` si se canceló. */
export async function exportPngSequence(opts: SequenceOptions): Promise<number | null> {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')

  const { start, end } = opts.range
  if (!(end > start)) throw new Error('El fragmento a exportar está vacío')

  opts.onStage('analizando')
  // El buffer solo hace falta por su frecuencia de muestreo, que es la que usó
  // el worker. Coincide con la del contexto (`decodeAudioData` remuestrea), pero
  // se pasa explícita para no depender de que eso siga siendo cierto.
  const buffer = await audioEngine.decode()
  const spectrogram = await spectrogramClient.rows(start, end, opts.fps)
  audioEngine.pause()

  const { format } = useStore.getState()
  const canvas = engine.beginOffline(opts.scale, start)
  const salida = opts.scale > 1 ? downscale(canvas, format) : canvas
  const contexto = opts.scale > 1 ? salida.getContext('2d')! : null

  // Cuántos dígitos necesita el número de fotograma. Con menos, el orden
  // alfabético del explorador pondría el 10 antes que el 2 y la secuencia
  // entraría desordenada en el montaje.
  const digitos = Math.max(4, String(spectrogram.length).length)

  try {
    opts.onStage('renderizando')
    audioEngine.setFrozenSpectrum(spectrogram[0], buffer.sampleRate)
    await engine.timeMapsReady()
    engine.warmUp()

    const dt = 1 / opts.fps
    for (let i = 0; i < spectrogram.length; i++) {
      if (opts.isCancelled()) return null
      audioEngine.setFrozenSpectrum(spectrogram[i], buffer.sampleRate)
      await engine.seekVideos(start + i * dt)
      engine.renderFrame(dt, start + i * dt)
      if (contexto) contexto.drawImage(canvas, 0, 0, format.width, format.height)

      const blob = await new Promise<Blob>((resolve, reject) => {
        salida.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('No se pudo leer el lienzo'))),
          'image/png',
        )
      })
      await opts.target.writeFrame(
        `${opts.baseName}_${String(i + 1).padStart(digitos, '0')}.png`,
        blob,
      )
      opts.onProgress((i + 1) / spectrogram.length)
    }

    opts.onStage('cerrando')
    return spectrogram.length
  } finally {
    audioEngine.setFrozenSpectrum(null)
    engine.endOffline()
  }
}
