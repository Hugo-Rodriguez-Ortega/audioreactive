/**
 * Detecting the song's beat: BPM and where the first hit falls.
 *
 * It runs OFFLINE, over the already decoded samples, not over what is playing.
 * That is a fundamental decision: live you can only look at the immediate past
 * and the tempo takes seconds to settle, whereas with the whole song in front of
 * you, you can vote over all four minutes and be right far more often.
 *
 * The result does NOT rule anything by itself: it fills the document's tempo
 * fields, which are editable. No detector is always right — the two classic
 * failures are documented below — and an LFO hanging off a number you cannot
 * correct is worse than having no detector. Besides, storing the number instead
 * of recomputing it is what keeps the render reproducible.
 *
 * The method is the standard one: spectral flux → autocorrelation → phase.
 */

import { fft, toMono } from './fft'

/** The onset curve's frames per second. */
export const ONSET_FPS = 100

/** The analysis window. The same one the rest of the engine uses. */
const WINDOW = 1024

/**
 * Only up to here is looked at when detecting onsets.
 *
 * Above ~5 kHz almost everything is hiss and cymbals, which contribute constant
 * energy and very little BEAT information: letting them in raises the curve's
 * floor and flattens the peaks being looked for.
 */
const MAX_HZ = 5000

/** The range of tempos considered. Outside it there is no danceable music. */
export const MIN_BPM = 60
export const MAX_BPM = 200

/**
 * How much energy there has to be OFF THE BEAT to conclude that the real pulse
 * is twice as fast. See `fixOctave`.
 */
const OFFBEAT_RATIO = 0.75

export interface TempoEstimate {
  bpm: number
  /** Seconds to the first beat. */
  offset: number
  /**
   * How marked the beat is, from 0 to 1 (peak against the autocorrelation's
   * floor). Below ~0.25 there is no usable rhythm: ambient, orchestral, rubato.
   * The interface says so instead of giving an invented number.
   */
  confidence: number
}

/**
 * An onset curve by SPECTRAL FLUX: how much energy RISES from one window to the
 * next, summed across bands.
 *
 * The rise is measured and not the volume because an onset is a sudden
 * appearance of energy. A sustained bass has enormous volume and marks no rhythm
 * at all; a snare has little and marks all of it. And only what RISES counts
 * (`max(0,…)`) because the end of a note is not an onset.
 */
export function onsetCurve(
  samples: Float32Array,
  sampleRate: number,
  fps: number = ONSET_FPS,
): Float32Array {
  const hop = Math.max(1, Math.round(sampleRate / fps))
  const frames = Math.max(1, Math.floor((samples.length - WINDOW) / hop))
  const bins = WINDOW / 2
  const hzPerBin = sampleRate / 2 / bins
  const topBin = Math.max(1, Math.min(bins, Math.ceil(MAX_HZ / hzPerBin)))

  const window = new Float32Array(WINDOW)
  for (let i = 0; i < WINDOW; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (WINDOW - 1)))
  }

  const re = new Float32Array(WINDOW)
  const im = new Float32Array(WINDOW)
  const previa = new Float32Array(topBin)
  const out = new Float32Array(Math.max(0, frames))

  for (let f = 0; f < frames; f++) {
    const from = f * hop
    for (let i = 0; i < WINDOW; i++) {
      re[i] = (samples[from + i] ?? 0) * window[i]
      im[i] = 0
    }
    fft(re, im)

    let flujo = 0
    for (let k = 0; k < topBin; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k])
      // Logarithmic compression: without it, a track with a very loud master
      // gives a curve with giant peaks and a quiet one a flat curve, and the
      // same detector would behave differently depending on how mastered the
      // material is.
      const comprimida = Math.log1p(mag * 100)
      const subida = comprimida - previa[k]
      if (subida > 0) flujo += subida
      previa[k] = comprimida
    }
    out[f] = flujo
  }

  return out
}

/**
 * Subtracts the curve's own moving average and clips the negatives.
 *
 * It is what turns "there is more energy in this part of the track" into "there
 * is an onset here": without it, a whole chorus counts as a giant peak and the
 * autocorrelation keeps the song's structure instead of its beat.
 */
export function sharpen(curve: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(curve.length)
  // A running sum so the moving average does not cost O(n·radius).
  const acc = new Float64Array(curve.length + 1)
  for (let i = 0; i < curve.length; i++) acc[i + 1] = acc[i] + curve[i]

  for (let i = 0; i < curve.length; i++) {
    const lo = Math.max(0, i - radius)
    const hi = Math.min(curve.length, i + radius + 1)
    const media = (acc[hi] - acc[lo]) / (hi - lo)
    out[i] = Math.max(0, curve[i] - media)
  }
  return out
}

/**
 * Tempo and phase from the onset curve.
 *
 * Plain autocorrelation over the lags falling inside the tempo range, reinforced
 * with their MULTIPLES: a real beat also repeats at twice and three times the
 * distance, so summing those lags separates the real beat from its subdivisions
 * (which correlate well, but only with themselves).
 */
