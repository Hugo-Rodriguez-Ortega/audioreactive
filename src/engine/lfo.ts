import { t } from '../i18n'
/**
 * An LFO's signal: a FUNCTION of song time, with no state.
 *
 * This is the most important thing in the file and it is best left alone. The
 * oscillator is never "started" and never accumulates phase frame by frame: it
 * is computed in full from the song instant. Four things come for free from
 * that, which would cost blood with a stateful oscillator:
 *
 *  - pausing and resuming does not knock it out of sync with anything;
 *  - scrubbing the timeline lands exactly where it should;
 *  - the offline render gives EXACTLY the same result as the preview, because
 *    the exporter hands it the same song instant that was on screen;
 *  - it can be tested with no engine, no WebGL and no clock.
 *
 * The price is having the song time at hand on every frame. It is the same deal
 * already made with videos, which are positioned by the modulo of audio time
 * instead of being left to run on their own.
 */

import type { Lfo, LfoPoint, Tempo } from '../store/tree'

/** Seconds one full LFO cycle lasts. */
export function cycleSeconds(lfo: Lfo, tempo: Tempo): number {
  if (!lfo.sync) return 1 / Math.max(0.01, lfo.hz)
  // One bar = beats per bar × beat duration.
  const beat = 60 / Math.max(1, tempo.bpm)
  const bar = beat * Math.max(1, tempo.beatsPerBar)
  return bar * Math.max(1 / 64, lfo.division)
}

/**
 * Position within the cycle (0..1) at a song instant.
 *
 * The origin is `tempo.offset`, that is, the first beat: the cycle then starts
 * where the music starts and not where the file starts. A track with two
 * seconds of silence up front would otherwise have every LFO shifted.
 */
export function lfoPhase(lfo: Lfo, tempo: Tempo, songTime: number): number {
  const period = cycleSeconds(lfo, tempo)
  const since = songTime - (lfo.sync ? tempo.offset : 0)
  const raw = since / period + lfo.phase / 100
  // POSITIVE modulo: before the first beat time is negative and `%` in
  // JavaScript keeps the sign, which would give negative phases and broken
  // waves right at the start of the track.
  return raw - Math.floor(raw)
}

/**
 * Reproducible noise for the *sample & hold*.
 *
 * Integer hash (mixed FNV-1a) over the LFO id and the cycle number, not
 * `Math.random()`: the same project has to look the same on every load and on
 * every machine, or the golden frame stops existing and two exports of the same
 * montage do not match.
 */
function hash(seed: number, step: number): number {
  let h = (seed ^ Math.imul(step + 0x9e3779b9, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x2545f491) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff
}

/** Stable seed from the LFO id (FNV-1a). */
export function seedOf(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/**
 * The hand-drawn curve, over a phase from 0 to 1. Periodic: between the last
 * point and the first one it interpolates across the end of the cycle, so the
 * drawing links up with itself and does not jump when it starts again. Linear
 * between points: what you draw is what moves.
 */
export function customWave(points: readonly LfoPoint[] | undefined, phase: number): number {
  if (!points || points.length === 0) return 0
  if (points.length === 1) return points[0].y
  const n = points.length
  let i = -1
  for (let j = 0; j < n; j++) if (points[j].x <= phase) i = j
  // Before the first or after the last: the span that crosses the end.
  const a = i < 0 ? { x: points[n - 1].x - 1, y: points[n - 1].y } : points[i]
  const b = i < 0 ? points[0] : i === n - 1 ? { x: points[0].x + 1, y: points[0].y } : points[i + 1]
  const width = b.x - a.x
  if (!(width > 0)) return a.y
  return a.y + ((phase - a.x) / width) * (b.y - a.y)
}

/**
 * The shape of ANY wave sampled at `n` points: that is how a hand-drawn curve
 * is born, so you do not start from scratch when switching to it.
 */
export function sampleWave(lfo: Lfo, n = 24): LfoPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const x = i / n
    return { x, y: waveAt(lfo, x, 0) }
  })
}

