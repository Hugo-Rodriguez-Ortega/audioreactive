import { describe, expect, it } from 'vitest'
import { fftN, hannPeriodic, istft, stft, tramasDe } from './stft'

/**
 * What is watched here is the one property that matters: that taking the audio
 * apart and putting it back gives the SAME audio. Everything the separation
 * does hangs off that — if the round trip is not clean, what comes back from
 * the model is broken before it gets there.
 */

const seno = (largo: number, hz: number, rate = 44100) => {
  const x = new Float32Array(largo)
  for (let i = 0; i < largo; i++) x[i] = Math.sin((2 * Math.PI * hz * i) / rate)
  return x
}

describe('stft', () => {
  it('la ventana de Hann es la periódica, no la simétrica', () => {
    const w = hannPeriodic(8)
    expect(w[0]).toBeCloseTo(0, 9)
    // La periódica NO vuelve a 0 al final: ese es justo el detalle que la
    // distingue, y es la que usa PyTorch por defecto.
    expect(w[7]).toBeGreaterThan(0.1)
    expect(w[4]).toBeCloseTo(1, 9)
  })

  it('el número de tramas es el de una STFT centrada', () => {
    expect(tramasDe(1024 * 511, 1024)).toBe(512)
  })

  it('deshacer la transformada devuelve la señal', () => {
    const nFft = 1024
    const hop = 256
    const x = seno(4096, 440)
    const tramas = tramasDe(x.length, hop)
    const { re, im } = stft(x, nFft, hop, tramas)
    const y = istft(re, im, nFft, hop, tramas, x.length)
    // Los bordes se descartan: ahí falta ventana y la división no los recompone
    // del todo, que es también lo que el modelo tira de cada trozo.
    let peor = 0
    for (let i = nFft; i < x.length - nFft; i++) peor = Math.max(peor, Math.abs(y[i] - x[i]))
    expect(peor).toBeLessThan(1e-3)
  })

  it('también con una señal que no es un tono puro', () => {
    const nFft = 512
    const hop = 128
    const x = new Float32Array(4096)
    let semilla = 7
    for (let i = 0; i < x.length; i++) {
      semilla = (semilla * 1103515245 + 12345) & 0x7fffffff
      x[i] = (semilla / 0x7fffffff) * 2 - 1
    }
    const tramas = tramasDe(x.length, hop)
    const { re, im } = stft(x, nFft, hop, tramas)
    const y = istft(re, im, nFft, hop, tramas, x.length)
    let peor = 0
    for (let i = nFft; i < x.length - nFft; i++) peor = Math.max(peor, Math.abs(y[i] - x[i]))
    expect(peor).toBeLessThan(1e-3)
  })

  it('un tono cae en su bin y no en el de al lado', () => {
    const nFft = 1024
    const rate = 44100
    // Una frecuencia que cae justo en un bin: 10 * 44100 / 1024.
    const hz = (10 * rate) / nFft
    const x = seno(8192, hz, rate)
    const tramas = tramasDe(x.length, 256)
    const { re, im, bins } = stft(x, nFft, 256, tramas)
    const t = 8
    const magnitud = (f: number) => Math.hypot(re[f * tramas + t], im[f * tramas + t])
    let mejor = 0
    for (let f = 0; f < bins; f++) if (magnitud(f) > magnitud(mejor)) mejor = f
    expect(mejor).toBe(10)
  })
})

/**
 * The vocals model uses a 6144 window (3 × 2048). Until 2026-09-26 it went
 * through the radix-2 FFT, which silently gives garbage on any length that is
 * not a power of two, and the vocals came out full of NaN. These compare the
 * transform against the definition itself, so it cannot drift again.
 */
describe('fftN', () => {
  const dft = (x: Float32Array) => {
    const n = x.length
    const re = new Float64Array(n)
    const im = new Float64Array(n)
    for (let k = 0; k < n; k++) {
      for (let t = 0; t < n; t++) {
        const a = (-2 * Math.PI * k * t) / n
        re[k] += x[t] * Math.cos(a)
        im[k] += x[t] * Math.sin(a)
      }
    }
    return { re, im }
  }
  const ruido = (n: number) => {
    const x = new Float32Array(n)
    let s = 11
    for (let i = 0; i < n; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff
      x[i] = (s / 0x7fffffff) * 2 - 1
    }
    return x
  }

  for (const n of [12, 96, 768, 6144]) {
    it(`da lo mismo que la DFT con ${n} muestras (3·2ᵏ)`, () => {
      const x = ruido(n)
      const ref = dft(x)
      const re = Float32Array.from(x)
      const im = new Float32Array(n)
      fftN(re, im)
      let peor = 0
      let escala = 0
      for (let k = 0; k < n; k++) {
        peor = Math.max(peor, Math.abs(re[k] - ref.re[k]), Math.abs(im[k] - ref.im[k]))
        escala = Math.max(escala, Math.hypot(ref.re[k], ref.im[k]))
      }
      expect(peor / escala).toBeLessThan(1e-4)
    })
  }

  it('con potencias de dos sigue siendo la FFT de siempre', () => {
    const x = ruido(64)
    const ref = dft(x)
    const re = Float32Array.from(x)
    const im = new Float32Array(64)
    fftN(re, im)
    for (let k = 0; k < 64; k++) expect(re[k]).toBeCloseTo(ref.re[k], 3)
  })

  it('rechaza un tamaño que no sabe transformar en vez de devolver basura', () => {
    expect(() => fftN(new Float32Array(10), new Float32Array(10))).toThrow()
  })

  it('la ida y vuelta con la ventana de la voz (6144) devuelve la señal', () => {
    const nFft = 6144
    const hop = 1024
    const x = ruido(nFft * 6)
    const tramas = tramasDe(x.length, hop)
    const { re, im } = stft(x, nFft, hop, tramas)
    for (let i = 0; i < re.length; i++) expect(Number.isFinite(re[i]) && Number.isFinite(im[i])).toBe(true)
    const y = istft(re, im, nFft, hop, tramas, x.length)
    let peor = 0
    for (let i = nFft; i < x.length - nFft; i++) peor = Math.max(peor, Math.abs(y[i] - x[i]))
    expect(peor).toBeLessThan(1e-3)
  })
})
