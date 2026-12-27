import { t } from '../i18n'
import { fft } from './fft'

/**
 * STFT and its inverse, for separating the track into stems (2026-09-20).
 *
 * The separation model does not take audio: it takes the SPECTROGRAM — the
 * complex one, real and imaginary — and gives back the spectrogram of the
 * instrument. So the audio has to be taken apart before and put back together
 * after, and this is where that happens.
 *
 * It is apart from `fft.ts` on purpose. That one answers «how loud is this band
 * right now» and throws the phase away as soon as it can; here the phase is the
 * whole point, because without it the audio cannot be rebuilt. They only share
 * the transform itself, which is imported and not copied.
 *
 * Everything is pure and lives in plain arrays: it is tested with no browser.
 */

const esPotenciaDe2 = (n: number) => n > 0 && (n & (n - 1)) === 0

/** Scratch space and twiddles for one radix-3 size, built once and reused. */
interface Radix3 {
  sub: Float32Array[]
  cos: Float64Array
  sin: Float64Array
}
const radix3Cache = new Map<number, Radix3>()

function radix3De(n: number): Radix3 {
  let r = radix3Cache.get(n)
  if (!r) {
    const m = n / 3
    const cos = new Float64Array(n)
    const sin = new Float64Array(n)
    for (let k = 0; k < n; k++) {
      cos[k] = Math.cos((-2 * Math.PI * k) / n)
      sin[k] = Math.sin((-2 * Math.PI * k) / n)
    }
    r = { sub: Array.from({ length: 6 }, () => new Float32Array(m)), cos, sin }
    radix3Cache.set(n, r)
  }
  return r
}

/**
 * An in-place FFT for the window sizes the separation models use.
 *
 * `fft()` from `fft.ts` is radix-2: it only works when the length is a power of
 * two, and on any other length it returns garbage without complaining. Three of
 * the four stems are fine (4096, 8192, 16384), but the vocals model was trained
 * with a 6144 window — 3 × 2048 — and until 2026-09-26 it went through that FFT
 * anyway: the vocals came out full of NaN and the other stems were never
 * affected, so nothing looked broken from outside.
 *
 * For 3·2ᵏ this does one radix-3 step by hand (three interleaved sub-FFTs of
 * 2ᵏ, each through the radix-2 one, recombined with their twiddles) and hands
 * everything else to `fft()`. Any other size throws instead of lying.
 */
export function fftN(re: Float32Array, im: Float32Array) {
  const n = re.length
  if (esPotenciaDe2(n)) {
    fft(re, im)
    return
  }
  const m = n / 3
  if (!Number.isInteger(m) || !esPotenciaDe2(m)) {
    throw new Error(t('FFT: no sé transformar {0} muestras (hace falta 2ᵏ o 3·2ᵏ)', n))
  }
  const { sub, cos, sin } = radix3De(n)
  const [a0r, a0i, a1r, a1i, a2r, a2i] = sub
  for (let j = 0; j < m; j++) {
    a0r[j] = re[3 * j]
    a0i[j] = im[3 * j]
    a1r[j] = re[3 * j + 1]
    a1i[j] = im[3 * j + 1]
    a2r[j] = re[3 * j + 2]
    a2i[j] = im[3 * j + 2]
  }
  fft(a0r, a0i)
  fft(a1r, a1i)
  fft(a2r, a2i)
  // X[k] = A0[k mod m] + W^k · A1[k mod m] + W^2k · A2[k mod m], with W = e^(−2πi/n).
  for (let k = 0; k < n; k++) {
    const j = k % m
    const k2 = (2 * k) % n
    const c1 = cos[k]
    const s1 = sin[k]
    const c2 = cos[k2]
    const s2 = sin[k2]
    re[k] = a0r[j] + a1r[j] * c1 - a1i[j] * s1 + a2r[j] * c2 - a2i[j] * s2
    im[k] = a0i[j] + a1r[j] * s1 + a1i[j] * c1 + a2r[j] * s2 + a2i[j] * c2
  }
}

