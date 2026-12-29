import { t } from '../i18n'
import { fontsReady } from '../fonts'
import { audioEngine } from './audio'
import { useStore } from '../store/useStore'
import { downscale, engineRef } from './VisualEngine'
import { spectrogramClient } from './spectrogramClient'
import type { SequenceTarget, WritableSink } from './saveTarget'
import type { FrameSink } from './frameSink'
import { depthReady, depthStatus } from './depth'
import { allNodes } from '../store/tree'
import { svgStampsReady } from './glyphAtlas'
import { autoGainDb } from './loudness'
import { pickRecordingFormat, type RecordingFormat } from './recordingFormat'

/**
 * Video export.
 *
 * The recording is REAL TIME (canvas.captureStream + MediaRecorder): it lasts as
 * long as the fragment. That is deliberate — all the visual reaction is cooked
 * with the live FFT analysis, so rendering faster than the clock would mean
 * redoing the analysis in an OfflineAudioContext and decoupling the engine from
 * the ticker. While the export is a matter of seconds, it does not pay off.
 */

/** What is produced: a video, a sequence, or the current frame as an image. */
export type ExportFormat = 'mp4' | 'seq' | 'png' | 'jpeg'

export const IS_VIDEO: Record<ExportFormat, boolean> = {
  mp4: true,
  seq: false,
  png: false,
  jpeg: false,
}

/**
 * The formats that walk the whole fragment instead of capturing one instant.
 *
 * It is kept apart from `IS_VIDEO` because a sequence shares nearly everything
 * with a video — the range, the frame rate, the render loop — but it is neither
 * a file nor does it carry audio, and treating it as a video would send it down
 * the encoder's path.
 */
export const IS_SEQUENCE: Record<ExportFormat, boolean> = {
  mp4: false,
  seq: true,
  png: false,
  jpeg: false,
}

/**
 * MP4 candidates depending on whether it carries audio. With no audio a
 * VIDEO-ONLY mime has to be requested: if `avc1,mp4a` is asked for and no audio
 * track is attached, MediaRecorder fails to start.
 */
const MP4_CANDIDATES = {
  withAudio: [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ],
  videoOnly: ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'],
}

/** The best MP4 mime available, or `null` if the browser cannot record it. */
export function pickMimeType(withAudio: boolean): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  const list = MP4_CANDIDATES[withAudio ? 'withAudio' : 'videoOnly']
  return list.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

/** Can this browser record MP4 video? (for painting the UI) */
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

/** A real-time recording in progress. */
export interface RealtimeRecording {
  /** Bytes produced so far. */
  readonly bytes: number
  readonly format: RecordingFormat
  /**
   * Finishes and returns the video. With `sink` it is already written to disk
   * and it returns `null`.
   */
  stop(): Promise<Blob | null>
  /** Finishes keeping nothing (and deletes what was half-written into the `sink`). */
  cancel(): Promise<void>
}

/**
 * Starts recording what is seen (and what is heard) until `stop` is called.
 *
 * It knows nothing about ranges or tracks: it is the piece shared by the
 * real-time export of a fragment and the live ⏺ Record button, which has no
 * end.
 *
 * The chunks come out every second. With `sink` they are written to disk as they
 * arrive — in order, chained, because together they ARE the file; without it
 * they are joined in memory.
 */
