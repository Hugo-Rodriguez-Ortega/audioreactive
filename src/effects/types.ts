import type { Filter, TextureSource } from 'pixi.js'
import {
  DEFAULT_MODULATION,
  DEFAULT_SHAPE,
  normalizeStops,
  type Band,
  type ParamState,
  type RampStop,
  type Shape,
} from '../store/tree'
import type { DepthAdjust } from '../store/depthAdjust'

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
/**
 * Categories in the effect picker, in the order they are shown.
 *
 * Redone on 2026-09-19 (item 3 of the plan): with four drawers, «Estilo» mixed
 * 22 effects that had nothing to do with each other (a bloom, a kaleidoscope
 * and some trails). Now each one answers «what does it do to the image». Only
 * the interface uses them: changing them touches neither projects nor
 * presets.
 */
export const CATEGORIES = [
  'Color',
  'Luz y sombra',
  'Desenfoque',
  'Distorsión',
  'Textura y señal',
  'Copias y simetría',
  'Tiempo y rastro',
  'Profundidad',
  'Grupo',
] as const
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
   * `'color'`, `'ramp'` and `'text'` all hide the modulation block. For a
   * colour that was a deliberate call back in phase 1 — what a colour
   * "following the kick" even MEANS has no good answer. Ramps inherit the same
   * reasoning, and both of them push the modulation onto the NUMERIC knobs
   * around them (mix, offset, contrast), which the engine has been able to
   * modulate since phase 1.
   *
   * A `'color'` is still a plain number — a packed `0xRRGGBB` — so it costs one
   * optional field and no schema change. `'ramp'` and `'text'` are the ones
   * that could not be faked that way: a LIST of colours and a string are not
   * numbers in disguise, and they are why `ParamState` became a discriminated
   * union in v10.
   */
  control?: 'color' | 'ramp' | 'text' | 'options' | 'font' | 'svgs' | 'weights' | 'links'
  /**
   * Labels for an `'options'` knob. The stored value is the INDEX.
   *
   * It is the same trick as the colour: a different control over a value that
   * is still a number, so it touches neither the document schema nor calls for
   * a migration. It is for the DISCRETE choices a slider cannot express —
   * «inside / centre / outside» is not a range, it is three cases, and with a
   * three-position slider you would have to explain which is which.
   */
  options?: string[]
  /** Starting stops for a `'ramp'` knob. Ignored by any other control. */
  defaultStops?: RampStop[]
  /** Starting string for a `'text'` knob. Ignored by any other control. */
  defaultText?: string
  /**
   * A `'text'` knob whose value may contain line breaks: the panel draws a
   * text AREA instead of a single-line field.
   *
   * The distinction is not cosmetic. A stamp knob (one character on a ball) and
   * the body of a text layer are the same kind of value but not the same act of
   * editing: pressing Enter in the first one should not insert anything.
   */
  multiline?: boolean
  /**
   * Where a numeric knob starts listening and how it responds, instead of the
   * defaults (the whole spectrum, follow). Only for knobs that must be born
   * tuned to something, like a trigger born on the kick.
   */
  initialMod?: { band: Band; shape: Partial<Shape> }
}

/**
 * Modulated NUMERIC values for the current frame, keyed by `ParamDef.key`.
 *
 * Non-numeric knobs are deliberately absent: widening this to a union would
 * force every one of the ~35 existing effects to narrow a type just to read a
 * slider. They arrive through `StaticParams` instead.
 */
export type ParamValues = Readonly<Record<string, number>>

/**
 * The knobs that are NOT numbers, and therefore never modulated: they are the
 * same on every frame of the render.
 *
 * They come as a separate argument rather than mixed into `ParamValues` so that
 * `apply(filter, values, ctx)` keeps compiling untouched — a function may
 * always ignore trailing parameters. Adding ramps and text to the model cost
 * the existing effects exactly zero edits.
 */
export interface StaticParams {
  /** Stops of a ramp knob, already ordered and never shorter than two. */
  ramp(key: string): RampStop[]
  /** Value of a text knob. */
  text(key: string): string
}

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
  /**
   * The layer's DEPTH map, in canvas space (0 = far, 1 = near), or `null` if
   * it has none yet (still computing, not a photo, or failed). Only effects
   * that declare `needsDepth` get it.
   */
  depth: TextureSource | null
  /**
   * The layer's depth-map adjustment (levels + invert), or `null` for the raw
   * map. Shared by every depth effect on the layer: it belongs to the map.
   */
  depthAdjust: DepthAdjust | null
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
  /** Reads the layer's depth map (see `engine/depth.ts`). */
  needsDepth?: boolean
  /** True when these values leave the picture untouched: the pass is skipped. */
  isNeutral?(values: ParamValues): boolean
  create(ctx: RenderContext): Filter
  /**
   * Called every frame with the already-modulated values. `statics` carries the
   * knobs that are not numbers; effects without any simply omit the parameter.
   */
  apply(
    filter: Filter,
    values: ParamValues,
    ctx: RenderContext,
    statics: StaticParams,
  ): void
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
 * Copies of the layer at PAST instants, accumulated per node.
 *
 * Not a filter and not a trail. A trail accumulates pixels already painted, so a
 * moving layer smears into a continuous blur; an echo shows the whole layer,
 * sharp, as it WAS one step ago, two steps ago — everything about it, not just
 * where it stood: its effects as they were modulated then, and the video frame
 * that was showing then.
 */
