import { readWave, type Wave } from '../shapes/orb'
import { t } from '../i18n'
import { FFT_SIZE, MIN_DB, MAX_DB } from './fft'
import { energyOf, fluxOf } from './bands'
import { detectarFormato, rescatarComoWav, type Formato } from './rescateAudio'

/**
 * The browser cannot read the audio that was loaded.
 *
 * It exists because silence was the worst possible warning: an AIFF (what
 * rekordbox and Logic export) left the duration at zero, and with it the play
 * button disabled FOREVER, without a single message. From outside it is
 * indistinguishable from a broken application — and that is how it stayed for
 * the first outsider who used it.
 *
 * The message is stored already written for whoever is going to read it: what
 * format it is and what to do with it. Whoever shows it only has to paint
 * `message`.
 */
export class AudioIlegible extends Error {
  readonly formato: Formato

  constructor(formato: Formato) {
    super(explicar(formato))
    this.name = 'AudioIlegible'
    this.formato = formato
  }
}

function explicar(formato: Formato): string {
  const convertir =
    t('Conviértelo a MP3 o WAV y vuelve a cargarlo (en Música: Archivo → Convertir; ') +
    t('en rekordbox, exporta como WAV).')
  switch (formato) {
    case 'ALAC':
      return t('Este archivo es un M4A con Apple Lossless (ALAC) y Chrome no sabe reproducirlo. {0}', convertir)
    case 'WMA':
      return t('Este archivo es un WMA de Windows Media y Chrome no sabe reproducirlo. {0}', convertir)
    case 'AIFF':
    case 'CAF':
      return t('Este {0} viene comprimido con un códec que Chrome no trae. {1}', formato, convertir)
    case 'desconocido':
      return t('No he podido leer este archivo: puede que no sea audio o que esté dañado. {0}', convertir)
    default:
      return t('Chrome no ha podido decodificar este {0}. {1}', formato, convertir)
  }
}

/** The bounds of the audible spectrum we draw and select over. */
export const FREQ_MIN = 20
export const FREQ_MAX = 20000

/**
 * The audio engine (Web Audio API).
 *
 * It loads an MP3, plays/pauses it and exposes in real time both the overall
 * volume and the analysis by frequency band (low/mid/high), normalised 0..1, for
 * the visual engine to read every frame.
 *
 * These bands are the basis of the modulation equaliser to come.
 */
/** The looping playback region (seconds). */
export interface LoopRange {
  start: number
  end: number
}

/** Which live input is connected, to show it and to remember it. */
export interface LiveInfo {
  /** A tab, window or screen (`getDisplayMedia`), or an input device. */
  kind: 'display' | 'device'
  label: string
  deviceId: string | null
}

