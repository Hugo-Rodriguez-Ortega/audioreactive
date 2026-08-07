import { describe, expect, it } from 'vitest'
import { buildSpectrogram, BINS } from './fft'

/**
 * La FFT propia es la que hace que el vídeo exportado reaccione IGUAL que la
 * previsualización: el `AnalyserNode` solo mide lo que suena ahora mismo, así
 * que en el render offline el espectro se calcula aquí, a mano.
 *
 * Si esto se desvía, no salta ningún error: el vídeo simplemente reacciona
 * distinto a lo que viste, y solo te enteras al abrirlo.
 */

const RATE = 44100
// Derivados del módulo a propósito: cablear aquí el número de bins convertía
// cualquier cambio de resolución en una tanda de tests rojos que no señalan
// ningún defecto, y que se "arreglan" a manotazos hasta que uno tapa uno de
// verdad.
const HZ_PER_BIN = RATE / 2 / BINS

/** AudioBuffer de mentira: `buildSpectrogram` solo usa estos cuatro miembros. */
function fakeBuffer(samples: Float32Array, sampleRate = RATE): AudioBuffer {
  return {
    length: samples.length,
    numberOfChannels: 1,
    sampleRate,
    getChannelData: () => samples,
  } as unknown as AudioBuffer
}

/** Senoide de `freq` Hz y `seconds` segundos. */
function sine(freq: number, seconds: number, sampleRate = RATE): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate))
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate)
  }
  return out
}

const argmax = (row: Uint8Array) => {
  let best = 0
  for (let i = 1; i < row.length; i++) if (row[i] > row[best]) best = i
  return best
}

describe('buildSpectrogram', () => {
  it('produce un fotograma por cada 1/fps del rango', () => {
    const out = buildSpectrogram(fakeBuffer(sine(440, 2)), 0.5, 1.5, 30)
    expect(out).toHaveLength(30)
    expect(out[0]).toHaveLength(BINS)
  })

  it('encuentra la frecuencia de una senoide en el bin que le toca', () => {
    const freq = 1000
    const out = buildSpectrogram(fakeBuffer(sine(freq, 2)), 1, 1.2, 30)
    // El último fotograma, ya con el suavizado temporal asentado.
    const pico = argmax(out[out.length - 1])
    const esperado = Math.round(freq / HZ_PER_BIN)
    // ±1 bin: la ventana de Hann reparte energía entre bins vecinos.
    expect(Math.abs(pico - esperado)).toBeLessThanOrEqual(1)
  })

  it('distingue graves de agudos', () => {
    // En HERCIOS, no en índices de bin: así la comprobación sigue diciendo lo
    // mismo si mañana cambia la resolución de la ventana.
    const picoHz = (s: Uint8Array[]) => argmax(s[s.length - 1]) * HZ_PER_BIN
    expect(picoHz(buildSpectrogram(fakeBuffer(sine(120, 2)), 1, 1.2, 30))).toBeLessThan(300)
    expect(picoHz(buildSpectrogram(fakeBuffer(sine(8000, 2)), 1, 1.2, 30))).toBeGreaterThan(7000)
  })

  it('separa un bombo de un bajo sonando a la vez', () => {
    // ESTA es la razón de subir la ventana a 4096, y por eso el test va en
    // hercios y no en bins: con los 1024 de antes cada bin cubría ~43 Hz y la
    // ventana de Hann reparte energía cuatro bins alrededor, así que dos tonos
    // graves separados 40 Hz salían como UN solo montículo. No había ajuste de
    // banda capaz de tocar uno sin tocar el otro — el límite era la física de
    // la ventana, no la interfaz.
    const rate = RATE
    const dos = new Float32Array(Math.round(2 * rate))
    for (let i = 0; i < dos.length; i++) {
      dos[i] = 0.5 * Math.sin((2 * Math.PI * 60 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 100 * i) / rate)
    }
    const fila = buildSpectrogram(fakeBuffer(dos), 1, 1.2, 30).at(-1)!

    const bin = (hz: number) => Math.round(hz / HZ_PER_BIN)
    const valle = fila.slice(bin(60) + 1, bin(100)).reduce((m, v) => Math.min(m, v), 255)

    // Dos cumbres con un valle en medio: si los dos tonos se hubieran fundido,
    // el "valle" valdría tanto como las cumbres y esto fallaría.
    expect(fila[bin(60)]).toBeGreaterThan(valle)
    expect(fila[bin(100)]).toBeGreaterThan(valle)
  })

  it('el silencio sale plano a cero', () => {
    const mudo = new Float32Array(RATE * 2)
    const out = buildSpectrogram(fakeBuffer(mudo), 1, 1.2, 30)
    expect(Math.max(...out[out.length - 1])).toBe(0)
  })

  it('no se sale del buffer al pedir un rango que lo desborda', () => {
    // El primer fotograma mira las FFT_SIZE muestras ANTERIORES al instante 0:
    // caen fuera del buffer y tienen que leerse como silencio, no como NaN.
    const out = buildSpectrogram(fakeBuffer(sine(440, 0.5)), 0, 1, 30)
    for (const row of out) {
      for (const v of row) expect(Number.isFinite(v)).toBe(true)
    }
  })

  it('mantiene los valores en el rango 0..255 de getByteFrequencyData', () => {
    // Una senoide a tope satura: hay que recortar, no devolver 300.
    const out = buildSpectrogram(fakeBuffer(sine(1000, 2)), 1, 1.2, 30)
    for (const row of out) {
      for (const v of row) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(255)
      }
    }
  })

  it('da el MISMO resultado en dos llamadas iguales', () => {
    // Determinismo: sin esto, dos exports del mismo proyecto no coinciden.
    const buffer = fakeBuffer(sine(440, 2))
    const a = buildSpectrogram(buffer, 1, 1.2, 30)
    const b = buildSpectrogram(buffer, 1, 1.2, 30)
    expect(a).toEqual(b)
  })
})
