import type { Filter } from 'pixi.js'

/**
 * Contract every effect implements.
 *
 * Before this, adding an effect meant touching five places: the metadata table,
 * two `switch` statements in the engine bridge, and a hardcoded `if` chain
 * inside `VisualEngine.animate()` that knew effect names by heart
 * (`fx.type === 'scale'`, `'posX'`, `'trailZoom'`…). The engine now knows
 * nothing about individual effects: it reads this contract and calls back.
 *
 * An effect is a self-contained object: its metadata, its knobs, how it is
 * built and what it does with the modulated values for the current frame.
 */

/** Groups the "add effect" buttons in the right-hand panel. */
export const CATEGORIES = ['Color', 'Estilo', 'Distorsión', 'Tiempo'] as const
export type Category = (typeof CATEGORIES)[number]

/**
 * One knob of an effect.
 *
 * Every param is independently modulable: it has its own base value, its own
 * audio sensitivity, its own equaliser band and its own response shaping. That
 * is the whole point of the multi-param model — a glitch whose displacement
 * follows the kick while its slice count follows the hats.
 */
export interface ParamDef {
  /** Stable identifier. It is persisted, so renaming one needs a migration. */
  key: string
  label: string
  min: number
  max: number
  step: number
  /** Static value a freshly added effect starts with. */
  default: number
  /** Default audio sensitivity, as a percentage of the param's range. */
  amount: number
  /** Top of the sensitivity slider. Never below 100. */
  amountMax: number
  /**
   * Which control the panel draws. Omitted means the usual slider.
   *
   * `'color'` draws a colour well instead, and hides the whole modulation
   * block: what a colour follows the kick even MEANS is undecided, and it is a
   * decision worth taking on purpose (see the gradient map in the roadmap)
   * rather than by accident.
   *
   * The value is still a plain number — a packed `0xRRGGBB` — so nothing in the
   * document schema, the migrations or the store changes. That is the whole
   * point: a colour param today costs one optional field, not a new state shape
   * with its own persistence and migration story.
   */
  control?: 'color'
}

/** Modulated values for the current frame, keyed by `ParamDef.key`. */
export type ParamValues = Readonly<Record<string, number>>

/** What the canvas looks like right now — for effects anchored to its centre. */
export interface RenderContext {
  width: number
  height: number
  /**
   * Stable 0..1 seed derived from the effect id. Anything random must come from
   * here: `Math.random()` would make the same project render differently on
   * every load, and no visual regression test could exist.
   */
  seed: number
  /**
   * Seconds since the engine started, for effects that move on their own
   * (shockwaves, drifting waves). Still deterministic: in the offline render
   * the clock advances by a fixed step per frame, so the same project produces
   * the same file — which is what keeps the visual regression test possible.
   */
  time: number
  /**
   * Current song time in seconds — the same clock the LFOs run on.
   *
   * Prefer this over `time` for anything animated: it makes the effect a pure
   * function of the song instant, so the preview matches the export exactly,
   * a scrub relocates the animation, and exporting the same segment twice
   * produces the same file. The cost is honest and deliberate: with playback
   * paused the animation freezes, like everything else in the app. `time` is
   * for the few effects that must keep moving even in silence.
   */
  songTime: number
}

/** Trail settings accumulated by every `trail` effect on a node. */
export interface TrailDelta {
  /** `null` means the node has no trail at all. */
  seconds: number | null
  zoom: number
  spin: number
}

interface EffectDefBase {
  /** Stable identifier, persisted in the document. */
  type: string
  label: string
  category: Category
  params: ParamDef[]
}

/** A WebGL filter applied to the node's texture. */
export interface FilterEffectDef extends EffectDefBase {
  kind: 'filter'
  create(ctx: RenderContext): Filter
  /** Called every frame with the already-modulated values. */
  apply(filter: Filter, values: ParamValues, ctx: RenderContext): void
}

/** Feeds the accumulation buffer that produces trails. */
export interface TrailEffectDef extends EffectDefBase {
  kind: 'trail'
  applyTrail(values: ParamValues, delta: TrailDelta): void
}

/**
 * Playback-speed multiplier accumulated by every `time` effect on a node.
 *
 * Deliberately NOT a filter: it does not touch pixels, it changes WHICH frame
 * of the node's video is shown. Like trails, it accumulates per node and its
 * position in the chain means nothing — which is the honest shape for it.
 */
export interface TimeDelta {
  /** Playback speed multiplier. 1 = natural speed. */
  speed: number
}

/**
 * Changes the flow of time for the node's video.
 *
 * The engine consumes this in TWO places, and both matter: `applyTime` with the
 * LIVE modulated values sets the element's playbackRate (so playback is smooth
 * between corrections), while the same effect's CONFIG feeds the precomputed
 * time map that decides the expected position (so scrubbing and exporting stay
 * deterministic). If only the live path existed, the video's position would be
 * accumulated history and the export would not match the preview.
 */
export interface TimeEffectDef extends EffectDefBase {
  kind: 'time'
  applyTime(values: ParamValues, delta: TimeDelta): void
}

/**
 * Three kinds. Scale, rotation and position used to be a fourth one, but they
 * are a property of the node now (see `store/transform.ts`): reordering them in
 * the chain never changed anything, because they accumulate commutatively.
 * What is left in the chain is exactly what the order DOES affect — plus the
 * per-node accumulators (trail, time), whose order doesn't matter and whose
 * cards simply don't pretend otherwise.
 */
export type EffectDef = FilterEffectDef | TrailEffectDef | TimeEffectDef

/** Neutral starting point, before any effect contributes. */
export const IDENTITY_TRAIL = (): TrailDelta => ({
  seconds: null,
  zoom: 1,
  spin: 0,
})

/** Neutral time flow: the video plays at its natural speed. */
export const IDENTITY_TIME = (): TimeDelta => ({ speed: 1 })

/** Shorthand for the common case: a single knob covering the whole effect. */
export function param(
  key: string,
  label: string,
  spec: {
    min: number
    max: number
    step: number
    default: number
    amount?: number
    amountMax?: number
  },
): ParamDef {
  return {
    key,
    label,
    min: spec.min,
    max: spec.max,
    step: spec.step,
    default: spec.default,
    amount: spec.amount ?? 40,
    amountMax: spec.amountMax ?? 400,
  }
}

/**
 * A colour knob, stored as a packed `0xRRGGBB` number.
 *
 * It is never modulated (`amount: 0` and the panel hides the audio block), so
 * the value that reaches `apply()` is always exactly what was picked.
 */
export function colorParam(key: string, label: string, initial: number): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 0xffffff,
    step: 1,
    default: initial,
    amount: 0,
    amountMax: 100,
    control: 'color',
  }
}

/** Packed `0xRRGGBB` to the 0..1 components a shader wants. */
export function unpackRgb(packed: number): { r: number; g: number; b: number } {
  const n = Math.max(0, Math.min(0xffffff, Math.round(packed)))
  return {
    r: ((n >> 16) & 0xff) / 255,
    g: ((n >> 8) & 0xff) / 255,
    b: (n & 0xff) / 255,
  }
}