class AudioEngine {
  private ctx: AudioContext
  private analyser: AnalyserNode
  /**
   * The OUTPUT delay that lines up what is heard with what is seen.
   *
   * It sits between the analyser and the speakers, not before: the analyser has
   * to keep measuring the audio undelayed, or the compensation would be applied
   * twice. The export's recording track does not pass through here either —
   * there the sound comes from the file and has to stay glued to the timeline.
   */
  private outputDelay: DelayNode
  /**
   * The analyser's two inputs: the file and the live input.
   *
   * They never both sound: switching source means setting one to 1 and the other
   * to 0. With gains rather than connecting and disconnecting nodes because it is
   * idempotent — `disconnect` throws if the node was not connected — and because
   * that way the graph always has the same shape, whatever happens with the
   * files.
   */
  private fileInput: GainNode
  private liveInput: GainNode
  /**
   * What reaches the speakers. At 0 while live, always.
   *
   * Live input already sounds on its own: the YouTube tab is heard by whoever is
   * playing it, and a microphone sent out through the speakers feeds back. But
   * the analyser has to stay hanging off the destination, or the browser stops
   * processing it: that is why it is muted at the end and not cut earlier.
   */
  private monitor: GainNode
  /** Where file and live input meet before splitting (analysis, output, recording). */
  private mezcla: GainNode
  /**
   * The ANALYSIS branch's delay: the output equipment's latency (Bluetooth
   * headphones and the like), so what is seen waits for what is heard. It does
   * not touch what goes to the speakers.
   */
  private analysisDelay: DelayNode
  /** The device latency, in seconds (0 = none). */
  private deviceLatency = 0
  /**
   * The track's loudness correction, in dB (see `loudness.ts`).
   *
   * It is applied to the MODULATION SIGNAL, never to what is heard: correcting
   * the playback volume would be deciding for the user how they listen to their
   * music. What is evened out is how much the effects react, so a preset tuned
   * with one track works with the next.
   */
  private autoGain = 0
  private trackCbs: (() => void)[] = []
  private el: HTMLAudioElement
  private freq: Uint8Array<ArrayBuffer>
  private source: MediaElementAudioSourceNode | null = null
  private endedCb: (() => void) | null = null
  private loop: LoopRange | null = null
  private loopRaf = 0
  private recDest: MediaStreamAudioDestinationNode | null = null
  /**
   * The RECORDING track's delay.
   *
   * With a file it is 0: the sound comes from the file itself and stays glued to
   * the timeline. Live, the image trails the sound by however long the analysis
   * takes (there is no way to delay the room), so the RECORDED sound is delayed
   * by the same amount for the beat and the flash to coincide in the video.
   */
  private recDelay: DelayNode | null = null
  /**
   * A generator of zeros plugged into the recording.
   *
   * `MediaRecorder` stops writing video when no samples reach its audio track:
   * with a long silence (or an input that is not sounding yet), 2.5 s of
   * recording came out as 0.23 s. A constant source at 0 adds nothing audible
   * and keeps the track alive.
   */
  private keepAlive: ConstantSourceNode | null = null
  /** The live input that is running, if any. */
  private liveStream: MediaStream | null = null
  private liveNode: MediaStreamAudioSourceNode | null = null
  private liveStartedAt = 0
  private info: LiveInfo | null = null
  private liveCbs = new Set<() => void>()
  private liveEndedCbs = new Set<() => void>()
  /** The live input's «sensitivity», in dB: its equivalent of the file's auto-gain. */
  private liveTrim = 0
  private timeBuf: Float32Array<ArrayBuffer>
  // A spectrum imposed from outside (offline render): while it is set, the
  // energy comes from here and not from whatever the speakers are playing.
  private frozenSpectrum: Uint8Array | null = null
  /**
   * The sample rate the imposed spectrum WAS COMPUTED AT.
   *
   * In the real application it always matches the context's, and not by chance:
   * `decodeAudioData` RESAMPLES whatever it is given to the `AudioContext`'s
   * rate, so a 44.1 kHz MP3 comes back as a 48 kHz buffer if that is where the
   * output runs. The worker computes the spectrogram over that already-resampled
   * buffer.
   *
   * It exists because of the SYNTHETIC spectra: the visual tests build a ramp of
   * bins by hand, and without being able to pin the rate, the mapping from bins
   * to hertz was decided by the machine's sound device. Changing headphones
   * moved the context from 44,100 to 48,000 and the reference frame came out
   * different without a single line of code changing — it really happened, and
   * it took a whole bisection to discover the culprit was not in the
   * repository.
   */
  private frozenRate = 0
  private decoded: AudioBuffer | null = null
  private decodedFor: string | null = null
  private waveAsked: string | null = null
  // Is `this.freq`'s spectrum already THIS frame's? See `beginFrame`.
  private freqFresh = false
  /**
   * The PREVIOUS frame's spectrum, for the spectral flux.
   *
   * A beat is not "a lot of energy", it is energy that APPEARS: the previous
   * instant is needed to see it. It is kept here and not in the visual engine
   * because it is a property of the analysis and not of any effect — and that
   * way both paths, the live one and the offline render's imposed spectrum,
   * share the same history and fire in the same places.
   */
  private prevFreq: Uint8Array<ArrayBuffer>
  private prevFrozen: Uint8Array | null = null
  // The loaded track's `blob:` url, so it can be released when the audio changes.
  private currentUrl: string | null = null

