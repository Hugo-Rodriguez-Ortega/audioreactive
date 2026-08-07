import { FFT_SIZE } from './fft'

/** Límites del espectro audible que dibujamos y sobre los que se selecciona. */
export const FREQ_MIN = 20
export const FREQ_MAX = 20000

/**
 * Motor de audio (Web Audio API).
 *
 * Carga un MP3, lo reproduce/pausa y expone en tiempo real tanto el volumen
 * global como el análisis por bandas de frecuencia (graves/medios/agudos),
 * normalizado 0..1, para que el motor visual lo lea cada fotograma.
 *
 * Estas bandas son la base del futuro ecualizador de modulación.
 */
/** Región de reproducción en bucle (segundos). */
export interface LoopRange {
  start: number
  end: number
}

class AudioEngine {
  private ctx: AudioContext
  private analyser: AnalyserNode
  private el: HTMLAudioElement
  private freq: Uint8Array<ArrayBuffer>
  private source: MediaElementAudioSourceNode | null = null
  private endedCb: (() => void) | null = null
  private loop: LoopRange | null = null
  private loopRaf = 0
  private recDest: MediaStreamAudioDestinationNode | null = null
  // Espectro impuesto desde fuera (render offline): mientras esté puesto, la
  // energía sale de aquí y no de lo que suene por los altavoces.
  private frozenSpectrum: Uint8Array | null = null
  private decoded: AudioBuffer | null = null
  private decodedFor: string | null = null
  // ¿El espectro de `this.freq` es ya el de ESTE fotograma? Ver `beginFrame`.
  private freqFresh = false
  // Url `blob:` de la pista cargada, para poder soltarla al cambiar de audio.
  private currentUrl: string | null = null

  constructor() {
    this.ctx = new AudioContext()
    this.analyser = this.ctx.createAnalyser()
    // El MISMO tamaño que la FFT offline (`fft.ts`), y por eso se importa de
    // allí en vez de escribir el número dos veces: si los dos caminos se
    // separan, la preview y el vídeo exportado reaccionan distinto sin que
    // salte ningún error.
    this.analyser.fftSize = FFT_SIZE
    this.analyser.smoothingTimeConstant = 0.8
    this.freq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    this.el = new Audio()
    this.el.crossOrigin = 'anonymous'
  }

  /**
   * Muestras decodificadas del audio cargado, para analizarlo sin reproducirlo.
   * Se cachea por fuente: decodificar un MP3 largo cuesta segundos.
   */
  async decode(): Promise<AudioBuffer> {
    const src = this.el.src
    if (!src) throw new Error('No hay audio cargado')
    if (this.decoded && this.decodedFor === src) return this.decoded
    const bytes = await (await fetch(src)).arrayBuffer()
    this.decoded = await this.ctx.decodeAudioData(bytes)
    this.decodedFor = src
    return this.decoded
  }

  /** Fija (o quita) el espectro que devolverá `getEnergy`. */
  setFrozenSpectrum(spectrum: Uint8Array | null) {
    this.frozenSpectrum = spectrum
  }

  /**
   * Abre un fotograma nuevo: invalida el espectro cacheado.
   *
   * El analizador devuelve UN espectro por instante, así que pedírselo una vez
   * por mando era pedir N veces lo mismo. Con 20 efectos de dos mandos eran 40
   * llamadas a `getByteFrequencyData` por fotograma, y cada una copia los bins
   * enteros: el coste crecía justo con lo que se quiere escalar.
   *
   * Lo llama `VisualEngine.step`, que es por donde pasan TANTO la vista previa
   * como el render offline. Si algún día se llamara a `getEnergy` fuera de un
   * fotograma, devolvería el espectro del último — que es lo correcto: fuera de
   * un fotograma no hay ningún instante nuevo que medir.
   */
  beginFrame() {
    this.freqFresh = false
  }

  /** Carga un audio (MP3, etc.): el File del usuario o el Blob restaurado. */
  loadFile(file: File | Blob) {
    // La url anterior se suelta SIEMPRE: mientras exista, el navegador retiene
    // el MP3 entero aunque ya no suene. Cambiar de pista diez veces sin esto
    // deja diez ficheros vivos en memoria hasta recargar la página.
    this.releaseUrl()
    const url = URL.createObjectURL(file)
    this.currentUrl = url
    this.el.src = url
    this.el.onended = () => this.endedCb?.()
    // El grafo de audio se cablea una sola vez.
    if (!this.source) {
      this.source = this.ctx.createMediaElementSource(this.el)
      this.source.connect(this.analyser)
      this.analyser.connect(this.ctx.destination)
    }
  }

