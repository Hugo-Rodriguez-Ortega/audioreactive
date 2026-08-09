import { FFT_SIZE, MIN_DB, MAX_DB } from './fft'
import { energyOf, fluxOf } from './bands'
import { detectarFormato, rescatarComoWav, type Formato } from './rescateAudio'

/**
 * El navegador no sabe leer el audio que se ha cargado.
 *
 * Existe porque el silencio era el peor de los avisos posibles: un AIFF (lo que
 * exporta rekordbox y Logic) hacía que la duración se quedara en cero, y con
 * ella el botón de reproducir deshabilitado PARA SIEMPRE, sin un solo mensaje.
 * Desde fuera es indistinguible de una aplicación rota — y así se le quedó a la
 * primera persona ajena que la usó.
 *
 * El mensaje se guarda ya redactado para quien lo va a leer: qué formato es y
 * qué hacer con él. Quien lo muestra sólo tiene que pintar `message`.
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
    'Conviértelo a MP3 o WAV y vuelve a cargarlo (en Música: Archivo → Convertir; ' +
    'en rekordbox, exporta como WAV).'
  switch (formato) {
    case 'ALAC':
      return `Este archivo es un M4A con Apple Lossless (ALAC) y Chrome no sabe reproducirlo. ${convertir}`
    case 'WMA':
      return `Este archivo es un WMA de Windows Media y Chrome no sabe reproducirlo. ${convertir}`
    case 'AIFF':
    case 'CAF':
      return `Este ${formato} viene comprimido con un códec que Chrome no trae. ${convertir}`
    case 'desconocido':
      return `No he podido leer este archivo: puede que no sea audio o que esté dañado. ${convertir}`
    default:
      return `Chrome no ha podido decodificar este ${formato}. ${convertir}`
  }
}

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
  /**
   * Retardo de SALIDA que iguala lo que se oye con lo que se ve.
   *
   * Va entre el analizador y los altavoces, no antes: el analizador tiene que
   * seguir midiendo el audio sin retrasar, o se estaría compensando dos veces.
   * La pista de grabación del export tampoco pasa por aquí — allí el sonido lo
   * pone el fichero y tiene que quedar pegado a la línea de tiempo.
   */
  private outputDelay: DelayNode | null = null
  /**
   * Corrección de sonoridad de la pista, en dB (ver `loudness.ts`).
   *
   * Se aplica a la SEÑAL DE MODULACIÓN, nunca a lo que se oye: corregir el
   * volumen de reproducción sería decidir por el usuario cómo escucha su música.
   * Lo que se iguala es cuánto reaccionan los efectos, para que un preset
   * ajustado con un tema funcione con el siguiente.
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
  // Espectro impuesto desde fuera (render offline): mientras esté puesto, la
  // energía sale de aquí y no de lo que suene por los altavoces.
  private frozenSpectrum: Uint8Array | null = null
  /**
   * Frecuencia de muestreo CON LA QUE SE CALCULÓ el espectro impuesto.
   *
   * En la aplicación real siempre coincide con la del contexto, y no por
   * casualidad: `decodeAudioData` REMUESTREA lo que se le dé a la frecuencia del
   * `AudioContext`, así que un MP3 a 44,1 kHz vuelve como un buffer a 48 kHz si
   * ahí es donde corre la salida. El worker calcula el espectrograma sobre ese
   * buffer ya remuestreado.
   *
   * Existe por los espectros SINTÉTICOS: los tests visuales fabrican una rampa
   * de bins a mano, y sin poder fijar la frecuencia, el mapeo de bins a hercios
   * lo decidía el dispositivo de sonido de la máquina. Cambiar de auriculares
   * movía el contexto de 44.100 a 48.000 y el fotograma de referencia salía
   * distinto sin que cambiara una línea de código — pasó de verdad, y costó una
   * bisección entera descubrir que el culpable no estaba en el repositorio.
   */
  private frozenRate = 0
  private decoded: AudioBuffer | null = null
  private decodedFor: string | null = null
  // ¿El espectro de `this.freq` es ya el de ESTE fotograma? Ver `beginFrame`.
  private freqFresh = false
  /**
   * El espectro del fotograma ANTERIOR, para el flujo espectral.
   *
   * Un golpe no es "mucha energía", es energía que APARECE: hace falta el
   * instante anterior para verlo. Se guarda aquí y no en el motor visual porque
   * es una propiedad del análisis, no de ningún efecto — y así los dos caminos,
   * el vivo y el espectro impuesto del render offline, comparten la misma
   * historia y disparan en los mismos sitios.
   */
  private prevFreq: Uint8Array<ArrayBuffer>
  private prevFrozen: Uint8Array | null = null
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
    this.analyser.minDecibels = MIN_DB
    this.analyser.maxDecibels = MAX_DB
    this.freq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    this.prevFreq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    this.el = new Audio()
    // Sin `crossOrigin`: todo lo que suena aquí sale de un `blob:` creado en
    // esta misma página, así que no hay ningún origen que negociar. Pedirlo
    // igualmente no aporta nada y en algunos navegadores marca el elemento como
    // de otro origen, que es una forma muy silenciosa de quedarse sin sonido.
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

  /**
   * Fija (o quita, con `null`) el espectro que devolverá `getEnergy`.
   *
   * `sampleRate` es la frecuencia con la que se calculó ese espectro. Sin ella
   * se usa la del contexto, que solo es correcta si el espectro salió del
   * analizador en vivo.
   */
  setFrozenSpectrum(spectrum: Uint8Array | null, sampleRate?: number) {
    // El impuesto que había pasa a ser el anterior: en el render offline los
    // fotogramas se imponen en orden, así que esto reconstruye la misma historia
    // que el analizador tiene en vivo.
    this.prevFrozen = this.frozenSpectrum
    this.frozenSpectrum = spectrum
    this.frozenRate = sampleRate && sampleRate > 0 ? sampleRate : this.ctx.sampleRate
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
    // El espectro que se leyó en el fotograma que acaba pasa a ser el anterior.
    // Solo si LLEGÓ a leerse: en un fotograma sin ningún mando enganchado al
    // sonido, `this.freq` sigue teniendo el de hace dos y copiarlo daría un
    // flujo inventado.
    if (this.freqFresh) this.prevFreq.set(this.freq)
    this.freqFresh = false
  }

  /**
   * Carga un audio (MP3, WAV, M4A…): el File del usuario o el Blob restaurado.
   *
   * ESPERA a que el navegador confirme que sabe leerlo, y sólo entonces da la
   * pista por cargada. Antes se daba por buena en cuanto se asignaba el `src`,
   * y un formato que Chrome no decodifica —AIFF, CAF, ALAC: lo que sale de
   * rekordbox, de Logic y de Apple Music— dejaba la aplicación con el nombre
   * del archivo puesto, la duración a cero y el botón de reproducir apagado sin
   * decir una palabra.
   *
   * Si el navegador lo rechaza, se intenta rehacerlo como WAV (ver
   * `rescateAudio.ts`): AIFF y CAF suelen ser PCM sin comprimir, o sea el mismo
   * sonido con otra cabecera. Si tampoco así, lanza `AudioIlegible` con un
   * mensaje ya redactado para enseñar en pantalla.
   */
  async loadFile(file: File | Blob): Promise<void> {
    // La url anterior se suelta SIEMPRE: mientras exista, el navegador retiene
    // el MP3 entero aunque ya no suene. Cambiar de pista diez veces sin esto
    // deja diez ficheros vivos en memoria hasta recargar la página.
    this.releaseUrl()
    // La corrección de la pista ANTERIOR deja de valer aquí mismo, no cuando la
    // nueva acabe de cargar: entre las dos cosas hay ahora una espera de verdad
    // (el navegador tiene que confirmar que sabe leer el archivo), y durante ese
    // rato los efectos estarían reaccionando con el ajuste de la canción de
    // antes. Medir la nueva es lo que toca esperar; desajustarla, no.
    this.setAutoGainDb(0)
    this.el.onended = () => this.endedCb?.()
    // El grafo de audio se cablea una sola vez.
    if (!this.source) {
      this.source = this.ctx.createMediaElementSource(this.el)
      this.source.connect(this.analyser)
      // El retardo se calcula con la frecuencia REAL del contexto, que no tiene
      // por qué ser 44,1 kHz: a 48 kHz media ventana son 42,7 ms, no 46.
      this.outputDelay = this.ctx.createDelay(1)
      this.outputDelay.delayTime.value = FFT_SIZE / 2 / this.ctx.sampleRate
      this.analyser.connect(this.outputDelay)
      this.outputDelay.connect(this.ctx.destination)
    }

    if (await this.intentarFuente(file)) {
      this.avisarCambioDePista()
      return
    }

    const wav = await rescatarComoWav(file)
    if (wav && (await this.intentarFuente(wav))) {
      this.avisarCambioDePista()
      return
    }

    // No hay forma: se deja la aplicación SIN pista (mejor eso que con una que
    // no suena) y se cuenta por qué.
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
   * Apunta el elemento a un blob y espera el veredicto del navegador:
   * `true` si ha leído los metadatos, `false` si lo ha rechazado.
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
      // Un archivo local no tarda en dar sus metadatos ni siendo largo: si a los
      // veinte segundos no ha dicho nada, es que no va a decir nada. Sin este
      // tope, un fichero que el navegador no rechaza pero tampoco abre dejaría
      // la carga colgada para siempre y volveríamos al silencio de antes.
      const temporizador = setTimeout(mal, 20000)
      el.addEventListener('loadedmetadata', ok)
      el.addEventListener('error', mal)
    })
  }

  /**
   * Avisa de que la pista ha cambiado (o se ha quitado).
   *
   * Existe para que `spectrogramClient` pueda medir la sonoridad sin que
   * `audio.ts` tenga que conocerlo: el cliente ya importa de aquí, y al revés
   * sería una dependencia circular.
   */
  onTrackChanged(cb: () => void) {
    this.trackCbs.push(cb)
  }

  private avisarCambioDePista() {
    // La corrección vieja no vale para la pista nueva, y hasta que se mida la
    // nueva es preferible no corregir a corregir con el número de otra canción.
    // Por el setter, para que la ventana del analizador vuelva también a su
    // sitio: dejarla desplazada mediría la pista nueva con la escala de la
    // anterior.
    this.setAutoGainDb(0)
    for (const cb of this.trackCbs) cb()
  }

  /** Corrección de sonoridad a aplicar a la señal, en dB. */
  get autoGainDb(): number {
    return this.autoGain
  }

  setAutoGainDb(db: number) {
    this.autoGain = Number.isFinite(db) ? db : 0
    // La corrección se aplica MOVIENDO la ventana de decibelios del analizador,
    // no retocando lo que devuelve. Los valores 0..255 están recortados por los
    // dos extremos: en un tema fuerte los graves ya saturan, así que sumarles la
    // corrección después no sube nada mientras que en el tema flojo sí — y las
    // dos pistas acababan MÁS separadas que sin corregir. Bajando la ventana,
    // una pista floja se mide en el tramo donde de verdad vive.
    this.analyser.minDecibels = MIN_DB - this.autoGain
    this.analyser.maxDecibels = MAX_DB - this.autoGain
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
    this.avisarCambioDePista()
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

  /**
   * Arranca la reproducción.
   *
   * Lanza un error con un mensaje presentable si no se puede: el navegador
   * rechaza `play()` en unos cuantos casos (la política de reproducción
   * automática, un formato que no lee, el contexto de audio que no despierta) y
   * la promesa rechazada se perdía sin que nadie la recogiera — el botón se
   * quedaba en ▶ y no pasaba absolutamente nada.
   */
  async play() {
    try {
      await this.ctx.resume()
    } catch {
      // Un `resume` que falla no siempre impide reproducir; lo que decide es el
      // estado en el que se queda el contexto, que se mira justo debajo.
    }
    if (this.ctx.state !== 'running') {
      throw new Error(
        'El navegador no ha dejado abrir la salida de sonido. Haz clic en la ' +
          'página y vuelve a darle a reproducir; si sigue igual, comprueba que ' +
          'esta pestaña no esté silenciada (clic derecho en la pestaña → Activar sonido).',
      )
    }
    // Con bucle activo, arrancar siempre DENTRO de la región seleccionada.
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
          'El navegador ha bloqueado la reproducción. Haz clic en cualquier ' +
            'parte de la página y vuelve a pulsar reproducir.',
        )
      }
      throw new Error(
        'No se ha podido reproducir el audio cargado. Prueba a cargarlo de ' +
          'nuevo, o conviértelo a MP3 o WAV.',
      )
    }
  }

  /**
   * Estado de la salida de sonido, para el aviso y para la página de
   * diagnóstico: lo que hay que mirar cuando alguien dice "no se oye nada".
   */
  get estadoSalida(): { contexto: AudioContextState; frecuencia: number; cableado: boolean } {
    return {
      contexto: this.ctx.state,
      frecuencia: this.ctx.sampleRate,
      cableado: this.source !== null,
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

  /** Número de bins del espectro (mitad de fftSize). */
  get binCount(): number {
    return this.analyser.frequencyBinCount
  }

  get sampleRate(): number {
    return this.ctx.sampleRate
  }

  /**
   * Cuánto va por detrás el análisis en vivo, en segundos.
   *
   * El `AnalyserNode` mide las últimas `FFT_SIZE` muestras: su ventana termina
   * AHORA, así que su centro de masa cae media ventana antes. Son 46 ms a
   * 44,1 kHz — cuatro veces más que con la ventana de 1024 de antes, y ya
   * audibles como un desfase entre el bombo y el golpe visual.
   *
   * No se arregla mirando hacia delante: las muestras que faltan todavía no han
   * sonado. Lo que sí se puede es RETRASAR el sonido otro tanto, que es lo que
   * hace `outputDelay`. El render offline hace la otra mitad centrando su
   * ventana (ver `fft.ts`); las dos tienen que moverse juntas o la preview y el
   * export dejan de coincidir.
   *
   * Sale de la frecuencia REAL del contexto y no de un 44100 escrito a mano: a
   * 48 kHz media ventana son 42,7 ms, no 46.
   */
  get visualLatency(): number {
    return FFT_SIZE / 2 / this.ctx.sampleRate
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
    if (frozen) return energyOf(frozen, this.frozenRate, loHz, hiHz)
    if (!this.freqFresh) {
      this.analyser.getByteFrequencyData(this.freq)
      this.freqFresh = true
    }
    return energyOf(this.freq, this.ctx.sampleRate, loHz, hiHz)
  }

  /**
   * Flujo espectral de una banda: cuánta energía SUBE respecto al fotograma
   * anterior. Es la señal con la que se detectan los golpes.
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
 * La cuenta vive en `bands.ts`, que no depende de Web Audio y por eso se puede
 * comprobar sin navegador. Se reexporta desde aquí porque el mapa de tiempo del
 * motor la usa sobre el espectrograma offline: es la MISMA cuenta que hace el
 * analizador en vivo, y si las dos difirieran la velocidad del vídeo en la
 * preview y en el export tampoco coincidirían.
 */
export { energyOf }

/** Instancia única compartida por toda la app. */
export const audioEngine = new AudioEngine()