  constructor() {
    this.ctx = new AudioContext()
    this.analyser = this.ctx.createAnalyser()
    // The SAME size as the offline FFT (`fft.ts`), which is why it is imported
    // from there instead of writing the number twice: if the two paths drift
    // apart, the preview and the exported video react differently with no error
    // raised.
    this.analyser.fftSize = FFT_SIZE
    this.analyser.smoothingTimeConstant = 0.8
    this.analyser.minDecibels = MIN_DB
    this.analyser.maxDecibels = MAX_DB
    this.freq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    this.prevFreq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    this.timeBuf = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4))

    /*
      The graph, apart from the file element (see `ensureGraph`):

        file → fileInput ┐         ┌→ analysisDelay → analyser → (silence)
                         ├→ mix ──┼→ outputDelay → monitor → speakers
        live → liveInput ┘         └→ recDelay → recording (when asked for)

      The analysis runs on its own branch (2026-09-19) so it can be delayed by
      the EQUIPMENT's latency without delaying what is heard: with Bluetooth
      headphones the sound arrives ~200 ms late, and what has to happen is that
      the image waits, not that the sound waits longer. With the latency at 0
      each branch's signal is exactly what it was before, when everything hung
      off the analyser.

      The analyser ends in a MUTE node connected to the output: with nothing
      downstream, a browser may stop processing it.

      The delay is computed with the context's REAL rate, which need not be
      44.1 kHz: at 48 kHz half a window is 42.7 ms, not 46.
    */
    this.fileInput = this.ctx.createGain()
    this.liveInput = this.ctx.createGain()
    this.liveInput.gain.value = 0
    this.mezcla = this.ctx.createGain()
    this.monitor = this.ctx.createGain()
    this.outputDelay = this.ctx.createDelay(1)
    this.outputDelay.delayTime.value = FFT_SIZE / 2 / this.ctx.sampleRate
    this.analysisDelay = this.ctx.createDelay(1)
    this.analysisDelay.delayTime.value = 0
    const mudo = this.ctx.createGain()
    mudo.gain.value = 0
    this.fileInput.connect(this.mezcla)
    this.liveInput.connect(this.mezcla)
    this.mezcla.connect(this.analysisDelay)
    this.analysisDelay.connect(this.analyser)
    this.analyser.connect(mudo)
    mudo.connect(this.ctx.destination)
    this.mezcla.connect(this.outputDelay)
    this.outputDelay.connect(this.monitor)
    this.monitor.connect(this.ctx.destination)

    this.el = new Audio()
    // No `crossOrigin`: everything that sounds here comes from a `blob:`
    // created in this very page, so there is no origin to negotiate. Asking for
    // it anyway adds nothing and in some browsers marks the element as
    // cross-origin, which is a very quiet way to end up with no sound.
  }

  /**
   * The loaded audio's decoded samples, for analysing it without playing it.
   * Cached per source: decoding a long MP3 takes seconds.
   */
  async decode(): Promise<AudioBuffer> {
    const src = this.el.src
    if (!src) throw new Error(t('No hay audio cargado'))
    if (this.decoded && this.decodedFor === src) return this.decoded
    const bytes = await (await fetch(src)).arrayBuffer()
    this.decoded = await this.ctx.decodeAudioData(bytes)
    this.decodedFor = src
    return this.decoded
  }

  /** Changes when `waveform` would return something else for the same instant. */
  get waveSource(): string {
    return this.liveActive ? 'live' : this.decoded ? `${this.decodedFor}@${this.autoGain}` : ''
  }

  /**
   * The sound's waveform from second `time` on, with the auto-gain applied.
   *
   * It comes from the decoded song and not from the analyser, so the preview,
   * a paused scrub and the export read the same samples. Until the song is
   * decoded there is none. Live there is no song: it is what is being heard.
   */
  waveform(time: number, seconds: number, smooth: number): Wave | null {
    if (this.liveActive) {
      const buf = new Float32Array(this.analyser.fftSize)
      this.analyser.getFloatTimeDomainData(buf)
      return readWave(buf, buf, this.ctx.sampleRate, 0, seconds, 10 ** (this.liveTrim / 20), smooth)
    }
    if (!this.decoded || this.decodedFor !== this.el.src) {
      if (this.el.src && this.waveAsked !== this.el.src) {
        this.waveAsked = this.el.src
        this.decode().catch(() => {}) // unreadable: the figure stays without a wave
      }
      return null
    }
    const left = this.decoded.getChannelData(0)
    const right = this.decoded.numberOfChannels > 1 ? this.decoded.getChannelData(1) : left
    return readWave(left, right, this.decoded.sampleRate, time, seconds, 10 ** (this.autoGain / 20), smooth)
  }

  /**
   * Sets (or clears, with `null`) the spectrum `getEnergy` will return.
   *
   * `sampleRate` is the rate that spectrum was computed at. Without it the
   * context's is used, which is only correct if the spectrum came from the live
   * analyser.
   */
  setFrozenSpectrum(spectrum: Uint8Array | null, sampleRate?: number) {
    // The imposed one that was there becomes the previous one: in the offline
    // render the frames are imposed in order, so this rebuilds the same history
    // the analyser has live.
    this.prevFrozen = this.frozenSpectrum
    this.frozenSpectrum = spectrum
    this.frozenRate = sampleRate && sampleRate > 0 ? sampleRate : this.ctx.sampleRate
  }

  /**
   * Opens a new frame: it invalidates the cached spectrum.
   *
   * The analyser returns ONE spectrum per instant, so asking it once per control
   * was asking N times for the same thing. With 20 effects of two controls that
   * was 40 `getByteFrequencyData` calls per frame, each copying the whole bin
   * array: the cost grew with exactly what we want to scale.
   *
   * `VisualEngine.step` calls it, which is where BOTH the preview and the
   * offline render pass through. If `getEnergy` were ever called outside a
   * frame, it would return the last one's spectrum — which is right: outside a
   * frame there is no new instant to measure.
   */
  beginFrame() {
    // The spectrum read in the frame just ending becomes the previous one. Only
    // if it WAS read: in a frame with no control hooked to the sound,
    // `this.freq` still holds the one from two frames back and copying it would
    // give an invented flux.
    if (this.freqFresh) this.prevFreq.set(this.freq)
    this.freqFresh = false
  }

  /**
   * Loads an audio file (MP3, WAV, M4A…): the user's File or the restored Blob.
   *
   * It WAITS for the browser to confirm it can read it, and only then counts the
   * track as loaded. It used to be taken as good the moment the `src` was
   * assigned, and a format Chrome does not decode — AIFF, CAF, ALAC: what comes
   * out of rekordbox, Logic and Apple Music — left the application with the file
   * name in place, the duration at zero and the play button dark without a
   * word.
   *
   * If the browser rejects it, it is rebuilt as a WAV (see `rescateAudio.ts`):
   * AIFF and CAF are usually uncompressed PCM, that is, the same sound with a
   * different header. If that fails too, it throws `AudioIlegible` with a
   * message already written to be shown on screen.
   */
  async loadFile(file: File | Blob): Promise<void> {
    // The previous url is ALWAYS released: while it exists, the browser holds
    // the whole MP3 even though it no longer sounds. Changing track ten times
    // without this leaves ten files alive in memory until the page reloads.
    this.releaseUrl()
    // The PREVIOUS track's correction stops being valid right here, not when
    // the new one finishes loading: between the two there is now a real wait
    // (the browser has to confirm it can read the file), and during that time
    // the effects would be reacting with the previous song's setting. Measuring
    // the new one is worth waiting for; running it mistuned is not.
    this.setAutoGainDb(0)
    this.el.onended = () => this.endedCb?.()
    this.ensureGraph()

    if (await this.intentarFuente(file)) {
      this.avisarCambioDePista()
      return
    }

    const wav = await rescatarComoWav(file)
    if (wav && (await this.intentarFuente(wav))) {
      this.avisarCambioDePista()
      return
    }

    // There is no way: the application is left with NO track (better that than
    // one that does not sound) and the reason is reported.
    const formato = detectarFormato(await file.slice(0, 65536).arrayBuffer())
    this.releaseUrl()
    this.el.removeAttribute('src')
    this.el.load()
    this.decoded = null
    this.decodedFor = null
    this.avisarCambioDePista()
    throw new AudioIlegible(formato)
  }

  /**
   * Points the element at a blob and waits for the browser's verdict: `true` if
   * it read the metadata, `false` if it rejected it.
   */
  private intentarFuente(fuente: Blob): Promise<boolean> {
    this.releaseUrl()
    const url = URL.createObjectURL(fuente)
    this.currentUrl = url
    this.decoded = null
    this.decodedFor = null
    const el = this.el
    el.src = url
    el.load()
    return new Promise((resolve) => {
      const limpiar = () => {
        el.removeEventListener('loadedmetadata', ok)
        el.removeEventListener('error', mal)
        clearTimeout(temporizador)
      }
      const ok = () => {
        limpiar()
        resolve(true)
      }
      const mal = () => {
        limpiar()
        resolve(false)
      }
      // A local file does not take long to give up its metadata, however long
      // it is: if it has said nothing after twenty seconds, it is not going to.
      // Without this cap, a file the browser neither rejects nor opens would
      // leave the load hanging forever and we would be back to the old
      // silence.
      const temporizador = setTimeout(mal, 20000)
      el.addEventListener('loadedmetadata', ok)
      el.addEventListener('error', mal)
    })
  }

  /**
   * Announces that the track has changed (or been removed).
   *
   * It exists so `spectrogramClient` can measure the loudness without `audio.ts`
   * having to know about it: the client already imports from here, and the other
   * way round would be a circular dependency.
   */
  onTrackChanged(cb: () => void) {
    this.trackCbs.push(cb)
  }

  private avisarCambioDePista() {
    // The old correction is no good for the new track, and until the new one is
    // measured, not correcting beats correcting with another song's number.
    // Through the setter, so the analyser's window also goes back into place:
    // leaving it shifted would measure the new track on the previous one's
    // scale.
    this.setAutoGainDb(0)
    for (const cb of this.trackCbs) cb()
  }

  /** The loudness correction to apply to the signal, in dB. */
  get autoGainDb(): number {
    return this.autoGain
  }

  setAutoGainDb(db: number) {
    this.autoGain = Number.isFinite(db) ? db : 0
    this.applyDbWindow()
  }

  /** The live input's «sensitivity», in dB (positive = reacts more). */
  get liveTrimDb(): number {
    return this.liveTrim
  }

  setLiveTrimDb(db: number) {
    this.liveTrim = Number.isFinite(db) ? db : 0
    this.applyDbWindow()
  }

  /**
   * Places the analyser's decibel window according to the active source.
   *
   * The correction is applied by MOVING the window, not by retouching what it
   * returns. The 0..255 values are clipped at both ends: on a loud track the
   * lows already saturate, so adding the correction afterwards raises nothing
   * while on the quiet track it does — and the two tracks ended up FURTHER apart
   * than uncorrected. By lowering the window, a quiet signal is measured in the
   * range where it actually lives.
   *
   * File and live input keep their number SEPARATELY: loading another project's
   * track sets auto-gain to 0 while it is measured, and with a single number
   * that wiped the sensitivity tuned for the live input.
   */
  private applyDbWindow() {
    const db = this.liveActive ? this.liveTrim : this.autoGain
    this.analyser.minDecibels = MIN_DB - db
    this.analyser.maxDecibels = MAX_DB - db
  }

  /** Removes the loaded audio (when opening a project with no track). */
  clear() {
    this.el.pause()
    this.el.removeAttribute('src')
    this.el.load()
    this.releaseUrl()
    this.decoded = null
    this.decodedFor = null
    this.setLoop(null)
    this.avisarCambioDePista()
  }

  /** Releases the loaded track's `blob:` url, if there is one. */
  private releaseUrl() {
    if (!this.currentUrl) return
    URL.revokeObjectURL(this.currentUrl)
    this.currentUrl = null
  }

  /** Moves playback to an instant (seconds). */
  seek(time: number) {
    this.el.currentTime = time
    this.vaciarAnalisis()
  }

  /**
   * Empties the analysis delay line (the device latency).
   *
   * On pause it keeps the last few hundred milliseconds of audio, and on a seek
   * or on resuming it would let them out: the image would react for a while to a
   * sound that is no longer playing. A delay node cannot be emptied, so it is
   * swapped for a new one, which is cheap. The LOOP's jumps deliberately do not
   * come through here: there the late-arriving sound is the end of the loop and
   * the image has to keep showing it.
   */
  private vaciarAnalisis() {
    if (!(this.deviceLatency > 0) || this.liveActive) return
    this.analysisDelay.disconnect()
    this.mezcla.disconnect(this.analysisDelay)
    this.analysisDelay = this.ctx.createDelay(1)
    this.analysisDelay.delayTime.value = this.deviceLatency
    this.mezcla.connect(this.analysisDelay)
    this.analysisDelay.connect(this.analyser)
  }

  /**
   * Sets (or clears, with `null`) the region that plays on a loop.
   *
   * The jump is watched with rAF and not with the `timeupdate` event, which only
   * fires ~4 times a second: with that, the loop would overshoot by up to 250 ms,
   * which is audible. Outside the loop we do NOT force the position, so the
   * playhead can be dragged freely; the confinement applies when play is
   * pressed.
   */
  setLoop(loop: LoopRange | null) {
    this.loop = loop && loop.end > loop.start ? loop : null
    if (this.loop && !this.loopRaf) {
      this.loopRaf = requestAnimationFrame(this.watchLoop)
    } else if (!this.loop && this.loopRaf) {
      cancelAnimationFrame(this.loopRaf)
      this.loopRaf = 0
    }
  }

  /** The loop region in force (the exporter reads it to restore it). */
  get loopRange(): LoopRange | null {
    return this.loop
  }

  /**
   * The audio track for recording the export. It is wired to the analyser's
   * output the first time it is asked for and stays: the node is permanent, so
   * its tracks must NOT be stopped when a recording ends.
   */
  recordingStream(): MediaStream {
    if (!this.recDest) {
      this.recDest = this.ctx.createMediaStreamDestination()
      this.recDelay = this.ctx.createDelay(1)
      this.recDelay.delayTime.value = this.recordingDelay()
      this.mezcla.connect(this.recDelay)
      this.recDelay.connect(this.recDest)
      this.keepAlive = this.ctx.createConstantSource()
      this.keepAlive.offset.value = 0
      this.keepAlive.connect(this.recDest)
      this.keepAlive.start()
    }
    return this.recDest.stream
  }

  /**
   * Wires up the file element. Once only: `createMediaElementSource` cannot be
   * called twice on the same element. It is left for the first load (and not for
   * the constructor) because from that moment on the element's sound only comes
   * out through the audio context.
   */
  private ensureGraph() {
    if (this.source) return
    this.source = this.ctx.createMediaElementSource(this.el)
    this.source.connect(this.fileInput)
  }

  // --- Live input -------------------------------------------------------------

  /**
   * Connects a live input (tab, system or device) to the analysis.
   *
   * The caller opens it (`mediaDevices.ts`): here it is only hooked up. The file
   * is paused and its input muted, the speakers stop receiving anything, the
   * visual latency stops being subtracted and the live clock starts counting.
   */
  startLive(stream: MediaStream, info: LiveInfo) {
    this.stopLive(false)
    this.el.pause()
    this.liveStream = stream
    this.liveNode = this.ctx.createMediaStreamSource(stream)
    this.liveNode.connect(this.liveInput)
    this.fileInput.gain.value = 0
    this.liveInput.gain.value = 1
    this.monitor.gain.value = 0
    if (this.recDelay) this.recDelay.delayTime.value = this.recordingDelay()
    // Live there is no output equipment to compensate for: it sounds in the room.
    this.analysisDelay.delayTime.value = 0
    this.info = info
    this.liveStartedAt = this.ctx.currentTime
    for (const pista of stream.getAudioTracks()) pista.addEventListener('ended', this.pistaTerminada)
    // It is switched on from a click, which is exactly what the browser wants
    // in order to wake the context.
    void this.ctx.resume()
    this.applyDbWindow()
    for (const cb of this.liveCbs) cb()
  }

  /**
   * Disconnects the live input and leaves the file as it was. `avisar` false
   * when it is called only to clean up before connecting another input.
   */
  stopLive(avisar = true) {
    const stream = this.liveStream
    if (!stream) return
    for (const pista of stream.getAudioTracks()) pista.removeEventListener('ended', this.pistaTerminada)
    for (const pista of stream.getTracks()) pista.stop()
    this.liveNode?.disconnect()
    this.liveNode = null
    this.liveStream = null
    this.info = null
    this.liveInput.gain.value = 0
    this.fileInput.gain.value = 1
    this.monitor.gain.value = 1
    if (this.recDelay) this.recDelay.delayTime.value = this.recordingDelay()
    this.analysisDelay.delayTime.value = this.deviceLatency
    this.applyDbWindow()
    if (avisar) for (const cb of this.liveCbs) cb()
  }

  /**
   * The track cut out on its own: the device was unplugged or «Stop sharing»
   * was pressed. Everything is disconnected and announced separately, so the
   * interface can say what happened instead of simply going back to
   * «stopped».
   */
  private pistaTerminada = () => {
    this.stopLive()
    for (const cb of this.liveEndedCbs) cb()
  }

  get liveActive(): boolean {
    return this.liveStream !== null
  }

  get liveInfo(): LiveInfo | null {
    return this.info
  }

  /**
   * Seconds since the live input was switched on.
   *
   * By the audio context's clock and not by `performance.now()`: it is the one
   * that stamps the samples being analysed, and it neither stops nor speeds up
   * with `requestAnimationFrame`'s jumps.
   */
  get liveElapsed(): number {
    return this.liveStream ? Math.max(0, this.ctx.currentTime - this.liveStartedAt) : 0
  }

  /** Announces the live input being switched on or off. It returns how to stop listening. */
  onLiveChanged(cb: () => void): () => void {
    this.liveCbs.add(cb)
    return () => this.liveCbs.delete(cb)
  }

  /** Announces when the live input cuts out on its own. */
  onLiveEnded(cb: () => void): () => void {
    this.liveEndedCbs.add(cb)
    return () => this.liveEndedCbs.delete(cb)
  }

  /**
   * The level of what is coming in right now (RMS, 0..1), for the meter.
   *
   * From the waveform and not from the spectrum: it is what a level meter shows,
   * and it does not depend on the decibel window the sensitivity moves.
   */
  readLevel(): number {
    const buf = this.timeBuf.subarray(0, this.analyser.fftSize)
    this.analyser.getFloatTimeDomainData(buf)
    let suma = 0
    for (let i = 0; i < buf.length; i++) suma += buf[i] * buf[i]
    return Math.sqrt(suma / buf.length)
  }

  private watchLoop = () => {
    const loop = this.loop
    if (!loop) {
      this.loopRaf = 0
      return
    }
    if (!this.el.paused && this.el.currentTime >= loop.end - 0.01) {
      this.el.currentTime = loop.start
    }
    this.loopRaf = requestAnimationFrame(this.watchLoop)
  }

  /** Registers a callback for when the audio ends. */
  onEnded(cb: () => void) {
    this.endedCb = cb
  }

  /**
   * Starts playback.
   *
   * It throws an error with a presentable message if it cannot: the browser
   * refuses `play()` in a fair few cases (the autoplay policy, a format it does
   * not read, an audio context that will not wake) and the rejected promise was
   * lost with nobody catching it — the button stayed on ▶ and absolutely
   * nothing happened.
   */
  async play() {
    // Live the file does not sound: its input is at 0 and so are the speakers.
    // Playing it would be moving a position nobody hears.
    if (this.liveActive) {
      throw new Error(t('Con la entrada en directo activa no se reproduce el fichero.'))
    }
    this.vaciarAnalisis()
    try {
      await this.ctx.resume()
    } catch {
      // A failed `resume` does not always prevent playback; what decides is the
      // state the context ends up in, which is checked just below.
    }
    if (this.ctx.state !== 'running') {
      throw new Error(
        t('El navegador no ha dejado abrir la salida de sonido. Haz clic en la ') +
          t('página y vuelve a darle a reproducir; si sigue igual, comprueba que ') +
          t('esta pestaña no esté silenciada (clic derecho en la pestaña → Activar sonido).'),
      )
    }
    // With the loop active, always start INSIDE the selected region.
    const loop = this.loop
    if (loop && (this.el.currentTime < loop.start || this.el.currentTime >= loop.end - 0.01)) {
      this.el.currentTime = loop.start
    }
    try {
      await this.el.play()
    } catch (error) {
      const nombre = error instanceof Error ? error.name : ''
      if (nombre === 'NotAllowedError') {
        throw new Error(
          t('El navegador ha bloqueado la reproducción. Haz clic en cualquier ') +
            t('parte de la página y vuelve a pulsar reproducir.'),
        )
      }
      throw new Error(
        t('No se ha podido reproducir el audio cargado. Prueba a cargarlo de ') +
          t('nuevo, o conviértelo a MP3 o WAV.'),
      )
    }
  }

  /**
   * The state of the sound output, for the warning and for the diagnostics
   * page: what to look at when somebody says "there is no sound".
   */
  get estadoSalida(): {
    contexto: AudioContextState
    frecuencia: number
    cableado: boolean
    fuente: 'file' | 'live'
    monitor: number
  } {
    return {
      contexto: this.ctx.state,
      frecuencia: this.ctx.sampleRate,
      cableado: this.source !== null,
      fuente: this.liveActive ? 'live' : 'file',
      monitor: this.monitor.gain.value,
    }
  }

  pause() {
    this.el.pause()
  }

  get duration() {
    return this.el.duration || 0
  }

  get currentTime() {
    return this.el.currentTime
  }

  /** The spectrum's bin count (half of fftSize). */
  get binCount(): number {
    return this.analyser.frequencyBinCount
  }

  get sampleRate(): number {
    return this.ctx.sampleRate
  }

  /**
   * How far behind the live analysis runs, in seconds.
   *
   * The `AnalyserNode` measures the last `FFT_SIZE` samples: its window ends
   * NOW, so its centre of mass falls half a window earlier. That is 46 ms at
   * 44.1 kHz — four times more than with the old 1024 window, and already
   * audible as a lag between the kick and the visual hit.
   *
   * It cannot be fixed by looking ahead: the missing samples have not sounded
   * yet. What can be done is DELAYING the sound by the same amount, which is
   * what `outputDelay` does. The offline render does the other half by centring
   * its window (see `fft.ts`); the two have to move together or the preview and
   * the export stop matching.
   *
   * It comes from the context's REAL rate and not from a hand-written 44100: at
   * 48 kHz half a window is 42.7 ms, not 46.
   */
  get visualLatency(): number {
    // Live there is no output delay to compensate for: the sound does not pass
    // through here, it sounds in the room (see `songClock`).
    return this.liveActive ? 0 : FFT_SIZE / 2 / this.ctx.sampleRate + this.deviceLatency
  }

  /**
   * The output EQUIPMENT's latency, in milliseconds (Bluetooth headphones,
   * interfaces with a large buffer…). It delays the analysis and the visual
   * clock, not the sound. It belongs to the MACHINE, not the project: the
   * application stores it, not the document, and it does not affect the export
   * (which pairs image and sound in the
   * fichero).
   */
  setDeviceLatency(ms: number) {
    this.deviceLatency = Math.max(0, Math.min(800, Number.isFinite(ms) ? ms : 0)) / 1000
    if (!this.liveActive) this.analysisDelay.delayTime.value = this.deviceLatency
    if (this.recDelay) this.recDelay.delayTime.value = this.recordingDelay()
  }

  /**
   * How much to delay the audio RECORDED with ⏺ so it lines up with the image.
   *
   * Live, half a window (the image comes from the analysis, which is centred).
   * With a file, the device latency: the image waits for it, so the recorded
   * audio has to wait the same or the video would come out out of step.
   */
  private recordingDelay(): number {
    return this.liveActive ? FFT_SIZE / 2 / this.ctx.sampleRate : this.deviceLatency
  }

  /**
   * The loaded track's identity (its `blob:` url), or `null` with no audio.
   *
   * It serves as a cache key: two analyses of the same blob are the same
   * analysis, and changing track has to invalidate everything derived from
   * it.
   */
  get sourceUrl(): string | null {
    return this.currentUrl
  }

  /** Copies the current spectrum (magnitudes 0..255 per bin) into `out`, to draw it. */
  readSpectrum(out: Uint8Array<ArrayBuffer>) {
    this.analyser.getByteFrequencyData(out)
  }

  /**
   * The mean energy (0..1) of an arbitrary frequency range [loHz, hiHz].
   *
   * It is the modulation signal: the user picks the range by dragging on the
   * spectrum.
   *
   * The spectrum is read from the analyser ONCE per frame (see `beginFrame`)
   * and shared out among every control.
   *
   * Both paths — the live one and the offline render's imposed spectrum — go
   * through `energyOf`, the same function. Having it duplicated here was the way
   * for the preview and the exported video to drift apart the day someone
   * touched one of the two calculations and not the other.
   */
  getEnergy(loHz: number, hiHz: number): number {
    const frozen = this.frozenSpectrum
    if (frozen) return energyOf(frozen, this.frozenRate, loHz, hiHz)
    if (!this.freqFresh) {
      this.analyser.getByteFrequencyData(this.freq)
      this.freqFresh = true
    }
    return energyOf(this.freq, this.ctx.sampleRate, loHz, hiHz)
  }

  /**
   * A band's spectral flux: how much energy RISES against the previous frame. It
   * is the signal beats are detected with.
   */
  getFlux(loHz: number, hiHz: number): number {
    const frozen = this.frozenSpectrum
    if (frozen) {
      const prev = this.prevFrozen
      return prev ? fluxOf(frozen, prev, this.frozenRate, loHz, hiHz) : 0
    }
    if (!this.freqFresh) {
      this.analyser.getByteFrequencyData(this.freq)
      this.freqFresh = true
    }
    return fluxOf(this.freq, this.prevFreq, this.ctx.sampleRate, loHz, hiHz)
  }
}

/**
 * The calculation lives in `bands.ts`, which does not depend on Web Audio and
 * can therefore be checked with no browser. It is re-exported from here because
 * the engine's time map uses it over the offline spectrogram: it is the SAME
 * calculation the live analyser does, and if the two differed the video's speed
 * in the preview and in the export would not match either.
 */
export { energyOf }

/** The single instance shared by the whole app. */
export const audioEngine = new AudioEngine()
