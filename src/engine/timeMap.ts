/**
 * The time map: how much video has gone by at each instant of the song.
 *
 * It is the piece that allows speeding a video up or slowing it down WITHOUT
 * breaking the invariant everything else depends on. A video's position has
 * always been a function of song time, and that is why a scrub lands where it
 * should and the export matches the preview. But the moment the speed stops
 * being constant, the position becomes its INTEGRAL:
 *
 *     videoTime(T) = ∫₀ᵀ speed(u) du
 *
 * And an integral is accumulated history: computed frame by frame, instant T
 * would depend on the path taken to get there. Dragging the playhead to minute 2
 * would then have no defined answer, exporting from second 30 would require
 * rewinding, and the preview and the file would drift apart — with no error
 * raised.
 *
 * The way out: the whole song is integrated ONCE and the accumulation stored in
 * a table. Querying it is O(1), it is a function of time again, and the engine
 * needs to remember nothing between frames.
 *
 * Only the arithmetic lives here, with no idea where the speed comes from — so
 * it serves an LFO (analytical) just as well as the audio's envelope (measured),
 * and it can be tested with no engine and no browser.
 */

import type { Shape } from '../store/tree'
import { decayStep, envelopeStep, isOnset, shapeOutput, slowAverageStep } from './shaping'

/** The table's resolution, in steps per second. */
export const MAP_RATE = 100

/**
 * Integrates the speed along the song.
 *
 * `speedAt(i)` gives the speed at step `i` (that is, at second `i / rate`). The
 * resulting table is the accumulation: `tabla[i]` is the seconds of video
 * consumed from the start up to that step.
 *
 * It integrates by TRAPEZOID and not by rectangle: with rectangles, a speed
 * rising in a ramp accumulates an error that grows with the track's length —
 * and on a video that shows as a lag getting worse towards the end, which is
 * precisely the hardest kind of failure to attribute.
 */
export function buildTimeMap(
  speedAt: (step: number) => number,
  steps: number,
  rate: number = MAP_RATE,
): Float64Array {
  const total = Math.max(1, Math.floor(steps))
  const dt = 1 / rate
  const out = new Float64Array(total + 1)
  let previa = speedAt(0)
  for (let i = 1; i <= total; i++) {
    const actual = speedAt(i)
    out[i] = out[i - 1] + ((previa + actual) / 2) * dt
    previa = actual
  }
  return out
}

/**
 * How much video has been consumed at a song instant, interpolating.
 *
 * Outside the table it extrapolates with the end's speed instead of clamping:
 * clamped, past the end of the analysis the video would freeze, and that really
 * happens — the song can carry on playing past what was analysed, or the user
 * can drag the playhead beyond it.
 */
export function mapLookup(
  table: Float64Array,
  songTime: number,
  rate: number = MAP_RATE,
): number {
  const ultimo = table.length - 1
  if (ultimo < 1) return songTime
  const x = songTime * rate

  if (x <= 0) {
    // Before the origin: the first span's speed, backwards.
    const v = (table[1] - table[0]) * rate
    return table[0] + (songTime - 0) * v
  }
  if (x >= ultimo) {
    const v = (table[ultimo] - table[ultimo - 1]) * rate
    return table[ultimo] + (songTime - ultimo / rate) * v
  }

  const i = Math.floor(x)
  const frac = x - i
  return table[i] + (table[i + 1] - table[i]) * frac
}

/**
 * The table's mean speed. It is what the interface shows: the control states the
 * instantaneous speed, but what is perceived is how much video goes by on
 * average.
 */
export function averageSpeed(table: Float64Array, rate: number = MAP_RATE): number {
  const ultimo = table.length - 1
  if (ultimo < 1) return 1
  return table[ultimo] / (ultimo / rate)
}

/**
 * An audio control's shaped signal (0..1), step by step over already measured
 * energies.
 *
 * It is the offline REPLICA of the engine's `shapedSignal`: energy → gain →
 * envelope (follow or beat) → threshold → curve. It has to give the same as the
 * live path or the video would run at one speed in the preview and another in
 * the file. That is why it invents nothing: it uses the same pure functions from
 * `shaping.ts` the engine uses, with the same initial state.
 */
export function shapedCurve(
  energyAt: (step: number) => number,
  shape: Shape,
  steps: number,
  dt: number,
  /**
   * Flujo espectral de cada paso: lo que dispara el modo golpe.
   *
   * Va aparte de la energía porque son dos señales distintas —cuánto suena y
   * cuánto SUBE— y el modo golpe necesita la segunda. Es opcional para que
   * quien no la tenga siga funcionando; sin ella no se dispara nada, que es
   * preferible a disparar con el criterio equivocado.
   */
  fluxAt: (step: number) => number = () => 0,
): Float32Array {
  const out = new Float32Array(steps)
  let envelope = 0
  // El estado del modo golpe, igual que en el motor: media lenta arrancando en
  // la primera lectura, y "último disparo" en −1 s para que el tiempo muerto no
  // bloquee un golpe en el primer compás.
  let slow = fluxAt(0)
  let lastOnset = -1

  for (let i = 0; i < steps; i++) {
    const t = i * dt
    const raw = Math.min(1, energyAt(i) * shape.gain)

    let level: number
    if (shape.mode === 'trigger') {
      const flujo = fluxAt(i)
      const previa = slow
      slow = slowAverageStep(slow, flujo, dt)
      if (isOnset(flujo, previa, shape.threshold, t - lastOnset)) {
        lastOnset = t
        level = 1
      } else {
        level = decayStep(envelope, shape.release, dt)
      }
    } else {
      level = envelopeStep(raw, envelope, shape.attack, shape.release, dt)
    }
    envelope = level
    out[i] = shapeOutput(level, shape.mode, shape.threshold, shape.curve)
  }
  return out
}