export interface EchoDelta {
  /** How many past copies to draw. 0 = no echo at all. */
  steps: number
  /** Seconds between one copy and the next. */
  spacing: number
  /** Opacity multiplier applied per step (0.5 = each copy half the previous). */
  decay: number
  /** Extra scale applied per step, compounding. The one ornament kept. */
  scale: number
  /** Draw the copies BEHIND the layer (0) or in front of it (1). */
  inFront: boolean
}

export interface EchoEffectDef extends EffectDefBase {
  kind: 'echo'
  applyEcho(values: ParamValues, delta: EchoDelta): void
}

/** Neutral echo: no copies. */
export const IDENTITY_ECHO = (): EchoDelta => ({
  steps: 0,
  spacing: 0.2,
  decay: 0.6,
  scale: 1,
  inFront: false,
})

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
 * How a control's samples over the song become events.
 *
 * `'integral'`: one event each time its running total reaches a whole number (a
 * control in «per second» gives that many). `'rise'`: one event each time it
 * crosses 0.5 upwards.
 */
export type GroupEventRule = 'integral' | 'rise'

/** A group effect's controls over the song (see `engine/groupHistory.ts`). */
export interface GroupPast {
  /** The events' instants, in order. */
  readonly events: ArrayLike<number>
  /** The value a control had at an instant. */
  at(key: string, t: number): number
  /** A control's running total up to an instant. */
  integral(key: string, t: number): number
}

/** One of the contents a group effect draws: a child, or one with its mask. */
export interface GroupChild {
  id: string
  /** Half the diagonal of what it shows, in stage pixels at its own size. */
  radius: number
  /** Where its middle is when it is not moved, from the stage's centre. */
  x: number
  y: number
}

export interface GroupContext {
  width: number
  height: number
  seed: number
  songTime: number
  past: GroupPast
  children: readonly GroupChild[]
}

/** One copy of a child, in stage pixels from the group's centre. */
export interface GroupCopy {
  /** Index into `GroupContext.children`. */
  child: number
  x: number
  y: number
  /** 1 = the size the child has on its own. */
  scaleX: number
  scaleY: number
  /** Radians. */
  rotation: number
  alpha: number
  /** Packed `0xRRGGBB` its colours are multiplied by. */
  tint?: number
}

/**
 * Decides WHERE a group's children are drawn, and how many times.
 *
 * The children stop being drawn on their own: each is painted to a texture and
 * what shows is the copies. One per group (see `fitGroupEffects`).
 */
export interface GroupEffectDef extends EffectDefBase {
  kind: 'group'
  /** The control that decides the events, and how, if the effect counts any. */
  events?: { param: string; rule: GroupEventRule }
  /** The other controls `place` reads from `past`. */
  past: string[]
  /** Seconds the effect has already been running at second 0. */
  lead?: number
  /**
   * It never asks for the same child twice. The children are then drawn as they
   * are, instead of copied from a texture: sharper, and it costs no memory.
   */
  single?: boolean
  /** The copies at this instant, from back to front. Pure: no state, no `Math.random()`. */
  place(values: ParamValues, ctx: GroupContext, statics: StaticParams): GroupCopy[]
}

/**
 * Leaves a node with the group effects it can have: none on a layer, and only
 * the first one on a group. Returns the SAME list if there is nothing to drop.
 */
export function fitGroupEffects<T extends { type: string }>(
  effects: T[],
  inGroup: boolean,
  isGroupEffect: (type: string) => boolean,
): T[] {
  const first = inGroup ? effects.find((e) => isGroupEffect(e.type)) : undefined
  return effects.some((e) => e !== first && isGroupEffect(e.type))
    ? effects.filter((e) => e === first || !isGroupEffect(e.type))
    : effects
}

/**
 * Five kinds. Scale, rotation and position used to be another one, but they
 * are a property of the node now (see `store/transform.ts`): reordering them in
 * the chain never changed anything, because they accumulate commutatively.
 * What is left in the chain is exactly what the order DOES affect — plus the
 * per-node accumulators (trail, time), whose order doesn't matter and whose
 * cards simply don't pretend otherwise.
 */
export type EffectDef =
  | FilterEffectDef
  | TrailEffectDef
  | TimeEffectDef
  | EchoEffectDef
  | GroupEffectDef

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

/**
 * A gradient knob: an ordered list of colour stops.
 *
 * Never modulated (see `RampParam`). Anything about a gradient that SHOULD
 * react to the music — how much of it is mixed in, where it starts, how hard
 * the contrast is — belongs in ordinary numeric knobs next to this one.
 */
