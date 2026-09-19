import { fontsReady } from '../fonts'
import { audioEngine } from './audio'
import { useStore } from '../store/useStore'
import { downscale, engineRef, type VisualEngine } from './VisualEngine'
import { spectrogramClient } from './spectrogramClient'
import type { SequenceTarget, WritableSink } from './saveTarget'
import type { FrameSink } from './frameSink'
import { depthReady } from './depth'
import { pickRecordingFormat, type RecordingFormat } from './recordingFormat'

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

/** Una grabación en tiempo real en marcha. */
export interface RealtimeRecording {
  /** Bytes producidos hasta ahora. */
  readonly bytes: number
  readonly format: RecordingFormat
  /**
   * Termina y devuelve el vídeo. Con `sink` ya está escrito en el disco y
   * devuelve `null`.
   */
  stop(): Promise<Blob | null>
  /** Termina sin quedarse nada (y borra lo escrito a medias en el `sink`). */
  cancel(): Promise<void>
}

/**
 * Empieza a grabar lo que se ve (y lo que suena) hasta que se llame a `stop`.
 *
 * No sabe nada de rangos ni de pistas: es la pieza común del export en tiempo
 * real de un fragmento y del botón ⏺ Grabar del directo, que no tiene final.
 *
 * Los trozos salen cada segundo. Con `sink` se escriben en el disco según llegan
 * —en orden, encadenados, porque juntos SON el fichero—; sin él se juntan en
 * memoria.
 */
export function startRealtimeRecording(opts: {
  fps: number
  withAudio: boolean
  format?: RecordingFormat
  sink?: WritableSink
}): RealtimeRecording {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')

  const format =
    opts.format ??
    (typeof MediaRecorder === 'undefined'
      ? null
      : pickRecordingFormat(opts.withAudio, (t) => MediaRecorder.isTypeSupported(t)))
  if (!format) throw new Error('Este navegador no puede grabar vídeo. Prueba con Chrome actualizado.')

  const stream = engine.beginExport(opts.fps)
  if (opts.withAudio) {
    for (const track of audioEngine.recordingStream().getAudioTracks()) {
      stream.addTrack(track)
    }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: 12_000_000,
  })
  const chunks: Blob[] = []
  let bytes = 0
  let escritura: Promise<void> = Promise.resolve()
  let fallo: unknown = null
  const sink = opts.sink

  recorder.ondataavailable = (e) => {
    if (e.data.size === 0) return
    bytes += e.data.size
    if (!sink) {
      chunks.push(e.data)
      return
    }
    const trozo = e.data
    escritura = escritura
      .then(() => (fallo ? undefined : sink.write(trozo)))
      .catch((error: unknown) => {
        fallo = error
      })
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })
  recorder.start(1000)

  let cerrado = false
  const terminar = async () => {
    if (recorder.state !== 'inactive') recorder.stop()
    await stopped
    await escritura
    if (cerrado) return
    cerrado = true
    // Solo la pista de vídeo: la de audio cuelga de un nodo permanente y
    // detenerla dejaría mudas las grabaciones siguientes.
    for (const track of stream.getVideoTracks()) track.stop()
    engine.endExport()
  }

  return {
    get bytes() {
      return bytes
    },
    format,
    async stop() {
      await terminar()
      if (sink) {
        if (fallo) {
          await sink.abort()
          throw fallo
        }
        await sink.close()
        return null
      }
      return new Blob(chunks, { type: format.mimeType })
    },
    async cancel() {
      await terminar()
      await sink?.abort()
    },
  }
}