/** The raw wave, always from 0 to 1, evaluated at a phase from 0 to 1. */
function waveAt(lfo: Lfo, phase: number, cycle: number): number {
  switch (lfo.wave) {
    case 'custom':
      return customWave(lfo.points, phase)
    case 'sine':
      // Starts at 0, rises and comes back: a shifted sine, not a cosine. At the
      // start of the bar the control sits at its base, which is what you expect.
      return 0.5 - Math.cos(phase * Math.PI * 2) / 2
    case 'triangle':
      return 1 - Math.abs(phase * 2 - 1)
    case 'ramp':
      return phase
    case 'saw':
      return 1 - phase
    case 'square':
      return phase < 0.5 ? 1 : 0
    case 'random':
      // One value per cycle, held: the jump lands right on the beat.
      return hash(seedOf(lfo.id), cycle)
    case 'drift': {
      /*
        The same noise, but INTERPOLATED between this cycle's value and the next
        one instead of jumping. It is the difference between a control that
        lurches on the beat and one that wanders: it is what you want for
        organic motion — a camera that breathes, a colour that comes and goes —
        where `random` feels mechanical.

        The smoothed curve (`3t² − 2t³`, the good old smoothstep) matters more
        than it looks: with linear interpolation the SPEED jumps at every cycle
        change and you see a spike on every bar, exactly what we were trying to
        remove. This way it reaches and leaves each value at zero speed.

        It is still stateless, like the rest: it is computed in full from the
        song instant, so pausing does not knock it out of sync and the export
        matches the preview.
      */
      const seed = seedOf(lfo.id)
      const t = phase * phase * (3 - 2 * phase)
      return hash(seed, cycle) * (1 - t) + hash(seed, cycle + 1) * t
    }
  }
}

/**
 * The LFO's signal at an instant: 0..1 if unipolar, −1..1 if bipolar.
 *
 * The sign matters downstream: `modulate` adds `signal · sensitivity · range`
 * to the base value, so a negative signal moves the control DOWN from its base
 * with nothing else to change. It is exactly what the sound's own signal cannot
 * do, since it only goes from 0 to 1 and always pushes the same way.
 */
export function lfoSignal(lfo: Lfo, tempo: Tempo, songTime: number): number {
  const period = cycleSeconds(lfo, tempo)
  const since = songTime - (lfo.sync ? tempo.offset : 0)
  const raw = since / period + lfo.phase / 100
  const cycle = Math.floor(raw)
  const phase = raw - cycle

  const level = waveAt(lfo, phase, cycle)
  return lfo.bipolar ? level * 2 - 1 : level
}

/** The LFO a modulation points at, or `null` if it no longer exists. */
export function findLfo(lfos: readonly Lfo[], id: string): Lfo | null {
  return lfos.find((l) => l.id === id) ?? null
}

/**
 * Divisions offered by the speed selector, in bars per cycle.
 *
 * From slow to fast, and each step is HALF the previous one: "twice as fast" is
 * then one position down, which is how you think when you are putting something
 * together with music. Dotted notes and triplets are kept aside so the list is
 * not filled with odd options that are almost never used.
 */
export const DIVISIONS: { value: number; label: string }[] = [
  { value: 8, label: t('8 compases') },
  { value: 4, label: t('4 compases') },
  { value: 2, label: t('2 compases') },
  { value: 1, label: t('1 compás') },
  { value: 1 / 2, label: '1/2' },
  { value: 1 / 3, label: t('1/2 tresillo') },
  { value: 1 / 4, label: '1/4' },
  { value: 1 / 6, label: t('1/4 tresillo') },
  { value: 1 / 8, label: '1/8' },
  { value: 1 / 12, label: t('1/8 tresillo') },
  { value: 1 / 16, label: '1/16' },
]

/**
 * The division twice as fast (or half as fast), skipping the triplet variants:
 * doubling the speed of a binary wave must not leave you on a triplet, which is
 * somewhere else in the bar.
 */
export function stepDivision(division: number, faster: boolean): number {
  const binary = [8, 4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16]
  const target = faster ? division / 2 : division * 2
  // The closest one in the list, so a triplet lands somewhere sensible.
  let best = binary[0]
  for (const d of binary) {
    if (Math.abs(Math.log2(d) - Math.log2(target)) < Math.abs(Math.log2(best) - Math.log2(target))) {
      best = d
    }
  }
  return best
}