  /** Quita el audio cargado (al abrir un proyecto sin pista). */
  clear() {
    this.el.pause()
    this.el.removeAttribute('src')
    this.el.load()
    this.releaseUrl()
    this.decoded = null
    this.decodedFor = null
    this.setLoop(null)
  }

  /** Suelta la url `blob:` de la pista cargada, si la hay. */
  private releaseUrl() {
    if (!this.currentUrl) return
    URL.revokeObjectURL(this.currentUrl)
    this.currentUrl = null
  }

  /** Mover la reproducción a un instante (segundos). */
  seek(time: number) {
    this.el.currentTime = time
  }

  /**
   * Fija (o quita, con `null`) la región que se reproduce en bucle.
   *
   * El salto se vigila con rAF y no con el evento `timeupdate`, que solo dispara
   * ~4 veces por segundo: con él el bucle se pasaría de largo hasta 250 ms, que
   * se oyen. Fuera del bucle NO forzamos la posición, para poder arrastrar la
   * cabeza libremente; el confinamiento se aplica al pulsar play.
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

  /** Región de bucle vigente (la lee el exportador para restaurarla). */
  get loopRange(): LoopRange | null {
    return this.loop
  }

  /**
   * Pista de audio para grabar el export. Se cablea a la salida del analizador
   * la primera vez que se pide y se queda: el nodo es permanente, así que sus
   * pistas NO deben detenerse al acabar una grabación.
   */
  recordingStream(): MediaStream {
    if (!this.recDest) {
      this.recDest = this.ctx.createMediaStreamDestination()
      this.analyser.connect(this.recDest)
    }
    return this.recDest.stream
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

  /** Registrar un callback para cuando el audio termina. */
  onEnded(cb: () => void) {
    this.endedCb = cb
  }

  async play() {
    await this.ctx.resume()
    // Con bucle activo, arrancar siempre DENTRO de la región seleccionada.
    const loop = this.loop
    if (loop && (this.el.currentTime < loop.start || this.el.currentTime >= loop.end - 0.01)) {
      this.el.currentTime = loop.start
    }
    await this.el.play()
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

  /** Número de bins del espectro (mitad de fftSize). */
  get binCount(): number {
    return this.analyser.frequencyBinCount
  }

  get sampleRate(): number {
    return this.ctx.sampleRate
  }

  /**
   * Identidad de la pista cargada (su url `blob:`), o `null` sin audio.
   *
   * Sirve como clave de caché: dos análisis del mismo blob son el mismo
   * análisis, y cambiar de pista tiene que invalidar todo lo derivado de ella.
   */
  get sourceUrl(): string | null {
    return this.currentUrl
  }

  /** Copia el espectro actual (magnitudes 0..255 por bin) en `out`, para dibujarlo. */
  readSpectrum(out: Uint8Array<ArrayBuffer>) {
    this.analyser.getByteFrequencyData(out)
  }

  /**
   * Energía media (0..1) de un rango de frecuencias arbitrario [loHz, hiHz].
   * Es la señal de modulación: el usuario elige el rango arrastrando el espectro.
   *
   * El espectro se lee del analizador UNA vez por fotograma (ver `beginFrame`)
   * y se reparte entre todos los mandos.
   *
   * Los dos caminos —el vivo y el espectro impuesto del render offline— pasan
   * por `energyOf`, la misma función. Tenerla duplicada aquí era la forma de que
   * la preview y el vídeo exportado se separasen el día que alguien tocara una
   * de las dos cuentas y no la otra.
   */
  getEnergy(loHz: number, hiHz: number): number {
    const frozen = this.frozenSpectrum
    if (frozen) return energyOf(frozen, this.ctx.sampleRate, loHz, hiHz)
    if (!this.freqFresh) {
      this.analyser.getByteFrequencyData(this.freq)
      this.freqFresh = true
    }
    return energyOf(this.freq, this.ctx.sampleRate, loHz, hiHz)
  }
}

/**
 * Energía media (0..1) de un rango dentro de un espectro ya calculado.
 *
 * Se exporta para el mapa de tiempo del motor, que recorre un espectrograma
 * offline con la MISMA cuenta que hace el analizador en vivo: si las dos
 * difirieran, la velocidad del vídeo en la preview y en el export tampoco
 * coincidirían.
 */
export function energyOf(freq: Uint8Array, sampleRate: number, loHz: number, hiHz: number): number {
  const hzPerBin = sampleRate / 2 / freq.length
  const lo = Math.max(0, Math.floor(loHz / hzPerBin))
  const hi = Math.min(freq.length - 1, Math.ceil(hiHz / hzPerBin))
  let sum = 0
  let n = 0
  for (let i = lo; i <= hi; i++) {
    sum += freq[i]
    n++
  }
  return n ? sum / n / 255 : 0
}

/** Instancia única compartida por toda la app. */
export const audioEngine = new AudioEngine()