/** Graba el fragmento indicado. Devuelve `null` si el usuario lo cancela. */
export async function exportVideo(opts: ExportOptions): Promise<Blob | null> {
  if (!engineRef.current) throw new Error('El motor visual todavía no está listo')

  const mimeType = pickMimeType(opts.withAudio)
  if (!mimeType) {
    throw new Error('Este navegador no puede grabar MP4. Prueba con Chrome actualizado.')
  }

  const { start, end } = opts.range
  if (!(end > start)) throw new Error('El fragmento a exportar está vacío')

  // Durante la grabación no hay bucle: la pasada es de un solo tiro.
  const previousLoop = audioEngine.loopRange
  audioEngine.setLoop(null)

  try {
    audioEngine.seek(start)
    await audioEngine.play()
    const grabacion = startRealtimeRecording({
      fps: opts.fps,
      withAudio: opts.withAudio,
      format: { mimeType, extension: 'mp4' },
    })

    const cancelled = await playUntil(end, start, opts)
    audioEngine.pause()

    if (cancelled) {
      await grabacion.cancel()
      return null
    }
    return await grabacion.stop()
  } finally {
    audioEngine.setLoop(previousLoop)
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

/**
 * Códecs de vídeo que se pueden ofrecer, y con qué contenedor.
 *
 * **La lista de lo que `mediabunny` sabe empaquetar NO es la lista de lo que se
 * puede exportar.** El contenedor solo pone el sobre; quien codifica es el
 * navegador, y ahí la disponibilidad cambia por versión, por sistema y hasta por
 * si hay aceleración por hardware. Prometer H.265 o ProRes porque aparezcan en
 * una tabla de tipos es prometer lo que no se puede cumplir.
 *
 * Por eso esto no es una lista fija: se le PREGUNTA al navegador con
 * `VideoEncoder.isConfigSupported` y se ofrece lo que conteste que sí. Cuando
 * Chrome añada uno nuevo, aparecerá solo.
 */
export interface CodecOption {
  id: string
  label: string
  hint: string
  /** Cadena de códec que entiende WebCodecs, para preguntar y para configurar. */
  codecString: string
  /** Qué contenedor le corresponde. */
  container: 'mp4' | 'webm'
  /** Nombre del códec en el vocabulario de mediabunny. */
  mediabunny: 'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8'
}

const CANDIDATOS: CodecOption[] = [
  {
    id: 'avc',
    label: 'H.264',
    hint: 'El de siempre: lo abre todo',
    codecString: 'avc1.640028',
    container: 'mp4',
    mediabunny: 'avc',
  },
  {
    id: 'av1',
    label: 'AV1',
    hint: 'Mejor calidad por bit; más lento de codificar y de abrir',
    codecString: 'av01.0.04M.08',
    container: 'webm',
    mediabunny: 'av1',
  },
  {
    id: 'vp9',
    label: 'VP9',
    hint: 'WebM, buena calidad y muy compatible con la web',
    codecString: 'vp09.00.10.08',
    container: 'webm',
    mediabunny: 'vp9',
  },
  {
    id: 'hevc',
    label: 'H.265',
    hint: 'Rara vez disponible: Chrome no suele poder codificarlo',
    codecString: 'hvc1.1.6.L93.B0',
    container: 'mp4',
    mediabunny: 'hevc',
  },
]

/**
 * Los códecs que ESTA máquina puede codificar de verdad.
 *
 * Se pregunta una sola vez y se cachea: la respuesta no cambia durante la
 * sesión, y `isConfigSupported` puede tardar en el primer uso.
 */
let codecsCache: Promise<CodecOption[]> | null = null
export function supportedCodecs(): Promise<CodecOption[]> {
  if (!codecsCache) {
    codecsCache = (async () => {
      if (typeof VideoEncoder === 'undefined') return []
      const salida: CodecOption[] = []
      for (const c of CANDIDATOS) {
        try {
          const r = await VideoEncoder.isConfigSupported({
            codec: c.codecString,
            width: 1920,
            height: 1080,
            bitrate: 8e6,
            framerate: 30,
          })
          if (r.supported) salida.push(c)
        } catch {
          // Una cadena de códec que el navegador ni reconoce lanza en vez de
          // contestar que no. Es un "no" igualmente.
        }
      }
      return salida
    })()
  }
  return codecsCache
}

/**
 * ¿Puede este navegador exportar vídeo CON TRANSPARENCIA?
 *
 * Hoy, en Chrome, la respuesta es que no: el alfa en WebM va como un flujo VP9
 * aparte y el codificador no acepta `alpha: 'keep'`. Se pregunta en vez de
 * darlo por hecho, para que el día que lo admita aparezca solo.
 *
 * Mientras tanto, quien necesite transparencia tiene la SECUENCIA PNG, que la
 * lleva de serie y es además lo que piden After Effects y Resolve.
 */
export async function supportsAlphaVideo(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false
  try {
    const r = await VideoEncoder.isConfigSupported({
      codec: 'vp09.00.10.08',
      width: 640,
      height: 480,
      bitrate: 2e6,
      framerate: 30,
      alpha: 'keep',
    } as VideoEncoderConfig)
    return !!r.supported
  } catch {
    return false
  }
}

export interface OfflineOptions extends ExportOptions {
  onStage: (stage: 'analizando' | 'renderizando' | 'cerrando') => void
  /** Supermuestreo: se dibuja a este factor y se reduce al codificar. */
  scale: number
  /** Bits por segundo del vídeo. */
  bitrate: number
  /** Códec elegido. Sin él, H.264 en MP4, que es lo de siempre. */
  codec?: CodecOption
  /**
   * Fichero ya abierto donde escribir SEGÚN SE CODIFICA (ver `writeAt`). Sin él,
   * el vídeo se junta en memoria y se devuelve entero al final.
   */
  sink?: WritableSink
}

/**
 * Lo que devuelve el export offline: el vídeo entero, `'en-disco'` si se fue
 * escribiendo en el fichero según salía, o `null` si se canceló.
 */
export type OfflineResult = Blob | 'en-disco' | null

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
export async function exportVideoOffline(opts: OfflineOptions): Promise<OfflineResult> {
  const {
    Output,
    Mp4OutputFormat,
    WebMOutputFormat,
    BufferTarget,
    StreamTarget,
    CanvasSource,
    AudioBufferSource,
    QUALITY_HIGH,
  } = await import('mediabunny')

  const codec = opts.codec
  const webm = codec?.container === 'webm'
  /*
    A disco según se codifica (pendiente de la 2.6), si el destino lo permite:
    un tema de cinco minutos en 4K son cientos de megas que, en memoria, se
    juntaban enteros antes de escribir nada. Los trozos se agrupan (`chunked`)
    para no hacer una escritura por fotograma. Sin destino con posición
    —Descargas, Firefox, Safari— se sigue juntando en memoria.
  */
  const fichero = opts.sink?.writeAt ? opts.sink : null
  const target = fichero
    ? new StreamTarget(
        new WritableStream({ write: (c) => fichero.writeAt!(c.position, c.data) }),
        { chunked: true },
      )
    : new BufferTarget()
  const output = new Output({
    format: webm ? new WebMOutputFormat() : new Mp4OutputFormat(),
    target,
  })
  let video: InstanceType<typeof CanvasSource> | null = null

  const destino: FrameSink = {
    async begin({ canvas, fps, audio }) {
      video = new CanvasSource(canvas, {
        codec: codec?.mediabunny ?? 'avc',
        bitrate: opts.bitrate,
      })
      output.addVideoTrack(video, { frameRate: fps })
      // El contenedor manda sobre el códec de audio: AAC no va en WebM, y Opus
      // es lo que ese contenedor espera.
      const pista = opts.withAudio
        ? new AudioBufferSource({ codec: webm ? 'opus' : 'aac', bitrate: QUALITY_HIGH })
        : null
      if (pista) output.addAudioTrack(pista)
      await output.start()
      if (pista) await pista.add(audio())
    },
    async frame(_i, time, duration) {
      await video!.add(time, duration)
    },
    async finish() {
      await output.finalize()
    },
    async cancel() {
      if (output.state === 'started') await output.cancel()
    },
  }

  const completo = await renderOffline(opts, destino)
  if (!completo) return null
  if (fichero) return 'en-disco'
  const bytes = (target as InstanceType<typeof BufferTarget>).buffer
  return bytes ? new Blob([bytes], { type: webm ? 'video/webm' : 'video/mp4' }) : null
}

/**
 * El bucle determinista del render offline, común a todo destino.
 *
 * Analiza el audio del fragmento, dibuja cada fotograma en su instante exacto
 * de canción y se lo pasa al destino. Devuelve `false` si se canceló; el
 * destino se cancela solo (en el `finally`) si no se llegó al final.
 *
 * Cada fotograma vale exactamente 1/fps pase lo que pase, tarde lo que tarde en
 * dibujarse: esa es la diferencia de fondo con la grabación en tiempo real,
 * donde un fotograma lento queda cocido en el vídeo como un tirón.
 */
async function renderOffline(
  opts: {
    range: { start: number; end: number }
    fps: number
    scale: number
    onStage: (stage: 'analizando' | 'renderizando' | 'cerrando') => void
    onProgress: (p: number) => void
    isCancelled: () => boolean
  },
  destino: FrameSink,
): Promise<boolean> {
  const engine = engineRef.current
  if (!engine) throw new Error('El motor visual todavía no está listo')

  const { start, end } = opts.range
  if (!(end > start)) throw new Error('El fragmento a exportar está vacío')

  opts.onStage('analizando')
  const buffer = await audioEngine.decode()
  const spectrogram = await spectrogramClient.rows(start, end, opts.fps)

  // Se para la reproducción: en offline no suena nada, se lee de las muestras.
  audioEngine.pause()

  const { format } = useStore.getState()
  const canvas = engine.beginOffline(opts.scale, start)
  // El destino recibe SIEMPRE el tamaño final: si se supermuestrea, se dibuja
  // grande y se reduce aquí, que es de donde sale la nitidez.
  const salida = opts.scale > 1 ? downscale(canvas, format) : canvas
  const contexto = opts.scale > 1 ? salida.getContext('2d')! : null

  let terminado = false
  try {
    await destino.begin({
      canvas: salida,
      width: format.width,
      height: format.height,
      fps: opts.fps,
      frames: spectrogram.length,
      audio: () => sliceBuffer(buffer, start, end),
    })

    opts.onStage('renderizando')
    // Los shaders se compilan en el primer uso: si eso cae dentro del vídeo,
    // se ve como un parón. Se hace antes de empezar a contar fotogramas.
    audioEngine.setFrozenSpectrum(spectrogram[0], buffer.sampleRate)
    // Y los mapas de tiempo de los vídeos con efecto de velocidad tienen que
    // estar terminados ANTES del primer fotograma: si no, los primeros
    // saldrían con la tabla vieja (o a velocidad natural) y el resto con la
    // nueva, y ese corte quedaría grabado en el fichero.
    await engine.timeMapsReady()
    // Y las fuentes: si una terminara de cargar a mitad del render, el salto de
    // la letra de repuesto a la de verdad quedaría grabado dentro del fichero.
    await fontsReady()
    // Y los mapas de profundidad: sin ellos, los primeros fotogramas saldrían
    // sin el efecto y el resto con él.
    await depthReady()
    engine.warmUp()
    await preRollEcho(engine, start, 1 / opts.fps)

    const dt = 1 / opts.fps
    for (let i = 0; i < spectrogram.length; i++) {
      if (opts.isCancelled()) return false
      audioEngine.setFrozenSpectrum(spectrogram[i], buffer.sampleRate)
      // Las capas de vídeo no se reproducen aquí: hay que llevarlas al
      // fotograma exacto y esperar a que estén, o se codificaría el anterior.
      await engine.seekVideos(start + i * dt)
      // Y, si alguna capa de vídeo usa la profundidad, el mapa de ESTE
      // fotograma: en la vista previa puede ir uno por detrás, en el fichero no.
      await engine.depthFramesReady()
      // El instante de canción de ESTE fotograma, no el número de fotogramas
      // dibujados: es lo que hace que los LFOs caigan en el mismo sitio del
      // compás que en la vista previa. Sin esto, exportar un fragmento que
      // empieza en el segundo 30 los arrancaría desde cero y el vídeo saldría
      // desfasado respecto a lo que se había ajustado en pantalla.
      engine.renderFrame(dt, start + i * dt)
      if (contexto) contexto.drawImage(canvas, 0, 0, format.width, format.height)
      await destino.frame(i, i * dt, dt)
      opts.onProgress((i + 1) / spectrogram.length)
    }

    opts.onStage('cerrando')
    await destino.finish()
    terminado = true
    return true
  } finally {
    audioEngine.setFrozenSpectrum(null)
    engine.endOffline()
    if (!terminado) await destino.cancel()
  }
}

/** Recorta el trozo de audio del fragmento exportado. */
/**
 * Llena el eco antes de empezar a contar fotogramas.
 *
 * El eco no recalcula el pasado, lo archiva (ver `EchoState`), así que exportar
 * un fragmento que empieza en el minuto 2 arrancaría con las copias vacías y se
 * irían llenando a la vista — algo que en la previsualización no pasa, porque
 * allí la reproducción ya venía de antes. Aquí se dibujan en silencio los
 * segundos que el eco necesita, sin emitirlos a ningún sitio.
 *
 * **La aproximación, declarada:** estos fotogramas se dibujan con el espectro
 * del PRIMER instante del rango, no con el que de verdad sonaba entonces. El
 * espectrograma se calcula solo para el trozo que se exporta, y alargarlo hacia
 * atrás obligaría a reindexar el bucle entero. El desajuste dura lo que tarda el
 * eco en renovarse (pasos × separación, décimas de segundo) y solo afecta a
 * exportar un fragmento suelto; exportar desde el principio no lo toca, porque
 * ahí tampoco hay pasado que recordar.
 */
async function preRollEcho(engine: VisualEngine, start: number, dt: number) {
  const segundos = engine.echoPreRoll()
  if (segundos <= 0) return
  const pasos = Math.ceil(segundos / dt)
  for (let i = pasos; i > 0; i--) {
    const instante = Math.max(0, start - i * dt)
    await engine.seekVideos(instante)
    engine.renderFrame(dt, instante)
  }
}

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
  let lienzo: HTMLCanvasElement | null = null
  // Cuántos dígitos necesita el número de fotograma. Con menos, el orden
  // alfabético del explorador pondría el 10 antes que el 2 y la secuencia
  // entraría desordenada en el montaje.
  let digitos = 4
  let escritos = 0

  const destino: FrameSink = {
    async begin({ canvas, frames }) {
      lienzo = canvas
      digitos = Math.max(4, String(frames).length)
    },
    async frame(i) {
      const blob = await new Promise<Blob>((resolve, reject) => {
        lienzo!.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('No se pudo leer el lienzo'))),
          'image/png',
        )
      })
      await opts.target.writeFrame(`${opts.baseName}_${String(i + 1).padStart(digitos, '0')}.png`, blob)
      escritos = i + 1
    },
    // Cada fotograma ya está escrito según sale: no hay nada que cerrar, y lo
    // escrito antes de cancelar se queda (son ficheros sueltos y válidos).
    async finish() {},
    async cancel() {},
  }

  const completo = await renderOffline(opts, destino)
  return completo ? escritos : null
}
