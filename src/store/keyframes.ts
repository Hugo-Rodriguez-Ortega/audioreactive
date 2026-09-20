import type { Keyframe, NumberParam, ParamState } from './tree'

/**
 * Keyframes: a control's BASE value changing along the song (item 9 of the
 * plan, 2026-09-19).
 *
 * They animate the base and are not one more modulation source: that way a
 * control can be animated AND still react to the sound or to its LFO, which is
 * added on top as always. It is what After Effects does with an animated value
 * and an expression, and what saves you from choosing between animating the
 * zoom and having it pulse with the kick.
 *
 * Everything is a FUNCTION of song time, stateless: pausing, scrubbing and
 * exporting give exactly the same result. It is all pure here and tested with no
 * engine.
 */

/** Two keyframes closer than this are the same one (half a frame at 60 fps). */
export const KEY_EPSILON = 1 / 120

/** Hermite smoothing (it reaches and leaves each keyframe at zero speed). */
const suave = (u: number) => u * u * (3 - 2 * u)

/**
 * The value at `t`. Before the first and after the last it holds the end
 * value; between two, it interpolates according to the LEFT one's curve (the one
 * «leaving» it), as in any editor.
 */
export function valueAt(keys: readonly Keyframe[], t: number): number {
  const n = keys.length
  if (n === 0) return 0
  if (t <= keys[0].t) return keys[0].v
  if (t >= keys[n - 1].t) return keys[n - 1].v
  // Binary search: an animated control can have hundreds of keyframes.
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo]
  const b = keys[hi]
  if (a.ease === 'hold') return a.v
  const u = (t - a.t) / (b.t - a.t)
  const w = a.ease === 'smooth' ? suave(u) : u
  return a.v + (b.v - a.v) * w
}

/** The control's base at `t`: the animated one if it has keyframes, the fixed one if not. */
export function baseAt(p: NumberParam, t: number): number {
  return p.keys && p.keys.length ? valueAt(p.keys, t) : p.base
}

/** The index of the keyframe landing on `t`, or -1. */
export function keyIndexAt(keys: readonly Keyframe[], t: number): number {
  return keys.findIndex((k) => Math.abs(k.t - t) <= KEY_EPSILON)
}

/**
 * Puts (or replaces) the keyframe at `t` with value `v`. It returns a new,
 * sorted list; a replaced keyframe's curve is kept.
 */
export function setKeyAt(keys: readonly Keyframe[], t: number, v: number): Keyframe[] {
  const i = keyIndexAt(keys, t)
  if (i >= 0) return keys.map((k, j) => (j === i ? { ...k, v } : k))
  return [...keys, { t, v, ease: 'linear' as const }].sort((a, b) => a.t - b.t)
}

/** Removes the keyframe at `t`, if there is one. */
export function removeKeyAt(keys: readonly Keyframe[], t: number): Keyframe[] {
  const i = keyIndexAt(keys, t)
  return i < 0 ? [...keys] : keys.filter((_, j) => j !== i)
}

/**
 * Moves the keyframe from `from` to `to`. If there was already one at `to`, the
 * arriving one replaces it (two keyframes at the same instant mean nothing).
 * With no keyframe at `from`, the list does not change.
 */
export function moveKeyTime(keys: readonly Keyframe[], from: number, to: number): Keyframe[] {
  const i = keyIndexAt(keys, from)
  if (i < 0) return [...keys]
  const movido = { ...keys[i], t: Math.max(0, to) }
  return [...keys.filter((k, j) => j !== i && Math.abs(k.t - movido.t) > KEY_EPSILON), movido].sort(
    (a, b) => a.t - b.t,
  )
}

/** Like `moveKeyTime`, but keeps the original: it DUPLICATES `from`'s keyframe at `to`. */
export function copyKeyTime(keys: readonly Keyframe[], from: number, to: number): Keyframe[] {
  const i = keyIndexAt(keys, from)
  if (i < 0) return [...keys]
  const copia = { ...keys[i], t: Math.max(0, to) }
  if (Math.abs(copia.t - keys[i].t) <= KEY_EPSILON) return [...keys]
  return [...keys.filter((k) => Math.abs(k.t - copia.t) > KEY_EPSILON), copia].sort((a, b) => a.t - b.t)
}

/** The keyframe before or after `t` (for jumping from one to the next). */
export function neighbourKey(
  keys: readonly Keyframe[],
  t: number,
  dir: -1 | 1,
): Keyframe | null {
  if (dir < 0) {
    for (let i = keys.length - 1; i >= 0; i--) if (keys[i].t < t - KEY_EPSILON) return keys[i]
    return null
  }
  for (const k of keys) if (k.t > t + KEY_EPSILON) return k
  return null
}

/**
 * Writing a value into a control, at instant `t`.
 *
 * If the control is animated, a keyframe is recorded there (auto-key: moving an
 * animated control is animating it); if not, its base changes as always. It is
 * the rule every path that writes a value follows — slider, number, canvas drag,
 * handles — so that none of them stomps on the animation by accident.
 */
export function writeValue(p: ParamState, t: number, v: number): ParamState {
  if (p.kind !== 'number') return p
  if (p.keys && p.keys.length) return { ...p, keys: setKeyAt(p.keys, t, v) }
  return { ...p, base: v }
}

/**
 * Puts or removes a keyframe at `t` (the panel's diamond).
 *
 * The first one is created with the value the control has right now. When the
 * last one is removed, the control stops being animated and stays FIXED at the
 * value it had: with no animation to fall back on, what is on screen must not
 * jump.
 */
export function toggleKey(p: ParamState, t: number): ParamState {
  if (p.kind !== 'number') return p
  const keys = p.keys ?? []
  if (keyIndexAt(keys, t) >= 0) {
    const resto = removeKeyAt(keys, t)
    if (resto.length) return { ...p, keys: resto }
    const { keys: _fuera, ...fijo } = p
    return { ...fijo, base: valueAt(keys, t) }
  }
  return { ...p, keys: setKeyAt(keys, t, baseAt(p, t)) }
}

/** Completes a saved keyframe list: sorted, with no duplicates and no rubbish. */
export function normalizeKeys(raw: unknown): Keyframe[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const limpios = raw
    .filter(
      (k): k is Keyframe =>
        typeof k === 'object' &&
        k !== null &&
        Number.isFinite((k as Keyframe).t) &&
        Number.isFinite((k as Keyframe).v),
    )
    .map((k) => ({
      t: Math.max(0, k.t),
      v: k.v,
      ease: k.ease === 'hold' || k.ease === 'smooth' ? k.ease : ('linear' as const),
    }))
    .sort((a, b) => a.t - b.t)
  const unicos: Keyframe[] = []
  for (const k of limpios) {
    if (unicos.length && Math.abs(unicos[unicos.length - 1].t - k.t) <= KEY_EPSILON) continue
    unicos.push(k)
  }
  return unicos.length ? unicos : undefined
}

/**
 * Where «now» comes from when editing: the playhead.
 *
 * The store knows nothing about the audio engine (and must not: that is what
 * makes it testable with no browser), so whoever starts the application
 * registers the source here. Unregistered, it is 0.
 */
let fuenteCabeza: () => number = () => 0
export function setPlayheadSource(fn: () => number) {
  fuenteCabeza = fn
}
export function playhead(): number {
  return fuenteCabeza()
}