export function rampParam(key: string, label: string, stops: RampStop[]): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    amount: 0,
    amountMax: 100,
    control: 'ramp',
    defaultStops: stops,
  }
}

/**
 * A discrete choice, stored as the INDEX of the chosen option.
 *
 * Not modulated: jumping between unrelated cases with the kick is not a knob,
 * it is a glitch. What belongs in a slider is a range; this is a decision.
 */
export function optionParam(
  key: string,
  label: string,
  options: string[],
  initial = 0,
): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: options.length - 1,
    step: 1,
    default: initial,
    amount: 0,
    amountMax: 100,
    control: 'options',
    options,
  }
}

/** A text knob — one or more characters, used as a stamp. Never modulated. */
export function textParam(
  key: string,
  label: string,
  initial: string,
  multiline = false,
): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    amount: 0,
    amountMax: 100,
    control: 'text',
    defaultText: initial,
    multiline,
  }
}

/**
 * Which project font an effect draws its characters with.
 *
 * Stored as a TEXT state holding the font id — the same `TextParam` that
 * already exists — so it costs no schema change and no migration. Only the
 * panel tells it apart: it draws the font picker instead of a text field.
 *
 * A text LAYER keeps its font outside `params` (`TextState.fontId`) because a
 * layer owns a font the way it owns an image. An effect has no such slot, and
 * the knob is the one place where a per-effect value already lives, is copied
 * with the effect and travels inside presets.
 */
export function fontParam(key: string, label: string, initialFontId: string): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    amount: 0,
    amountMax: 100,
    control: 'font',
    defaultText: initialFontId,
  }
}

/**
 * A list of imported SVGs that an effect stamps with (the Balls).
 *
 * Stored as a TEXT state holding a JSON list of cleaned SVG markups (see
 * `shapes/svgStamp.ts`), for the same reason as `fontParam`: no schema change,
 * no migration, and it is copied with the effect and travels inside presets.
 * The panel draws an import button and thumbnails instead of a text field.
 */
export function svgListParam(key: string, label: string): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    amount: 0,
    amountMax: 100,
    control: 'svgs',
    defaultText: '',
  }
}

/**
 * How often each of a group's children is picked, as `{ childId: weight }`.
 *
 * A TEXT state holding JSON, like `svgListParam`. A child that is not listed
 * weighs 1, so a group nobody has touched shares out evenly. The ids belong to
 * ONE group: `cloneNodes` translates them and a preset drops them.
 */
export function weightsParam(key: string, label: string): ParamDef {
  return {
    key,
    label,
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    amount: 0,
    amountMax: 100,
    control: 'weights',
    defaultText: '',
  }
}

/** Layers from outside the group the effect also uses, as a JSON list of ids. */
export function linksParam(key: string, label: string): ParamDef {
  return { ...weightsParam(key, label), control: 'links' }
}

/** Reads a `linksParam`. Whatever does not make sense is left out. */
export function decodeLinks(text: string): string[] {
  try {
    const raw: unknown = JSON.parse(text || '[]')
    return Array.isArray(raw) ? [...new Set(raw.filter((id) => typeof id === 'string'))] : []
  } catch {
    return []
  }
}

/** Reads a `weightsParam`. Whatever does not make sense is left out. */
export function decodeWeights(text: string): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(text || '{}')
    if (!raw || typeof raw !== 'object') return {}
    return Object.fromEntries(
      Object.entries(raw).filter(([, w]) => typeof w === 'number' && w >= 0 && Number.isFinite(w)),
    )
  } catch {
    return {}
  }
}

/** Knobs whose value is stored as a text, whatever the panel draws for them. */
const isTextControl = (p: ParamDef) =>
  p.control === 'text' || p.control === 'font' || p.control === 'svgs' || isIdsControl(p)

/** Knobs that name layers by id: a copy translates them and a preset drops them. */
export const isIdsControl = (p: ParamDef) => p.control === 'weights' || p.control === 'links'

/**
 * The starting state of ONE knob, according to the kind of value it declares.
 *
 * The single place that translates from the effect contract (`ParamDef`) to the
 * document model (`ParamState`). A new kind of knob is added here and in the
 * panel — not scattered across the store, the randomiser and the migrations.
 *
 * `inert` leaves the knob STATIC (zero sensitivity) instead of using its
 * recommended reaction. That is what to use when completing an effect that
 * already existed in a saved project: a knob born reacting to the audio would
 * change how an old project looks without anyone having touched it.
 */
export function defaultParamState(p: ParamDef, inert = false): ParamState {
  if (p.control === 'ramp') return { kind: 'ramp', stops: normalizeStops(p.defaultStops) }
  if (isTextControl(p)) {
    return { kind: 'text', value: p.defaultText ?? '' }
  }
  const mod = DEFAULT_MODULATION(inert ? 0 : p.amount)
  if (p.initialMod) {
    mod.band = { ...p.initialMod.band }
    mod.shape = { ...DEFAULT_SHAPE, ...p.initialMod.shape }
  }
  return { kind: 'number', base: p.default, mod }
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