export function startRealtimeRecording(opts: {
  fps: number
  withAudio: boolean
  format?: RecordingFormat
  sink?: WritableSink
}): RealtimeRecording {
  const engine = engineRef.current
  if (!engine) throw new Error(t('El motor visual todavía no está listo'))

  const format =
    opts.format ??
    (typeof MediaRecorder === 'undefined'
      ? null
      : pickRecordingFormat(opts.withAudio, (t) => MediaRecorder.isTypeSupported(t)))
  if (!format) throw new Error(t('Este navegador no puede grabar vídeo. Prueba con Chrome actualizado.'))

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
    // The video track only: the audio one hangs from a permanent node and
    // stopping it would leave the following recordings mute.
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

/** Records the given fragment. It returns `null` if the user cancels. */
export async function exportVideo(opts: ExportOptions): Promise<Blob | null> {
  if (!engineRef.current) throw new Error(t('El motor visual todavía no está listo'))

  const mimeType = pickMimeType(opts.withAudio)
  if (!mimeType) {
    throw new Error(t('Este navegador no puede grabar MP4. Prueba con Chrome actualizado.'))
  }

  const { start, end } = opts.range
  if (!(end > start)) throw new Error(t('El fragmento a exportar está vacío'))

  // During the recording there is no loop: the pass is a single take.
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

/** Waits for playback to reach `end`. It returns `true` if it was cancelled. */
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

/** Can this browser encode without recording in real time? */
export function supportsOffline(): boolean {
  return typeof VideoEncoder !== 'undefined'
}

/**
 * The video codecs that can be offered, and with which container.
 *
 * **The list of what `mediabunny` knows how to package is NOT the list of what
 * can be exported.** The container only provides the envelope; the one encoding
 * is the browser, and there availability changes by version, by system and even
 * by whether there is hardware acceleration. Promising H.265 or ProRes because
 * they appear in a table of types is promising what cannot be delivered.
 *
 * That is why this is not a fixed list: the browser is ASKED with
 * `VideoEncoder.isConfigSupported` and whatever it says yes to is offered. When
 * Chrome adds a new one, it will show up by itself.
 */
export interface CodecOption {
  id: string
  label: string
  hint: string
  /** The codec string WebCodecs understands, for asking and for configuring. */
  codecString: string
  /** Which container it belongs to. */
  container: 'mp4' | 'webm'
  /** The codec's name in mediabunny's vocabulary. */
  mediabunny: 'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8'
}

const CANDIDATOS: CodecOption[] = [
  {
    id: 'avc',
    label: 'H.264',
    hint: t('El de siempre: lo abre todo'),
    codecString: 'avc1.640028',
    container: 'mp4',
    mediabunny: 'avc',
  },
  {
    id: 'av1',
    label: t('AV1'),
    hint: t('Mejor calidad por bit; más lento de codificar y de abrir'),
    codecString: 'av01.0.04M.08',
    container: 'webm',
    mediabunny: 'av1',
  },
  {
    id: 'vp9',
    label: t('VP9'),
    hint: t('WebM, buena calidad y muy compatible con la web'),
    codecString: 'vp09.00.10.08',
    container: 'webm',
    mediabunny: 'vp9',
  },
  {
    id: 'hevc',
    label: 'H.265',
    hint: t('Rara vez disponible: Chrome no suele poder codificarlo'),
    codecString: 'hvc1.1.6.L93.B0',
    container: 'mp4',
    mediabunny: 'hevc',
  },
]

/**
 * The codecs THIS machine can really encode.
 *
 * It is asked once and cached: the answer does not change during the session,
 * and `isConfigSupported` can be slow on first use.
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
          // A codec string the browser does not even recognise throws instead
          // of answering no. It is a "no" all the same.
        }
      }
      return salida
    })()
  }
  return codecsCache
}

/**
 * Can this browser export video WITH TRANSPARENCY?
 *
 * Today, in Chrome, the answer is no: alpha in WebM travels as a separate VP9
 * stream and the encoder does not accept `alpha: 'keep'`. It is asked rather
 * than assumed, so that the day it is supported it shows up by itself.
 *
 * In the meantime, whoever needs transparency has the PNG SEQUENCE, which
 * carries it natively and is besides what After Effects and Resolve ask for.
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
  /** Supersampling: it is drawn at this factor and scaled down when encoding. */
  scale: number
  /** The video's bits per second. */
  bitrate: number
  /** The chosen codec. Without one, H.264 in MP4, which is the usual. */
  codec?: CodecOption
  /**
   * An already-open file to write into AS IT ENCODES (see `writeAt`). Without
   * it, the video is joined in memory and returned whole at the end.
   */
  sink?: WritableSink
}

/**
 * What the offline export returns: the whole video, `'en-disco'` if it was
 * written into the file as it came out, or `null` if it was cancelled.
 */
export type OfflineResult = Blob | 'en-disco' | null

/**
 * The recommended bitrate for a size and a frame rate.
 *
 * It is computed by BITS PER PIXEL, not with a fixed number: what eats bitrate
 * is the amount of new pixels per second. 0.12 bpp is plenty for clean imagery;
 * this generates grain, paths and glitch, which is precisely what compresses
 * worst, so it goes well above that.
 */
export function suggestedBitrate(width: number, height: number, fps: number): number {
  return Math.round(width * height * fps * 0.22)
}

/**
 * OFFLINE export: it analyses the whole audio, then draws and encodes frame by
 * frame with exact timestamps.
 *
 * The difference from real-time recording is fundamental: MediaRecorder runs
 * against the wall clock, so a slow frame is baked into the video as a stutter.
 * Here each frame is worth exactly 1/fps whatever happens, however long it takes
 * to draw.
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
      // The container rules the audio codec: AAC does not go in WebM, and Opus
      // is what that container expects.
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
 * The offline render's deterministic loop, shared by every destination.
 *
 * It analyses the fragment's audio, draws each frame at its exact song instant
 * and hands it to the destination. It returns `false` if it was cancelled; the
 * destination cancels itself (in the `finally`) if the end was not reached.
 *
 * Each frame is worth exactly 1/fps whatever happens, however long it takes to
 * draw: that is the fundamental difference from real-time recording, where a
 * slow frame is baked into the video as a stutter.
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
  if (!engine) throw new Error(t('El motor visual todavía no está listo'))

  const { start, end } = opts.range
  if (!(end > start)) throw new Error(t('El fragmento a exportar está vacío'))

  // «Cancel» has to answer during the slow preparations too, not only between frames.
  const unlessCancelled = <T>(work: Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      const poll = setInterval(() => {
        if (opts.isCancelled()) reject(new Cancelled())
      }, 200)
      work.then(resolve, reject).finally(() => clearInterval(poll))
    })

  opts.onStage('analizando')
  const buffer = await audioEngine.decode()
  // The loudness correction shifts every row, and right after opening a project
  // it may not be measured yet: exporting without it gives a different video.
  const { autoGain, trackLufs } = useStore.getState()
  if (autoGain && trackLufs === null) {
    try {
      const lufs = await unlessCancelled(spectrogramClient.medirSonoridad())
      if (lufs !== null) audioEngine.setAutoGainDb(autoGainDb(lufs))
    } catch (error) {
      if (error instanceof Cancelled) return false
      throw error
    }
  }
  // The analysis starts before the range so envelopes, beats, trails and echoes
  // arrive at the first frame already running, as they do in the preview.
  const lead = Math.min(start, Math.max(PRE_ROLL_SECONDS, engine.echoPreRoll()))
  const dt = 1 / opts.fps
  const warmFrames = Math.floor(lead * opts.fps)
  let rows: Uint8Array[]
  try {
    rows = await unlessCancelled(
      spectrogramClient.rows(start - warmFrames * dt, end, opts.fps),
    )
  } catch (error) {
    if (error instanceof Cancelled) return false
    throw error
  }
  const spectrogram = rows.slice(warmFrames)

  // Playback is stopped: offline nothing sounds, it is read from the samples.
  audioEngine.pause()

  let terminado = false
  // Preparing is inside too: a failure here must still hand the canvas back.
  try {
    const { format } = useStore.getState()
    const canvas = engine.beginOffline(opts.scale, start - warmFrames * dt)
    // The destination ALWAYS receives the final size: if it is supersampled, it
    // is drawn large and scaled down here, which is where the sharpness comes
    // from.
    const salida = opts.scale > 1 ? downscale(canvas, format) : canvas
    const contexto = opts.scale > 1 ? salida.getContext('2d')! : null

    await destino.begin({
      canvas: salida,
      width: format.width,
      height: format.height,
      fps: opts.fps,
      frames: spectrogram.length,
      audio: () => sliceBuffer(buffer, start, end),
    })

    opts.onStage('renderizando')
    // The shaders compile on first use: if that falls inside the video it shows
    // as a freeze. It is done before frames start being counted.
    audioEngine.setFrozenSpectrum(rows[0], buffer.sampleRate)
    await unlessCancelled(engine.mediaReady())
    // And the time maps of the videos with a speed effect have to be finished
    // BEFORE the first frame: otherwise the first ones would come out with the
    // old table (or at natural speed) and the rest with the new one, and that
    // cut would be baked into the file.
    await unlessCancelled(engine.timeMapsReady())
    // And the fonts: if one finished loading halfway through the render, the
    // jump from the fallback typeface to the real one would be baked into the
    // file.
    await unlessCancelled(fontsReady())
    // And the SVGs the Balls stamp with, for the same reason: they load as
    // images, asynchronously.
    await unlessCancelled(svgStampsReady())
    // And the depth maps: without them, the first frames would come out with no
    // effect and the rest with it.
    await unlessCancelled(depthReady())
    const failedDepth = allNodes(useStore.getState().layers).some(
      (n) => n.kind === 'layer' && n.imageUrl && depthStatus(n.imageUrl) === 'error',
    )
    if (failedDepth) throw new Error(t('No se ha podido calcular el mapa de profundidad.'))
    // And the stems' tables: the first time, this is where the song gets
    // separated, so it can take a while — but never inside the video.
    await unlessCancelled(engine.stemsReady())
    engine.warmUp()
    engine.rewindOffline(start - warmFrames * dt)
    // Drawn and thrown away: the run-up to the first frame.
    for (let i = 0; i < warmFrames; i++) {
      if (opts.isCancelled()) return false
      const instant = start - (warmFrames - i) * dt
      audioEngine.setFrozenSpectrum(rows[i], buffer.sampleRate)
      await engine.seekVideos(instant)
      await engine.depthFramesReady()
      engine.renderFrame(dt, instant)
    }
    for (let i = 0; i < spectrogram.length; i++) {
      if (opts.isCancelled()) return false
      audioEngine.setFrozenSpectrum(spectrogram[i], buffer.sampleRate)
      // The video layers do not play here: they have to be taken to the exact
      // frame and awaited, or the previous one would be encoded.
      await engine.seekVideos(start + i * dt)
      // And, if any video layer uses depth, THIS frame's map: in the preview it
      // may run one behind, in the file it may not.
      await engine.depthFramesReady()
      // THIS frame's song instant, not the number of frames drawn: it is what
      // makes the LFOs land at the same place in the bar as in the preview.
      // Without this, exporting a fragment starting at second 30 would start
      // them from zero and the video would come out out of step with what had
      // been tuned on screen.
      engine.renderFrame(dt, start + i * dt)
      if (contexto) contexto.drawImage(canvas, 0, 0, format.width, format.height)
      await destino.frame(i, i * dt, dt)
      opts.onProgress((i + 1) / spectrogram.length)
    }

    opts.onStage('cerrando')
    await destino.finish()
    terminado = true
    return true
  } catch (error) {
    if (error instanceof Cancelled) return false
    throw error
  } finally {
    audioEngine.setFrozenSpectrum(null)
    engine.endOffline()
    // The controls were left as in the last exported frame.
    void engine.previewAt(audioEngine.currentTime)
    if (!terminado) await destino.cancel()
  }
}

/** Trims the audio slice of the exported fragment. */
/** How much of the song is run before the first exported frame. */
const PRE_ROLL_SECONDS = 1.5

class Cancelled extends Error {}

function sliceBuffer(buffer: AudioBuffer, start: number, end: number): AudioBuffer {
  const rate = buffer.sampleRate
  const from = Math.max(0, Math.floor(start * rate))
  const length = Math.max(1, Math.floor((end - start) * rate))
  // The whole song: no second copy of it in memory.
  if (from === 0 && length === buffer.length) return buffer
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

/** Captures the current frame as an image. */
export async function exportFrame(format: 'png' | 'jpeg', scale = 1): Promise<Blob> {
  const engine = engineRef.current
  if (!engine) throw new Error(t('El motor visual todavía no está listo'))
  // JPEG has no transparency; quality 0.92 is the browser's own.
  return engine.snapshot(format === 'png' ? 'image/png' : 'image/jpeg', 0.92, scale)
}

// Saving the file now lives in `saveTarget.ts`: the destination has to be
// chosen BEFORE exporting (while the user's click is still valid), so it can no
// longer be a loose function called at the end.

/**
 * An image sequence: one PNG per frame, written as they come out.
 *
 * It is the first thing asked for in order to take this into After Effects or
 * Resolve, and inside it is the SAME deterministic loop as the video — the same
 * precomputed spectrogram, the same song instants, the same time maps. Only
 * where each frame ends up changes. Reusing it is not laziness: two different
 * loops would end up giving two different results, and discovering that would
 * mean comparing a video with a sequence frame by frame.
 *
 * The frames are written ONE BY ONE into the folder, not accumulated: 3,600
 * frames of 4K PNG are several gigabytes and keeping them until the end would
 * bring the tab down right as the render finished.
 *
 * It carries no audio: an image sequence has nowhere to put it, and whoever
 * exports one already has their track in the destination montage.
 */
export interface SequenceOptions extends Omit<ExportOptions, 'withAudio'> {
  onStage: (stage: 'analizando' | 'renderizando' | 'cerrando') => void
  scale: number
  /** The base name of each file: `<base>_0001.png`. */
  baseName: string
  target: SequenceTarget
}

/** It returns how many frames were written, or `null` if it was cancelled. */
export async function exportPngSequence(opts: SequenceOptions): Promise<number | null> {
  let lienzo: HTMLCanvasElement | null = null
  // How many digits the frame number needs. With fewer, the explorer's
  // alphabetical order would put 10 before 2 and the sequence would enter the
  // montage out of order.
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
          (b) => (b ? resolve(b) : reject(new Error(t('No se pudo leer el lienzo')))),
          'image/png',
        )
      })
      await opts.target.writeFrame(`${opts.baseName}_${String(i + 1).padStart(digitos, '0')}.png`, blob)
      escritos = i + 1
    },
    // Each frame is already written as it comes out: there is nothing to close,
    // and whatever was written before cancelling stays (they are loose, valid
    // files).
    async finish() {},
    async cancel() {},
  }

  const completo = await renderOffline(opts, destino)
  return completo ? escritos : null
}