export function estimateTempo(curve: Float32Array, fps: number = ONSET_FPS): TempoEstimate {
  const afilada = sharpen(curve, Math.round(fps * 0.4))
  const n = afilada.length

  const lagMin = Math.max(2, Math.floor((60 / MAX_BPM) * fps))
  const lagMax = Math.min(n - 1, Math.ceil((60 / MIN_BPM) * fps))
  if (n < lagMax * 3) {
    // Fewer than three slow beats is not enough to vote on anything.
    return { bpm: 120, offset: 0, confidence: 0 }
  }

  const puntuar = (lag: number): number => {
    let suma = 0
    let peso = 0
    // The beat, its double and its triple. The weights drop because the further
    // you look, the more any tempo drift in the track shows.
    for (const [mult, w] of [
      [1, 1],
      [2, 0.6],
      [3, 0.35],
    ] as const) {
      const l = lag * mult
      if (l >= n) break
      let ac = 0
      for (let i = 0; i + l < n; i++) ac += afilada[i] * afilada[i + l]
      suma += (ac / (n - l)) * w
      peso += w
    }
    return peso ? suma / peso : 0
  }

  const scores = new Float64Array(lagMax + 1)
  let mejorLag = lagMin
  let mejor = -1
  let total = 0
  let cuenta = 0
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const s = puntuar(lag)
    scores[lag] = s
    total += s
    cuenta++
    if (s > mejor) {
      mejor = s
      mejorLag = lag
    }
  }

  const media = cuenta ? total / cuenta : 0
  // How far the peak stands out over the floor: in a track with no beat the
  // score curve is almost flat and this goes to zero.
  const confidence = mejor > 0 ? Math.max(0, Math.min(1, (mejor - media) / mejor)) : 0

  const grueso = fixOctave(afilada, refineLag(scores, mejorLag, lagMin, lagMax), fps)
  const period = refinePeriod(afilada, grueso)
  const bpm = (60 * fps) / period
  return { bpm: Math.round(bpm * 10) / 10, offset: bestPhase(afilada, period) / fps, confidence }
}

/**
 * Fine-tuning the period: a narrow bracket around the estimate is tried and the
 * one that makes the grid fit the onsets best ACROSS THE WHOLE TRACK is kept.
 *
 * Autocorrelation measures "how often the signal resembles itself", which is not
 * quite what is wanted: here the property that matters is optimised directly,
 * that the grid does not come unstuck. On a four-minute track, an error of 0.2 %
 * — invisible in the number — is half a second of drift by the end.
 *
 * It costs one pass over the curve per candidate, that is, nothing compared with
 * the FFT already done to get here.
 */
function refinePeriod(curve: Float32Array, period: number): number {
  const RANGO = 0.02 // ±2 %: the coarse pass no longer errs by more than that
  const PASOS = 400 // ~0.01 % resolution

  let mejorPeriodo = period
  let mejor = -1
  for (let i = 0; i <= PASOS; i++) {
    const candidato = period * (1 - RANGO + (2 * RANGO * i) / PASOS)
    if (candidato < 2) continue
    const energia = gridEnergy(curve, bestPhase(curve, candidato), candidato)
    if (energia > mejor) {
      mejor = energia
      mejorPeriodo = candidato
    }
  }
  return mejorPeriodo
}

/**
 * Refines the autocorrelation's peak below the frame, with a parabola through
 * its two neighbours.
 *
 * Without this the period can only be a WHOLE number of frames, and at 100 fps
 * that is steps of ~1.6 BPM around 140: 139.5 would be detected instead of 140.
 * It looks like a detail and it is not — a 0.4 % error is almost nine tenths of
 * a second of drift by the end of a four-minute track, that is, an LFO that
 * starts nailed to the beat and ends visibly adrift.
 */
function refineLag(scores: Float64Array, lag: number, lagMin: number, lagMax: number): number {
  if (lag <= lagMin || lag >= lagMax) return lag
  const izq = scores[lag - 1]
  const centro = scores[lag]
  const der = scores[lag + 1]
  const denominador = izq - 2 * centro + der
  // A denominator of ~0 = three points in a line: there is no peak to refine.
  if (!Number.isFinite(denominador) || Math.abs(denominador) < 1e-12) return lag
  const delta = (0.5 * (izq - der)) / denominador
  // A three-point parabola's correction lives within ±0.5 samples; if it comes
  // out beyond that, the maximum was not that one and the fit does not hold.
  return Math.abs(delta) <= 0.5 ? lag + delta : lag
}

/** The curve's mean energy on a grid of period `period` starting at `offset`. */
function gridEnergy(curve: Float32Array, offset: number, period: number): number {
  let suma = 0
  let n = 0
  for (let t = offset; t < curve.length - 1; t += period) {
    const i = Math.floor(t)
    const frac = t - i
    suma += (curve[i] ?? 0) * (1 - frac) + (curve[i + 1] ?? 0) * frac
    n++
  }
  return n ? suma / n : 0
}

