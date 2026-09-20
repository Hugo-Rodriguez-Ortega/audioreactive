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
    fft(bufRe, bufIm)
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
    fft(bufRe, bufIm)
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