/** The window PyTorch uses by default (`periodic=True`), which is what the model was trained with. */
export function hannPeriodic(n: number): Float32Array {
  const w = new Float32Array(n)
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)
  return w
}

/** How many frames a centred STFT produces for a signal of `largo` samples. */
export const tramasDe = (largo: number, hop: number) => Math.floor(largo / hop) + 1

/**
 * The complex spectrogram, `bins × tramas`, laid out bin by bin.
 *
 * `centrada` means every frame is centred on its sample instead of starting
 * there, which is what `torch.stft(center=True)` does: the model was trained
 * that way and feeding it frames shifted by half a window would give it
 * something it has never seen. The padding is zeros; MDX-Net throws away half a
 * window at each end of every chunk anyway, so what happens at the edges never
 * reaches the result.
 */
export function stft(
  x: Float32Array,
  nFft: number,
  hop: number,
  tramas: number,
): { re: Float32Array; im: Float32Array; bins: number } {
  const bins = nFft / 2 + 1
  const ventana = hannPeriodic(nFft)
  const re = new Float32Array(bins * tramas)
  const im = new Float32Array(bins * tramas)
  const bufRe = new Float32Array(nFft)
  const bufIm = new Float32Array(nFft)
  const mitad = nFft >> 1

  for (let t = 0; t < tramas; t++) {
    const centro = t * hop
    bufIm.fill(0)
    for (let k = 0; k < nFft; k++) {
      const i = centro - mitad + k
      bufRe[k] = i >= 0 && i < x.length ? x[i] * ventana[k] : 0
    }
    fftN(bufRe, bufIm)
    for (let f = 0; f < bins; f++) {
      re[f * tramas + t] = bufRe[f]
      im[f * tramas + t] = bufIm[f]
    }
  }
  return { re, im, bins }
}

/**
 * Back to audio: overlap-add, dividing by how much window piled up on each
 * sample.
 *
 * That division is what makes the result the original signal again and not a
 * version of it with a slow tremolo: with a hop that is not an exact divisor of
 * the window, the amount of window landing on each sample is not the same
 * everywhere, and using a fixed factor leaves a ripple you can hear.
 */
export function istft(
  re: Float32Array,
  im: Float32Array,
  nFft: number,
  hop: number,
  tramas: number,
  largo: number,
): Float32Array {
  const bins = nFft / 2 + 1
  const ventana = hannPeriodic(nFft)
  const out = new Float32Array(largo)
  const pesos = new Float32Array(largo)
  const bufRe = new Float32Array(nFft)
  const bufIm = new Float32Array(nFft)
  const mitad = nFft >> 1

  for (let t = 0; t < tramas; t++) {
    // The spectrum of a real signal is symmetric: only half is stored, and the
    // other half is rebuilt as the conjugate before transforming back.
    for (let f = 0; f < bins; f++) {
      bufRe[f] = re[f * tramas + t]
      bufIm[f] = im[f * tramas + t]
    }
    for (let f = bins; f < nFft; f++) {
      const espejo = nFft - f
      bufRe[f] = re[espejo * tramas + t]
      bufIm[f] = -im[espejo * tramas + t]
    }
    // The inverse transform, with the one FFT there is: conjugate, transform,
    // conjugate and divide. Writing a second delicate loop to save this would
    // be the worse deal.
    for (let k = 0; k < nFft; k++) bufIm[k] = -bufIm[k]
    fftN(bufRe, bufIm)
    const centro = t * hop
    for (let k = 0; k < nFft; k++) {
      const i = centro - mitad + k
      if (i < 0 || i >= largo) continue
      const v = (bufRe[k] / nFft) * ventana[k]
      out[i] += v
      pesos[i] += ventana[k] * ventana[k]
    }
  }

  for (let i = 0; i < largo; i++) if (pesos[i] > 1e-8) out[i] /= pesos[i]
  return out
}
