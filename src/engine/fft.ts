/**
 * Análisis de audio SIN reproducirlo.
 *
 * El `AnalyserNode` solo sabe medir lo que está sonando ahora mismo, así que
 * no sirve para renderizar más rápido (o más lento) que el reloj. Aquí se
 * calcula el espectro de cada fotograma directamente de las muestras, imitando
 * lo que haría el analizador para que el vídeo exportado se vea igual que la
 * vista previa.
 */

/**
 * Tamaño de la ventana. **Tiene que ser el mismo que `analyser.fftSize`** en
 * `audio.ts`: si los dos se separan, la vista previa y el vídeo exportado
 * reaccionan distinto y nada avisa. Lo vigila `binCount === BINS` en
 * `tests/e2e/fft-lockstep.mjs`.
 *
 * A 4096 cada bin cubre ~10,8 Hz a 44,1 kHz. Con los 1024 de antes eran ~43 Hz
 * por bin y un bombo (60 Hz) caía en el mismo bin que un bajo (80 Hz): eran
 * inseparables por construcción, moviera el usuario la banda como la moviera.
 *
 * Ojo: el detector de tempo (`tempo.ts`) mantiene A PROPÓSITO su propia ventana
 * de 1024. Comparte la `fft()` de aquí, no el tamaño — un onset se localiza en
 * el TIEMPO, y alargar la ventana emborrona justo eso. Son dos análisis con
 * objetivos opuestos: aquí se quiere resolución en frecuencia, allí en tiempo.
 */
export const FFT_SIZE = 4096
/** Bins útiles del espectro: la mitad de la ventana. */
export const BINS = FFT_SIZE / 2
/**
 * Ventana de decibelios que los valores 0..255 reparten linealmente.
 *
 * Son los `minDecibels`/`maxDecibels` por defecto del `AnalyserNode`, copiados
 * aquí para que el análisis offline dé lo mismo que el vivo.
 *
 * La corrección de sonoridad DESPLAZA esta ventana en vez de retocar el
 * resultado, y ahí está la diferencia entre que funcione y que no: los valores
 * están recortados por los dos extremos, así que en un tema fuerte los bins
 * graves ya saturan en 255. Sumarle la corrección a un número que ya topó no
 * sube nada, y en cambio sí sube los del tema flojo — que era el resultado al
 * revés del que se busca. Moviendo la ventana, cada pista se mide en el tramo de
 * decibelios donde de verdad vive, y el recorte cae donde tiene que caer.
 */
export const MIN_DB = -100
export const MAX_DB = -30
const SMOOTHING = 0.8 // analyser.smoothingTimeConstant

/**
 * FFT iterativa radix-2 in-place (Cooley-Tukey) sobre partes real/imaginaria.
 *
 * Se exporta para el detector de tempo (`tempo.ts`), que necesita el mismo
 * espectro pero con otro salto entre ventanas: escribir una segunda FFT sería
 * tener dos veces el mismo bucle delicado y arreglar los fallos en uno solo.
 */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length

  // Reordenado por inversión de bits.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wRe = Math.cos(ang)
    const wIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < len / 2; k++) {
        const aRe = re[i + k]
        const aIm = im[i + k]
        const bRe = re[i + k + len / 2] * curRe - im[i + k + len / 2] * curIm
        const bIm = re[i + k + len / 2] * curIm + im[i + k + len / 2] * curRe
        re[i + k] = aRe + bRe
        im[i + k] = aIm + bIm
        re[i + k + len / 2] = aRe - bRe
        im[i + k + len / 2] = aIm - bIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
}

/** Mezcla todos los canales a mono una sola vez. */
export function toMono(buffer: AudioBuffer): Float32Array {
  const mono = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += data[i]
  }
  if (buffer.numberOfChannels > 1) {
    for (let i = 0; i < mono.length; i++) mono[i] /= buffer.numberOfChannels
  }
  return mono
}