/**
 * Fixes the OCTAVE error: deciding whether the beat is the one found or twice
 * it.
 *
 * Autocorrelation cannot tell them apart, and not for lack of precision: the
 * onsets of a track at 174 land in exactly the same places as those of one at
 * 87, plus the ones in between. Both answers correlate equally well.
 *
 * What does tell them apart is looking OFF THE BEAT. With the grid set at 87, if
 * the intermediate points hold as much energy as the grid's, then there were
 * onsets there too and the real beat is the 174 one. If they are empty, the
 * track really runs at 87.
 *
 * It is better than the usual shortcut — pushing the result towards a "normal"
 * BPM band — because that fixes drum and bass by breaking slow hip-hop: it is a
 * bias, not a measurement. This looks at the audio.
 *
 * The `MAX_BPM` cap is the safety net: a track with eighth-note hats has a
 * loaded off-beat and would want to keep doubling forever.
 */
function fixOctave(curve: Float32Array, lag: number, fps: number): number {
  let period = lag
  // At most two doublings: beyond that the beat is no longer what is measured.
  for (let i = 0; i < 2; i++) {
    const doble = (60 * fps) / (period / 2)
    if (doble > MAX_BPM) break

    const offset = bestPhase(curve, period)
    const enTiempo = gridEnergy(curve, offset, period)
    const aContratiempo = gridEnergy(curve, offset + period / 2, period)
    if (enTiempo <= 0 || aContratiempo < enTiempo * OFFBEAT_RATIO) break

    period /= 2
  }
  return period
}

/**
 * Where the first beat falls: the grid offset that catches the most onsets.
 *
 * CAREFUL about what this is NOT: it finds the BEATS, not the bar's "1".
 * Knowing which of every four beats opens the bar is a considerably harder
 * problem (harmony, repetition, where the kick enters) and is not attempted
 * here. For the LFO it makes no difference as long as the grid is locked to the
 * beat; for lining up a bar by hand there is the interface's control.
 */
export function bestPhase(curve: Float32Array, period: number): number {
  const n = curve.length
  if (period < 1 || n === 0) return 0

  let mejorOffset = 0
  let mejor = -1
  const pasos = Math.max(1, Math.round(period))
  for (let o = 0; o < pasos; o++) {
    let suma = 0
    for (let t = o; t < n; t += period) {
      // It is split between the two neighbouring samples: the period is not a
      // whole number and rounding would introduce an error of up to half a frame
      // on every beat.
      const i = Math.floor(t)
      const frac = t - i
      suma += (curve[i] ?? 0) * (1 - frac) + (curve[i + 1] ?? 0) * frac
    }
    if (suma > mejor) {
      mejor = suma
      mejorOffset = o
    }
  }
  return mejorOffset
}

/**
 * Analyses a whole decoded audio buffer. It returns the proposed tempo.
 *
 * It yields the thread every few thousand frames: this is a few hundred million
 * operations and doing them in one go freezes the tab exactly when the user has
 * just dropped a file and is waiting to see something. Phase 2.5 takes it to a
 * Worker and then this becomes unnecessary.
 */
export async function analyzeTempo(buffer: AudioBuffer): Promise<TempoEstimate> {
  const mono = toMono(buffer)
  const curve = await onsetCurveAsync(mono, buffer.sampleRate)
  return estimateTempo(curve)
}

/** `onsetCurve` in chunks, so as not to block the interface. */
async function onsetCurveAsync(
  samples: Float32Array,
  sampleRate: number,
): Promise<Float32Array> {
  const fps = ONSET_FPS
  const hop = Math.max(1, Math.round(sampleRate / fps))
  const porTrozo = fps * 20 // 20 seconds of audio per batch
  const total = Math.max(1, Math.floor((samples.length - WINDOW) / hop))

  const trozos: Float32Array[] = []
  for (let desde = 0; desde < total; desde += porTrozo) {
    const hasta = Math.min(total, desde + porTrozo)
    // One window overlaps the previous chunk so the spectral flux does not see
    // an artificial jump at the seam.
    const inicio = Math.max(0, desde * hop - WINDOW)
    const fin = Math.min(samples.length, hasta * hop + WINDOW)
    const parcial = onsetCurve(samples.subarray(inicio, fin), sampleRate, fps)
    // The first sample of each chunk has no "previous" one to compare with: it
    // produces a false peak that is discarded.
    trozos.push(parcial.subarray(desde === 0 ? 0 : 1))
    await new Promise((r) => setTimeout(r, 0))
  }

  const largo = trozos.reduce((n, t) => n + t.length, 0)
  const out = new Float32Array(largo)
  let cursor = 0
  for (const t of trozos) {
    out.set(t, cursor)
    cursor += t.length
  }
  return out
}
