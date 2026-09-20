/**
 * A track's integrated loudness, in LUFS (ITU-R BS.1770 / EBU R128).
 *
 * It is the measure the industry uses to say "how loud this sounds" in a way
 * that resembles what a person hears, rather than what a peak reads. It is what
 * makes a preset tuned with one track work with another: today each control's
 * gain knob compensates by hand for however quiet or compressed the master is,
 * and when changing song they all have to be retouched.
 *
 * It lives here, with nothing from Web Audio, so it can be checked with Vitest.
 * The worker runs it, since it already has the samples.
 *
 * **A declared approximation:** it is measured over the mono mixdown, not
 * channel by channel as the standard demands. The standard sums each channel's
 * weighted power with its weight; with the mixdown, two very different channels
 * cancel each other a little and the measurement comes out somewhat lower. For
 * what it is used for here — comparing one track with another and with a
 * reference — the bias is the same in all of them and cancels out in the
 * subtraction. It is no good for certifying a delivery against R128.
 */

/** The loudness any track is brought to. It is the streaming reference. */
export const LUFS_REFERENCIA = -14

/** Below this it is taken that there is nothing to measure. */
const SILENCIO = -70

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/**
 * The K-weighting's two filters, derived for the real sample rate.
 *
 * The standard publishes its coefficients for 48 kHz, and copying them as they
 * are to 44.1 kHz shifts both filters — precisely the error that makes
 * measurements of two files at different rates incomparable. They are computed
 * from the analogue prototype, which is what the reference implementations do.
 *
 * The first is a high-frequency shelf that imitates the head's effect on the
 * sound reaching the ear; the second, a high-pass that removes the rumble you
 * feel but do not hear as volume. Together they are the reason a track with a
 * lot of bass does not measure as loud as it seems.
 */
function ponderacionK(rate: number): [Biquad, Biquad] {
  // High-frequency shelf ("head effect").
  const f0 = 1681.974450955533
  const G = 3.999843853973347
  const Q = 0.7071752369554196
  const K = Math.tan((Math.PI * f0) / rate)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  const den = 1 + K / Q + K * K
  const realce: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / den,
    b1: (2 * (K * K - Vh)) / den,
    b2: (Vh - (Vb * K) / Q + K * K) / den,
    a1: (2 * (K * K - 1)) / den,
    a2: (1 - K / Q + K * K) / den,
  }

  // High-pass (RLB).
  const f0b = 38.13547087602444
  const Qb = 0.5003270373238773
  const Kb = Math.tan((Math.PI * f0b) / rate)
  const denb = 1 + Kb / Qb + Kb * Kb
  const pasoAlto: Biquad = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (Kb * Kb - 1)) / denb,
    a2: (1 - Kb / Qb + Kb * Kb) / denb,
  }

  return [realce, pasoAlto]
}

/** Applies a biquad in place (direct form I). */
function filtrar(x: Float32Array, f: Biquad) {
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]
    const y0 = f.b0 * x0 + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
    x[i] = y0
  }
}

const aLufs = (potencia: number) => -0.691 + 10 * Math.log10(potencia)

/**
 * Integrated loudness in LUFS, or `-Infinity` if there is nothing audible.
 *
 * It follows the standard's procedure: K-weighting, 400 ms blocks overlapped by
 * 75 %, and TWO gates. The absolute one (−70 LUFS) discards silence; the
 * relative one (10 LU below the mean of what is left) discards the quiet
 * passages.
 *
 * The relative gate is what keeps a track with a thirty-second silent intro from
 * measuring much lower than the same track without it. Without the gates,
 * "loudness" would depend on how much silence the track carries, which is the
 * exact opposite of what is meant to be measured.
 */
export function integratedLufs(mono: Float32Array, rate: number): number {
  if (!mono.length || !(rate > 0)) return -Infinity

  // Filtering happens on a copy: the samples are shared with the rest of the
  // analysis (the worker keeps them between calls) and the K-weighting would
  // destroy them.
  const x = new Float32Array(mono)
  const [realce, pasoAlto] = ponderacionK(rate)
  filtrar(x, realce)
  filtrar(x, pasoAlto)

  const bloque = Math.round(0.4 * rate)
  const salto = Math.round(0.1 * rate) // 75 % overlap
  if (x.length < bloque) return -Infinity

  // A running sum of squares: with it each block's power is one subtraction,
  // instead of walking 400 ms per block. On a four-minute track that is ~2400
  // blocks and the overlap would make ten passes over each sample.
  const acum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) acum[i + 1] = acum[i] + x[i] * x[i]

  const potencias: number[] = []
  for (let inicio = 0; inicio + bloque <= x.length; inicio += salto) {
    potencias.push((acum[inicio + bloque] - acum[inicio]) / bloque)
  }
  if (!potencias.length) return -Infinity

  // The absolute gate.
  const audibles = potencias.filter((p) => p > 0 && aLufs(p) > SILENCIO)
  if (!audibles.length) return -Infinity

  // The relative gate, 10 LU below the mean of what passed the absolute one.
  const media = audibles.reduce((s, p) => s + p, 0) / audibles.length
  const umbral = aLufs(media) - 10
  const finales = audibles.filter((p) => aLufs(p) > umbral)
  if (!finales.length) return -Infinity

  return aLufs(finales.reduce((s, p) => s + p, 0) / finales.length)
}

/**
 * How many dB a track has to be raised (or lowered) by to bring it to the
 * reference.
 *
 * It is limited to ±12 dB. With no cap, a nearly silent track would ask for an
 * enormous correction and what would rise is its noise floor: the modulation
 * signal would become a constant tremble instead of following the music.
 */
export function autoGainDb(lufs: number, referencia = LUFS_REFERENCIA): number {
  if (!Number.isFinite(lufs)) return 0
  return Math.max(-12, Math.min(12, referencia - lufs))
}