/**
 * Espectro (0..255 por bin, como `getByteFrequencyData`) de cada fotograma del
 * rango pedido.
 *
 * El suavizado temporal del analizador se aplica ~60 veces por segundo; aquí
 * solo hay `fps` fotogramas, así que se ajusta la constante al intervalo real
 * para que el resultado tenga la misma inercia que en pantalla.
 */
export function buildSpectrogram(
  buffer: AudioBuffer,
  start: number,
  end: number,
  fps: number,
  offsetDb = 0,
): Uint8Array[] {
  return spectrogramOfMono(toMono(buffer), buffer.sampleRate, start, end, fps, offsetDb)
}

/**
 * El mismo espectrograma, sobre las muestras mono YA mezcladas.
 *
 * Existe para poder trocear un análisis largo sin pagar `toMono` de la canción
 * entera en cada trozo — que es O(n²) y congela la pestaña, justo lo que el
 * troceo intenta evitar. Los índices son absolutos sobre `mono`, así que dos
 * llamadas con rangos contiguos leen exactamente las mismas muestras que una
 * sola llamada con el rango completo; lo único que NO viaja entre llamadas es
 * el estado del suavizado, y por eso quien trocea descarta un pre-roll.
 */
export function spectrogramOfMono(
  mono: Float32Array,
  rate: number,
  start: number,
  end: number,
  fps: number,
  offsetDb = 0,
): Uint8Array[] {
  // La corrección de sonoridad mueve la ventana, no el resultado (ver MIN_DB).
  const minDb = MIN_DB - offsetDb
  const maxDb = MAX_DB - offsetDb
  const frames = Math.max(1, Math.round((end - start) * fps))

  // Ventana de Hann, para que el espectro no se ensucie con los bordes.
  const window = new Float32Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)))
  }

  const smoothing = Math.pow(SMOOTHING, 60 / fps)
  const smoothed = new Float32Array(BINS)
  const re = new Float32Array(FFT_SIZE)
  const im = new Float32Array(FFT_SIZE)
  const out: Uint8Array[] = []

  for (let f = 0; f < frames; f++) {
    // La ventana va CENTRADA en el instante del fotograma.
    //
    // El `AnalyserNode` mira las últimas FFT_SIZE muestras, así que su ventana
    // termina en el instante actual y su centro de masa cae media ventana antes
    // — 46 ms con 4096 muestras a 44,1 kHz. Copiando eso tal cual, el visual
    // reaccionaba 46 ms TARDE respecto de la música, en la preview y en el vídeo
    // exportado por igual. Se veía como un golpe que llega un pelo después del
    // bombo, y no había forma de corregirlo desde la interfaz.
    //
    // Centrando la ventana, el fotograma del instante `t` mide el sonido de
    // `t`. En vivo no se puede hacer lo mismo —nadie puede analizar muestras que
    // aún no han sonado—, así que allí se compensa por el otro lado: retrasando
    // lo que sale por los altavoces (ver `visualLatency` en `audio.ts`). Las
    // dos mitades tienen que moverse juntas o la preview y el export dejan de
    // coincidir.
    const endSample = Math.round((start + f / fps) * rate) + FFT_SIZE / 2
    const from = endSample - FFT_SIZE

    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = from + i
      re[i] = (idx >= 0 && idx < mono.length ? mono[idx] : 0) * window[i]
      im[i] = 0
    }
    fft(re, im)

    const row = new Uint8Array(BINS)
    for (let k = 0; k < BINS; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / FFT_SIZE
      smoothed[k] = smoothing * smoothed[k] + (1 - smoothing) * mag
      const db = 20 * Math.log10(smoothed[k] || 1e-12)
      const norm = (db - minDb) / (maxDb - minDb)
      row[k] = Math.max(0, Math.min(255, Math.round(norm * 255)))
    }
    out.push(row)
  }

  return out
}
