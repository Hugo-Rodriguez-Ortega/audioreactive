/**
 * Shaping the audio signal: from raw energy to a usable 0..1 value.
 *
 * PURE functions on purpose. They used to live inside `VisualEngine`, which
 * needs a PixiJS `Application` with a WebGL context to exist: that made it
 * impossible to check the maths without starting a browser. Here they can really
 * be tested, and the engine keeps only the state (envelope per effect, slow
 * average, instant of the last beat).
 *
 * Every time constant goes in SECONDS and every step receives the frame's real
 * `dt`: the same setting has to feel the same at 24, 30 or 60 fps, and in the
 * offline render the `dt` is fixed however long the frame takes.
 */

/** How much counts as "died out": e⁻⁴ ≈ 2 % of what was there. */
const DECAY_CONSTANTS = 4

/** The time constant of the beat detector's slow average (seconds). */
export const SLOW_AVERAGE_TAU = 0.35

/**
 * The minimum flux, relative to its own recent average, for something to count
 * as a beat.
 *
 * It goes relative to the average and not in absolute terms because the flux
 * depends enormously on the material: a track with dry drums gives enormous
 * rises and one of pads, minimal ones. With a fixed number, the same threshold
 * would serve one and not the other.
 */
export const ONSET_BASE_RATIO = 1.6

/** The flux below which nothing fires (silence or background noise). */
export const ONSET_FLOOR = 0.004

/** Dead time after a beat, so one kick does not fire twenty times. */
export const ONSET_DEAD_TIME = 0.12

/**
 * Exponential smoothing with different constants on the way up and on the way
 * down.
 *
 * It is what separates a sharp hit (short attack, long decay) from a tremble:
 * with a single constant, everything pulses alike. `attackMs`/`releaseMs` are
 * the time it takes to travel ~63 % of the distance to the target.
 */
export function envelopeStep(
  raw: number,
  previous: number,
  attackMs: number,
  releaseMs: number,
  dt: number,
): number {
  const tau = (raw > previous ? attackMs : releaseMs) / 1000
  // With tau 0 the tracking is instantaneous; without this case it would give 1 - e^(-∞).
  const k = tau > 0 ? 1 - Math.exp(-dt / tau) : 1
  return previous + (raw - previous) * k
}

/**
 * Exponential decay towards 0 over `releaseMs`. Beat mode uses it between one
 * trigger and the next, and it is the same curve the trails die out with.
 */
export function decayStep(previous: number, releaseMs: number, dt: number): number {
  const seconds = Math.max(0.02, releaseMs / 1000)
  return previous * Math.exp((-DECAY_CONSTANTS * dt) / seconds)
}

/** One step of the slow average beats are detected against. */
export function slowAverageStep(slow: number, raw: number, dt: number): number {
  const k = 1 - Math.exp(-dt / SLOW_AVERAGE_TAU)
  return slow + (raw - slow) * k
}

/**
 * Is there a beat on this frame?
 *
 * It is compared against its own recent average and not against a fixed value:
 * that way it works with any track, loud or quiet. `threshold` (0..1) raises the
 * required jump, and `sinceLast` avoids repeating the same beat.
 */
export function isOnset(
  flux: number,
  slow: number,
  threshold: number,
  sinceLast: number,
): boolean {
  // The +0.002 keeps any noise in near-total silence from looking like a giant
  // jump when divided by an almost-zero average.
  const jump = flux / (slow + 0.002)
  const needed = ONSET_BASE_RATIO + threshold * 2
  return flux > ONSET_FLOOR && jump > needed && sinceLast > ONSET_DEAD_TIME
}

/**
 * Threshold and curve over the already computed envelope.
 *
 * The threshold only makes sense when following the amplitude: in beat mode that
 * same control means "how sharp the jump has to be", and `isOnset` consumes it.
 * Above the threshold the signal is RESCALED to 0..1, so no range is lost.
 */
export function shapeOutput(
  level: number,
  mode: 'follow' | 'trigger',
  threshold: number,
  curve: number,
): number {
  let signal = level
  if (mode === 'follow' && threshold > 0) {
    signal = level <= threshold ? 0 : (level - threshold) / (1 - threshold)
  }
  if (curve !== 1) signal = Math.pow(signal, curve)
  return signal
}

/**
 * A trail's fade alpha for this frame.
 *
 * `seconds` is how long the trail takes to die out, NOT a per-frame alpha: with
 * a fixed alpha, the same trail lasted twice as long when the fps were
 * halved.
 */
export function trailDecay(seconds: number, dt: number): number {
  return seconds > 0 ? Math.exp((-DECAY_CONSTANTS * dt) / seconds) : 0
}

/**
 * Valor final de un parámetro:
 *   base + señal · (sensibilidad/100) · recorrido, acotado a [min, max]
 *
 * La sensibilidad es un PORCENTAJE del recorrido, no un número en las unidades
 * del efecto: así el 100 % significa lo mismo en todos aunque uno vaya de 0 a
 * 200 píxeles y otro de 0 a 1.
 */
export function modulate(
  base: number,
  signal: number,
  amount: number,
  min: number,
  max: number,
): number {
  const swing = ((signal * amount) / 100) * (max - min)
  return Math.max(min, Math.min(max, base + swing))
}
