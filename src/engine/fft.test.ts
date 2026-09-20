import { describe, expect, it } from 'vitest'
import { buildSpectrogram, BINS } from './fft'

/**
 * Our own FFT is what makes the exported video react THE SAME as the preview:
 * the `AnalyserNode` only measures what is sounding right now, so in the offline
 * render the spectrum is computed here, by hand.
 *
 * If this drifts, no error is raised: the video simply reacts differently from
 * what you saw, and you only find out when you open it.
 */

const RATE = 44100
// Derived from the module on purpose: hardcoding the bin count here turned any
// resolution change into a batch of red tests that point at no defect, and that
// get "fixed" by flailing until one of them covers up a real one.
const HZ_PER_BIN = RATE / 2 / BINS

/** A fake AudioBuffer: `buildSpectrogram` only uses these four members. */
function fakeBuffer(samples: Float32Array, sampleRate = RATE): AudioBuffer {
  return {
    length: samples.length,
    numberOfChannels: 1,
    sampleRate,
    getChannelData: () => samples,
  } as unknown as AudioBuffer
}

/** A sine wave of `freq` Hz lasting `seconds` seconds. */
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
    // The last frame, with the temporal smoothing already settled.
    const pico = argmax(out[out.length - 1])
    const esperado = Math.round(freq / HZ_PER_BIN)
    // ±1 bin: the Hann window spreads energy across neighbouring bins.
    expect(Math.abs(pico - esperado)).toBeLessThanOrEqual(1)
  })

  it('distingue graves de agudos', () => {
    // In HERTZ, not in bin indices: that way the check keeps saying the same
    // thing if the window's resolution changes tomorrow.
    const picoHz = (s: Uint8Array[]) => argmax(s[s.length - 1]) * HZ_PER_BIN
    expect(picoHz(buildSpectrogram(fakeBuffer(sine(120, 2)), 1, 1.2, 30))).toBeLessThan(300)
    expect(picoHz(buildSpectrogram(fakeBuffer(sine(8000, 2)), 1, 1.2, 30))).toBeGreaterThan(7000)
  })

  it('separa un bombo de un bajo sonando a la vez', () => {
    // THIS is the reason for raising the window to 4096, and why the test goes
    // in hertz and not in bins: with the old 1024 each bin covered ~43 Hz and
    // the Hann window spreads energy four bins around, so two low tones 40 Hz
    // apart came out as ONE single mound. No band setting could touch one
    // without touching the other — the limit was the window's physics, not the
    // interface.
    const rate = RATE
    const dos = new Float32Array(Math.round(2 * rate))
    for (let i = 0; i < dos.length; i++) {
      dos[i] = 0.5 * Math.sin((2 * Math.PI * 60 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 100 * i) / rate)
    }
    const fila = buildSpectrogram(fakeBuffer(dos), 1, 1.2, 30).at(-1)!

    const bin = (hz: number) => Math.round(hz / HZ_PER_BIN)
    const valle = fila.slice(bin(60) + 1, bin(100)).reduce((m, v) => Math.min(m, v), 255)

    // Two peaks with a valley between: had the two tones merged, the "valley"
    // would be worth as much as the peaks and this would fail.
    expect(fila[bin(60)]).toBeGreaterThan(valle)
    expect(fila[bin(100)]).toBeGreaterThan(valle)
  })

  it('la ventana va centrada en el instante del fotograma', () => {
    // The live analyser looks at the last FFT_SIZE samples, so its window ENDS
    // at the current instant and its centre falls half a window earlier — 46 ms
    // at 44.1 kHz. Copying that as it is, the visual reacted 46 ms late: a hit
    // arriving a touch after the kick, in the preview and in the exported video
    // alike.
    //
    // It is checked with a tone that STARTS at second 1 exactly. With the window
    // centred, second 1's frame already has half a tone inside and shows energy;
    // with the window ending there, that frame would see only the preceding
    // silence and would come out at zero.
    //
    // At 10 frames per second the temporal smoothing comes to 0.8^6, weak enough
    // for the rise to show on the frame where it happens and not spread across
    // the following ones.
    const rate = RATE
    const muestras = new Float32Array(rate * 2)
    const arranque = rate // second 1
    for (let i = arranque; i < muestras.length; i++) {
      muestras[i] = Math.sin((2 * Math.PI * 1000 * (i - arranque)) / rate)
    }

    const filas = buildSpectrogram(fakeBuffer(muestras), 0.5, 1.5, 10)
    const energia = (t: number) => {
      const fila = filas[Math.round((t - 0.5) * 10)]
      return fila.reduce((m, v) => Math.max(m, v), 0)
    }

    // Before the tone, silence; well into the tone, at full.
    expect(energia(0.8)).toBe(0)
    expect(energia(1.3)).toBeGreaterThan(200)

    // And RIGHT at the start it already shows: that is what tells a centred
    // window from one ending there.
    expect(energia(1.0)).toBeGreaterThan(100)
  })

  it('el silencio sale plano a cero', () => {
    const mudo = new Float32Array(RATE * 2)
    const out = buildSpectrogram(fakeBuffer(mudo), 1, 1.2, 30)
    expect(Math.max(...out[out.length - 1])).toBe(0)
  })

  it('no se sale del buffer al pedir un rango que lo desborda', () => {
    // The first frame looks at the FFT_SIZE samples BEFORE instant 0: they fall
    // outside the buffer and have to read as silence, not as NaN.
    const out = buildSpectrogram(fakeBuffer(sine(440, 0.5)), 0, 1, 30)
    for (const row of out) {
      for (const v of row) expect(Number.isFinite(v)).toBe(true)
    }
  })

  it('mantiene los valores en el rango 0..255 de getByteFrequencyData', () => {
    // A full-scale sine saturates: it has to clip, not return 300.
    const out = buildSpectrogram(fakeBuffer(sine(1000, 2)), 1, 1.2, 30)
    for (const row of out) {
      for (const v of row) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(255)
      }
    }
  })

  it('da el MISMO resultado en dos llamadas iguales', () => {
    // Determinism: without this, two exports of the same project do not match.
    const buffer = fakeBuffer(sine(440, 2))
    const a = buildSpectrogram(buffer, 1, 1.2, 30)
    const b = buildSpectrogram(buffer, 1, 1.2, 30)
    expect(a).toEqual(b)
  })
})
