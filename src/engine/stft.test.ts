import { describe, expect, it } from 'vitest'
import { hannPeriodic, istft, stft, tramasDe } from './stft'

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
