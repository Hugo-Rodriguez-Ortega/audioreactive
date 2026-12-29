/**
 * The tree of layers and groups.
 *
 * A group is a layer that has children instead of an image: it is composed
 * apart and its effects apply to the already-mixed result, not to each child
 * separately. The array's order is the stack's: index 0 is drawn at the very
 * TOP.
 *
 * Only the types and the PURE operations over the tree live here; the store
 * uses them to build each new state without mutating the previous one.
 */

import type { DepthAdjust } from './depthAdjust'

/** The frequency range (Hz) used as a modulation source. */
export interface Band {
  low: number
  high: number
}

/**
 * How the effect responds to its band's raw signal.
 *
 * The analyser's energy is a jittery, shapeless value: following it as it comes
 * makes everything tremble alike and nothing "hit". This shapes it before
 * applying it to the param.
 */
export type ShapeMode = 'follow' | 'trigger'

export interface Shape {
  /**
   * 'follow' follows the amplitude (it undulates); 'trigger' fires on the beats
   * and falls. It is the difference between something breathing and something
   * hitting.
   */
  mode: ShapeMode
  gain: number // multiplies the raw energy before anything else (saturates at 1)
  attack: number // ms to rise towards a higher value (low = a sharp hit)
  release: number // ms to fall (high = a trail)
  curve: number // exponent: >1 mutes the quiet and lets the peaks hit
  threshold: number // 0..1; below it, signal = 0 (and the rest is rescaled)
}

export const DEFAULT_SHAPE: Shape = {
  mode: 'follow',
  gain: 1,
  attack: 20,
  release: 180,
  curve: 1.6,
  threshold: 0,
}

/**
 * Where a param's modulation comes from.
 *
 * A discriminated union: the control does not know where its signal comes from,
 * only how much it affects it. Downstream the path is the same for all of them
 * — `modulate(base, signal, amount, min, max)` — so adding a source touches
 * neither the effects nor the exporter. Phase 3 slots `{ kind: 'keyframes' }`
 * into the same gap, with no need to migrate the document again.
 *
 * ONLY the active source is stored: switching from sound to LFO takes the band
 * and the response with it. That is deliberate, and it is the same rule as with
 * opacity — two places holding the same thing end up disagreeing, and the day
 * one was edited without the other the project would look different depending on
 * where you looked. The panel remembers the previous one for the session.
 */
export type Modulation = AudioModulation | LfoModulation

export interface AudioModulation {
  kind: 'audio'
  /** Sensitivity as a % of the param's range (0 = static). */
  amount: number
  /** THIS param's own equaliser range. */
  band: Band
  /** Shaping applied to the signal before it is used. */
  shape: Shape
  /**
   * Which instrument of the song it listens to (2026-09-26). Absent means the
   * whole MIX, which is what every control did before stems existed — so an old
   * document means exactly what it meant, with no conversion. The band still
   * applies on top: «the drums, 40-120 Hz» is the kick alone.
   */
  stem?: AudioStem
}

/**
 * The instruments the separation gives (see `engine/stemModels.ts`, where the
 * same four strings are the model's names). Written out here so the document
 * does not depend on the engine.
 */
export const AUDIO_STEMS = ['drums', 'bass', 'vocals', 'other'] as const
export type AudioStem = (typeof AUDIO_STEMS)[number]
export const isAudioStem = (v: unknown): v is AudioStem =>
  typeof v === 'string' && (AUDIO_STEMS as readonly string[]).includes(v)

/**
 * The control is hooked to one of the project's LFOs.
 *
 * It stores a REFERENCE, not a copy of the settings: that is what makes two
 * layers hooked to the same LFO breathe in phase, and what makes changing the
 * division in one place move both. With an LFO inside each control you would
 * have to repeat the same numbers in every one and they would still drift apart
 * on their own.
 */
export interface LfoModulation {
  kind: 'lfo'
  /** Sensitivity as a % of the range, exactly as with the sound. */
  amount: number
  /** Which LFO of `doc.lfos` it hooks to. If it does not exist, the signal is 0. */
  lfoId: string
}

export const DEFAULT_MODULATION = (amount: number): AudioModulation => ({
  kind: 'audio',
  amount,
  band: { low: 20, high: 20000 },
  shape: { ...DEFAULT_SHAPE },
})

/**
 * The LFO's waveforms.
 *
 * `random` is a *sample & hold*: one random value per cycle, held until the
 * next. It is not drawn with `Math.random()` but from the LFO's id and the cycle
 * number, like the grain's seed: otherwise the same project would look different
 * on every load and no visual test would hold.
 *
 * `drift` is THAT SAME noise interpolated instead of held: the difference
 * between a control that lurches on the beat and one that wanders. They share a
 * seed on purpose, so switching between them keeps where the movement is and
 * only changes how it gets there.
 */
export const LFO_WAVES = [
  'sine',
  'triangle',
  'ramp',
  'saw',
  'square',
  'random',
  'drift',
  'custom',
] as const
export type LfoWave = (typeof LFO_WAVES)[number]

/**
 * One of the project's oscillators: it moves controls with nothing playing.
 *
 * The speed is stated in BARS per cycle (`division`), not in seconds: 1 is a
 * whole bar, 0.25 a quarter of one. That way the movement follows the song's
 * rhythm and doubling it is moving one step in the list, which is how you think
 * about this when putting something together with music.
 *
 * `sync: false` frees it from the tempo and `hz` takes over — for very slow
 * drifts or for tracks with no pulse, where quantising means nothing.
 */
export interface Lfo {
  id: string
  name: string
  wave: LfoWave
  sync: boolean
  /** Bars per cycle. Only with `sync: true`. */
  division: number
  /** Cycles per second. Only with `sync: false`. */
  hz: number
  /** Offset within the cycle, as a % (0..100): two identical LFOs, shifted. */
  phase: number
  /**
   * The HAND-DRAWN curve (`custom` wave, 2026-09-19): (phase, value) points
   * from 0 to 1, sorted by phase. It is periodic: after the last point it comes
   * back to the first one of the next cycle. Without the `custom` wave it is
   * ignored (and kept, in case you go back to it).
   */
  points?: LfoPoint[]
  /**
   * Bipolar: the signal runs from −1 to 1 and the control's value swings to
   * BOTH SIDES of its base. Unipolar (the default) runs from 0 to 1 and only
   * pushes one way, like the sound's signal.
   *
   * It is not an ornament: a sway from −5° to +5° is impossible to express
   * with a unipolar signal, and it is one of the most common movements.
   */
  bipolar: boolean
}

/** A point on the drawn curve: at phase `x` of the cycle it is worth `y` (both 0 to 1). */
export interface LfoPoint {
  x: number
  y: number
}

export const DEFAULT_LFO = (id: string, name: string): Lfo => ({
  id,
  name,
  wave: 'sine',
  sync: true,
  division: 1,
  hz: 0.5,
  phase: 0,
  bipolar: false,
})

/**
 * The song's beat. The detector proposes it when the audio loads and it can be
 * written over by hand: no detector is always right, and an LFO hanging off a
 * number you cannot correct is worse than no LFO at all.
 *
 * It is stored in the document (and not recomputed on the fly) for two reasons:
 * the offline render has to give EXACTLY the same result as the preview, and a
 * saved project cannot look different tomorrow because the detector changed its
 * mind.
 */
export interface Tempo {
  bpm: number
  /** Seconds to the first beat: where "the 1" falls. */
  offset: number
  /** Beats per bar. 4 = 4/4. */
  beatsPerBar: number
  /** The detector set it and nobody has touched it (so it can be proposed again). */
  detected: boolean
}

export const DEFAULT_TEMPO = (): Tempo => ({
  bpm: 120,
  offset: 0,
  beatsPerBar: 4,
  detected: false,
})

/**
 * ONE NUMERIC control's state: its static value and how the audio modulates it.
 *
 * Each param carries its own modulation, not one per effect: that is what lets a
 * glitch's displacement follow the kick while its slice count follows the
 * hats.
 */
export interface NumberParam {
  kind: 'number'
  base: number
  mod: Modulation
  /**
   * Keyframes on the base (item 9 of the plan). If there are any, they rule
   * over `base`, which stays as the value from when it was not animated. See
   * `store/keyframes`.
   */
  keys?: Keyframe[]
}

/** A keyframe: at second `t` of the song, the control is worth `v`. */
export interface Keyframe {
  t: number
  v: number
  /** How it travels to the NEXT one: straight, smooth, or holding until it. */
  ease: 'linear' | 'smooth' | 'hold'
}

/** A colour ramp's stop: where it falls (0..1) and what colour it is. */
export interface RampStop {
  at: number
  /** Packed `0xRRGGBB`, just like a colour control. */
  color: number
}

/**
 * A RAMP control's state: a sorted list of stops, with two as the minimum. It
 * is the first param that is not a number.
 *
 * **It has no modulation, and that is a decision, not an oversight.** What it
 * would mean for a COLOUR to follow the kick has no good answer: interpolate
 * towards what, from which. What is modulated is everything around the ramp —
 * the mix, the offset, the contrast — and those are ordinary numeric controls,
 * which we have known how to modulate since Phase 1. So "modulating a gradient"
 * needed nothing new in the model: it is done with numbers, as always.
 */
export interface RampParam {
  kind: 'ramp'
  stops: RampStop[]
}

/**
 * A TEXT control's state. It is not modulated either: it is what the Balls need
 * in order to stamp a character instead of a sphere.
 */
export interface TextParam {
  kind: 'text'
  value: string
}

/**
 * A control's state, whatever its type.
 *
 * It is a DISCRIMINATED union, like `Modulation`, and for the same reason: the
 * day a fourth type is needed (a drawn curve for the visual LFO editor) it comes
 * in through here with no need to migrate the document again. Up to v9 this was
 * plain `{ base, mod }` and anything that was not a number — a colour ramp, a
 * character — had nowhere to live.
 *
 * Phase 1's trick (a colour as `0xRRGGBB`, that is, a number in disguise) only
 * went so far: it works for ONE colour, not for a list of them nor for text.
 */
export type ParamState = NumberParam | RampParam | TextParam

/** Narrows to the controls the engine knows how to modulate. */
export const isNumberParam = (p: ParamState): p is NumberParam => p.kind === 'number'

/** Black and white: the ramp that reproduces the image in greyscale. */
export const DEFAULT_RAMP = (): RampStop[] => [
  { at: 0, color: 0x000000 },
  { at: 1, color: 0xffffff },
]

/**
 * Leaves a usable list of stops: sorted, clamped to 0..1 and with two as the
 * minimum.
 *
 * The model does it and not each consumer because a ramp with a single stop (or
 * out of order) is not an odd case to be tolerated: it is a division by zero
 * waiting in the interpolator, and it would show up the moment someone deleted
 * the second-to-last one or dragged a stop past another.
 */
export function normalizeStops(stops: readonly RampStop[] | undefined | null): RampStop[] {
  const limpio = (stops ?? [])
    .filter((s) => typeof s?.at === 'number' && typeof s?.color === 'number')
    .map((s) => ({
      at: Math.max(0, Math.min(1, s.at)),
      color: Math.max(0, Math.min(0xffffff, Math.round(s.color))),
    }))
    .sort((a, b) => a.at - b.at)
  if (limpio.length >= 2) return limpio
  // With fewer than two there is nothing to interpolate between. It is
  // completed with whichever ends are missing, keeping what was there.
  if (limpio.length === 1) {
    return limpio[0].at < 0.5
      ? [limpio[0], { at: 1, color: 0xffffff }]
      : [{ at: 0, color: 0x000000 }, limpio[0]]
  }
  return DEFAULT_RAMP()
}

/** One effect in the chain (data; the PixiJS filter lives in the engine). */
export interface EffectInstance {
  id: string
  type: string
  enabled: boolean
  /** State by param key (see `ParamDef.key` in the registry). */
  params: Record<string, ParamState>
  /** The effect's randomizer, or `null` if it is off. */
  random: EffectRandom | null
}

/**
 * An effect's randomizer (asked for by Hugo on 2026-09-18).
 *
 * Each numeric control of the effect gets its OWN random value each cycle, added
 * on top of whatever it already does with the sound or with its LFO. It lives on
 * the effect and not on each control because the intent is «do not let this
 * effect repeat itself», not configuring randomness control by control.
 *
 * Nothing drawn is stored: the randomness comes from a hash of the effect's id,
 * the control's key and the cycle number (the same one the `random` LFO uses),
 * so every time you pass the same bar you get the same thing, and the export
 * matches the preview.
 */
export interface EffectRandom {
  /** How many bars between changes. */
  division: number
  /** How far it strays, as a % of each control's range, to both sides. */
  amount: number
  /** It glides from one value to the next instead of jumping. */
  smooth: boolean
}

export const DEFAULT_EFFECT_RANDOM = (): EffectRandom => ({ division: 1, amount: 25, smooth: false })

/** A transform channel sitting still at its neutral value. */
const still = (base: number): NumberParam => ({
  kind: 'number',
  base,
  mod: DEFAULT_MODULATION(0),
})

/**
 * The neutral transform: the node centred, at natural size, unrotated and not
 * reacting to the audio. It is what a layer is born with.
 */
export const DEFAULT_TRANSFORM = (): LayerTransform => ({
  scale: still(1),
  rotation: still(0),
  x: still(0),
  y: still(0),
  stretchX: still(1),
  stretchY: still(1),
  opacity: still(100),
})

/** A deep copy of a transform (for duplicating or pasting nodes). */
export const cloneTransform = (t: LayerTransform): LayerTransform => {
  const copy = cloneParams(t as unknown as Record<string, ParamState>)
  return copy as unknown as LayerTransform
}

/** A deep copy of ONE control, whatever its type. */
export const cloneParam = (p: ParamState): ParamState => {
  if (p.kind === 'ramp') return { kind: 'ramp', stops: p.stops.map((s) => ({ ...s })) }
  if (p.kind === 'text') return { kind: 'text', value: p.value }
  return {
    kind: 'number',
    base: p.base,
    mod: cloneModulation(p.mod),
    ...(p.keys ? { keys: p.keys.map((k) => ({ ...k })) } : {}),
  }
}

/**
 * A deep copy of a modulation. Each source has its own innards: the sound's
 * carries nested objects (band and response) that have to be cloned separately,
 * the LFO's is flat because it only stores what it points at.
 */
export const cloneModulation = (mod: Modulation): Modulation =>
  mod.kind === 'lfo'
    ? { ...mod }
    : { ...mod, band: { ...mod.band }, shape: { ...mod.shape } }

/** A deep copy of the params: nothing shared between two effects. */
export const cloneParams = (
  params: Record<string, ParamState> | undefined | null,
): Record<string, ParamState> =>
  Object.fromEntries(
    Object.entries(params ?? {}).map(([key, p]) => [key, cloneParam(p)]),
  )

export const BLEND_MODES = ['normal', 'add', 'screen', 'multiply', 'overlay'] as const
export type BlendMode = (typeof BLEND_MODES)[number]

/** What about the mask node decides what shows: its transparency or its brightness. */
export const MASK_MODES = ['alpha', 'luma'] as const
export type MaskMode = (typeof MASK_MODES)[number]

/**
 * The node's placement on the stage: ITS spot, not an effect.
 *
 * This used to live as four effects ('scale', 'rotate', 'posX', 'posY'), which
 * forced you to add an effect just to move a layer — and it lied on top of
 * that, because in the effect list order matters and these four accumulated
 * commutatively: it made no difference where you put them.
 *
 * Each channel is a `NumberParam`, so it is still audio-reactive with all the
 * power of before (its own band and its own response per channel); what changes
 * is that it now exists ALWAYS, with its static value, without adding anything.
 *
 * They are typed as `NumberParam` and not as `ParamState` on purpose: a position
 * or an opacity is never going to be a colour ramp or a text, and declaring it
 * here saves the whole engine from having to check the type of something that
 * can only be a number.
 */
export interface LayerTransform {
  scale: NumberParam // uniform multiplier; 1 = natural size
  rotation: NumberParam // degrees
  x: NumberParam // % of the stage's width
  y: NumberParam // % of its height
  /**
   * Stretch/squash per axis, MULTIPLYING the uniform scale.
   *
   * They are kept apart from `scale` instead of splitting it in two on purpose:
   * the commonest gesture by far is "make the layer pulse with the kick", and
   * with two channels that would mean configuring the same reaction twice. This
   * way the common case stays a single control and squashing is still
   * available.
   */
  stretchX: NumberParam
  stretchY: NumberParam
  /**
   * Opacity, as a PERCENTAGE (0..100), not 0..1.
   *
   * It used to be a loose property of the node with its slider in the layers
   * panel, and there it was the ONLY part of the placement that could not react
   * to the audio: you could not make a layer flicker with the kick without
   * inventing an effect. Brought down here it gains its own band and response
   * like any other channel.
   *
   * It runs as a % — and not 0..1 as it used to be stored — because a channel's
   * controls are the same as an effect control's and they know nothing about
   * units: a 0..100 range reads itself, a 0..1 one would need the number
   * explained.
   */
  opacity: NumberParam
}

interface NodeBase {
  id: string
  name: string
  visible: boolean
  /** Cannot be grabbed or moved on the canvas. Absent = unlocked. */
  locked?: boolean
  blend: BlendMode
  /** Where and how it is placed. It is never `undefined` after migrating. */
  transform: LayerTransform
  effects: EffectInstance[]
  /**
   * If it is not `null`, this node is NOT drawn: it clips the one right below it
   * at its own level (which can be a whole group).
   */
  maskMode: MaskMode | null
  maskInvert: boolean
  /**
   * When it exists in the song, or `null` for all of it (item 8 of the plan,
   * 2026-09-19). Outside its span the node is not drawn: that way a layer
   * appears or disappears at a specific point of the track and hard cuts are
   * just that. On a group it cuts everything inside it.
   */
  span: NodeSpan | null
}

/**
 * The stretch of song a node exists for, in SONG SECONDS.
 *
 * In seconds and not in bars, unlike the video's sub-loop: a cut is placed where
 * something happens in the track, which need not fall on the bar, and if the BPM
 * is changed the cut must not move from that spot. Dragging it on the timeline
 * snaps it to the beat (with ⌥, free).
 */
export interface NodeSpan {
  start: number
  end: number
}

/**
 * The stretch of video that repeats: a loop INSIDE the audio's loop.
 *
 * The video has never had a clock of its own: its position is a function of song
 * time (`positiveMod(time − start, duration)`), and that is what makes it land
 * the same on every pass and makes the export match the preview. This does not
 * change the idea, only the range: instead of the whole clip, the stretch
 * repeats.
 *
 * Since the origin is still the audio loop's start, when the parent loop goes
 * back to the beginning so does the stretch — which is exactly the nesting we
 * are after.
 */
export interface VideoClip {
  /** The second of the video the stretch starts at. */
  start: number
  /**
   * The stretch's length, in `unit`'s unit.
   *
   * In BARS is where this becomes genuinely useful: «repeat these 2 bars» stays
   * nailed to the beat with no thousandths to tune, and it still fits if the BPM
   * is corrected afterwards. In seconds, for material that is not on a tempo.
   */
  length: number
  unit: 'seconds' | 'bars'
}

export const DEFAULT_CLIP = (): VideoClip => ({ start: 0, length: 2, unit: 'bars' })

/** The primitives a shape layer knows how to draw. */
export const SHAPE_KINDS = ['rect', 'ellipse', 'polygon', 'star', 'path', 'orb'] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

/**
 * A layer that is DRAWN instead of coming from a file.
 *
 * It is the first of its kind, and the difference from an effect is worth being
 * clear about: an effect transforms pixels that already exist, this one CREATES
 * them. That is why it is not one more entry in the effect registry but a kind
 * of layer.
 *
 * Its controls are `ParamState` like any other, so they inherit everything built
 * since Phase 1 for free: sensitivity, band, response, LFO and bar. A circle
 * pulsing with the kick costs nothing new once the layer exists.
 */
export interface ShapeState {
  kind: ShapeKind
  /** By `ParamDef` key from the shape registry (`src/shapes/`). */
  params: Record<string, ParamState>
  /**
   * A PATH's points (`kind: 'path'`), marked with the pen. As a % of the stage's
   * short side, with the layer's centre at the origin: the node's placement
   * moves, rotates and scales them like any other shape.
   */
  points?: PathPoint[]
}

/** A point on a path. */
export interface PathPoint {
  x: number
  y: number
  /**
   * The Bézier handles, RELATIVE to the point (2026-09-20).
   *
   * A point with neither is AUTOMATIC: its curve is worked out from its
   * neighbours and the shape's «Suavizado», which is how every path behaved
   * before handles existed and why an old project opens looking exactly the
   * same. As soon as one handle is dragged the point becomes MANUAL and stops
   * listening to that control — which is the only sane answer to «what does
   * Suavizado do to a point you have shaped by hand».
   *
   * They are stored relative and not absolute so that moving the point carries
   * its handles along without touching them.
   */
  hIn?: { x: number; y: number }
  hOut?: { x: number; y: number }
}

/**
 * A font the project uses.
 *
 * It lives in the DOCUMENT and not in a global application list, and that is the
 * decision that makes a project portable: the layer points at an id in this
 * list, and the list says whether the font travels inside the project or the
 * program brings it. With a global list, sending the project to somebody else
 * would show it in another typeface — or in none — depending on what that
 * machine had installed.
 */
export interface ProjectFont {
  /** Its id within the project. It is what the layer points at. */
  id: string
  /** What it is called for whoever uses it: «Inter», «Helvetica Neue». */
  label: string
  /** The weight axis's range, as `FontFace` wants it: '100 900'. */
  weight: string
  /**
   * Its bytes are stored in the project (IndexedDB, and inside the `.arproj`).
   * It is what happens with any font coming from outside — from the system or
   * from a file — and what guarantees the project looks the same on another
   * machine and that the export is reproducible.
   *
   * The factory ones are `false`: there is nowhere to copy them to, because they
   * travel inside the application itself.
   */
  embedded: boolean
  /** Which of the factory ones it is. Only when `embedded` is `false`. */
  bundledId?: string
}

/**
 * A TEXT layer: it is drawn, like a shape, but with a typeface.
 *
 * Its controls are `ParamState` like everything else's, so the size, the weight,
 * the letter spacing or the outline width react to the sound and to the LFOs
 * with nothing specific written. The content is a text control (`TextParam`),
 * which has existed since v10.
 *
 * The font is NOT a control, it is a reference to a project resource — like a
 * photo layer's image. That is why it lives here and not in `params`: a control
 * is modulated and copied with the layer, and a font is neither modulated nor
 * duplicated, it is shared.
 */
export interface TextState {
  /** Which entry of `doc.fonts` it points at. */
  fontId: string
  /** By `ParamDef` key from the text registry (`src/text/`). */
  params: Record<string, ParamState>
}

/**
 * A GRADIENT layer: its controls, and nothing else.
 *
 * Unlike a shape it has no «kind» outside `params`: the five styles (linear,
 * radial…) are a control (`type`), because switching between them with the beat
 * is something a gradient can do and a shape cannot. The colours are a
 * `RampParam` among the controls; everything else is numbers, and therefore
 * modulatable (see `src/gradient/`).
 */
export interface GradientState {
  /** By `ParamDef` key from the gradient registry (`src/gradient/`). */
  params: Record<string, ParamState>
}

/**
 * A CAMERA layer: which camera and whether it is mirrored.
 *
 * It has a field of its own, and not `imageUrl`/`imageName`, because there is no
 * file: when opening a project, layers with no saved file are left with those
 * two fields at `null`, and the camera would lose its name.
 */
export interface CameraState {
  /** The browser id it was chosen with. It changes between computers. */
  deviceId: string
  /** The camera's name («MacBook Pro Camera»): it is found again by it if the id changed. */
  label: string
  /** Seeing yourself as in a mirror, just as in FaceTime. */
  mirror: boolean
}

export interface Layer extends NodeBase {
  kind: 'layer'
  imageUrl: string | null
  imageName: string | null
  /**
   * A layer can be a photo, a video, a drawn shape, text, a gradient or a live
   * camera; the rest works the same — placement, effects, mask and blending
   * never find out.
   */
  mediaType: 'image' | 'video' | 'shape' | 'text' | 'gradient' | 'camera'
  /** The layer's camera, or `null` if it is not a camera layer. */
  camera: CameraState | null
  /**
   * The shape's controls, or `null` if the layer comes from a file.
   *
   * It has a field of its own and not a place inside `imageUrl` because there is
   * no file to point at: a shape is not loaded, it is drawn on every frame with
   * whatever values it gets.
   */
  shape: ShapeState | null
  /** The text's controls, or `null` if the layer is not a text layer. */
  text: TextState | null
  /** The gradient's controls, or `null` if the layer is not a gradient layer. */
  gradient: GradientState | null
  /**
   * The video's sub-loop. `null` = the whole clip repeats, as always.
   *
   * It is `null` and not a stretch covering the whole clip on purpose: the
   * video's duration is not known until the browser reads its metadata, so a
   * "complete" stretch would have to be invented when creating the layer and
   * corrected afterwards. `null` means "stay out of it", which needs to know
   * nothing.
   */
  clip: VideoClip | null
  /**
   * Out-and-back looping (A→B→A) instead of snapping back to the beginning.
   *
   * Asked for by Hugo on 2026-09-18: the normal loop's cut shows. It applies to
   * the whole video or to `clip`'s stretch, so it lives apart and not inside it.
   * It only makes sense on a video; on other layers it is ignored.
   */
  pingPong: boolean
  /**
   * The depth map's adjustments, or `null` for the map exactly as the model
   * produces it (see `store/depthAdjust.ts`). Every depth effect on the layer
   * shares them: they belong to the MAP, not to each effect.
   */
  depth: DepthAdjust | null
}

export interface Group extends NodeBase {
  kind: 'group'
  children: LayerNode[]
  collapsed: boolean
}

export type LayerNode = Layer | Group

export const isGroup = (node: LayerNode): node is Group => node.kind === 'group'

/**
 * Is any camera layer visible? A hidden layer, or one inside a hidden group,
 * does not count: it does not appear in what is exported.
 *
 * The export panel asks this: a live camera cannot be rewound, so with one in
 * view the only option is recording in real time.
 */
export function hasVisibleCamera(nodes: LayerNode[]): boolean {
  return nodes.some(
    (n) => n.visible && (isGroup(n) ? hasVisibleCamera(n.children) : n.mediaType === 'camera'),
  )
}

/**
 * Where a node lands when dropped onto another. Inside a group, top has to be
 * told from bottom: with opaque images, always entering at the top covers what
 * was there and it looks as if the layer below had stopped working.
 */
export type DropPosition = 'before' | 'after' | 'inside-top' | 'inside-bottom'

/** Finds a node at any level of the tree. */
export function findNode(nodes: LayerNode[], id: string): LayerNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    if (isGroup(node)) {
      const hit = findNode(node.children, id)
      if (hit) return hit
    }
  }
  return null
}

/**
 * The groups a node hangs from, outermost first.
 *
 * It is needed to translate a screen gesture into movement of the node: its
 * parents may be rotated or scaled, and then dragging «to the right» is not
 * adding to its X. Empty if the node is at the root or does not exist.
 */
export function ancestorsOf(nodes: LayerNode[], id: string): Group[] {
  const camino: Group[] = []
  const walk = (list: LayerNode[]): boolean => {
    for (const node of list) {
      if (node.id === id) return true
      if (isGroup(node)) {
        camino.push(node)
        if (walk(node.children)) return true
        camino.pop()
      }
    }
    return false
  }
  return walk(nodes) ? camino : []
}

/** Returns the tree with node `id` transformed by `fn` (immutable). */
export function mapNode(
  nodes: LayerNode[],
  id: string,
  fn: (node: LayerNode) => LayerNode,
): LayerNode[] {
  return nodes.map((node) => {
    if (node.id === id) return fn(node)
    if (isGroup(node)) return { ...node, children: mapNode(node.children, id, fn) }
    return node
  })
}

/**
 * Replaces a node with another IN PLACE.
 *
 * It is what grouping needs: inserting the group and then extracting the node
 * will not do, because the extractor removes every occurrence of that id —
 * including the copy just placed inside the group, which would end up empty.
 */
export function replaceNode(
  nodes: LayerNode[],
  id: string,
  replacement: LayerNode,
): LayerNode[] {
  return nodes.map((node) => {
    if (node.id === id) return replacement
    if (isGroup(node)) return { ...node, children: replaceNode(node.children, id, replacement) }
    return node
  })
}

/** Takes a node out of the tree and returns it separately. */
export function extractNode(
  nodes: LayerNode[],
  id: string,
): { nodes: LayerNode[]; removed: LayerNode | null } {
  let removed: LayerNode | null = null
  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const node of list) {
      if (node.id === id) {
        removed = node
        continue
      }
      out.push(isGroup(node) ? { ...node, children: walk(node.children) } : node)
    }
    return out
  }
  return { nodes: walk(nodes), removed }
}

/**
 * Takes SEVERAL nodes out of the tree at once, in document order.
 *
 * A node hanging from another one also being extracted is not touched
 * separately: it travels inside its parent (extracting it apart would duplicate
 * it). It is the piece behind moving, duplicating or deleting a multiple
 * selection in bulk.
 */
export function extractNodes(
  nodes: LayerNode[],
  ids: ReadonlySet<string>,
): { nodes: LayerNode[]; removed: LayerNode[] } {
  const removed: LayerNode[] = []
  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const node of list) {
      if (ids.has(node.id)) {
        removed.push(node)
        continue
      }
      out.push(isGroup(node) ? { ...node, children: walk(node.children) } : node)
    }
    return out
  }
  return { nodes: walk(nodes), removed }
}

/** Inserts `node` next to (or inside) `targetId`. With no target, at the start. */
export function insertNode(
  nodes: LayerNode[],
  node: LayerNode,
  targetId: string | null,
  position: DropPosition,
): LayerNode[] {
  return insertNodes(nodes, [node], targetId, position)
}

/**
 * Inserts a BLOCK of nodes next to (or inside) `targetId`, keeping their
 * relative order. With no target, at the top of the stack.
 */
export function insertNodes(
  nodes: LayerNode[],
  block: LayerNode[],
  targetId: string | null,
  position: DropPosition,
): LayerNode[] {
  if (!targetId) return [...block, ...nodes]

  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const current of list) {
      if (current.id === targetId) {
        if (position.startsWith('inside') && isGroup(current)) {
          const children =
            position === 'inside-top'
              ? [...block, ...current.children]
              : [...current.children, ...block]
          out.push({ ...current, children, collapsed: false })
          continue
        }
        if (position === 'before') out.push(...block, current)
        else out.push(current, ...block)
        continue
      }
      out.push(isGroup(current) ? { ...current, children: walk(current.children) } : current)
    }
    return out
  }
  return walk(nodes)
}

/**
 * The "effective" selection: the given ids minus those hanging from another
 * given id. Every bulk operation (move, group, duplicate, delete) works on this:
 * the child of a selected group travels with its group, not separately.
 */
export function topLevelIds(nodes: LayerNode[], ids: ReadonlySet<string>): string[] {
  const out: string[] = []
  const walk = (list: LayerNode[], underPicked: boolean) => {
    for (const node of list) {
      const picked = !underPicked && ids.has(node.id)
      if (picked) out.push(node.id)
      if (isGroup(node)) walk(node.children, underPicked || picked)
    }
  }
  walk(nodes, false)
  return out // in document order (the stack from top to bottom)
}

/**
 * Puts the selected nodes into a new group, placed where the FIRST of them was
 * (the highest in the stack). The selected ones keep their relative document
 * order even if they came from different levels.
 */
export function groupNodes(
  nodes: LayerNode[],
  ids: ReadonlySet<string>,
  makeGroup: (children: LayerNode[]) => Group,
): { nodes: LayerNode[]; group: Group | null } {
  const picked = topLevelIds(nodes, ids)
  if (picked.length === 0) return { nodes, group: null }
  const first = picked[0]
  const pickedSet = new Set(picked)

  // Collect the nodes in document order and take them out of the tree; the
  // first one's gap is marked with a sentinel that is later replaced by the
  // group.
  const children: LayerNode[] = []
  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const node of list) {
      if (pickedSet.has(node.id)) {
        children.push(node)
        if (node.id === first) out.push(node) // sentinel: replaced below
        continue
      }
      out.push(isGroup(node) ? { ...node, children: walk(node.children) } : node)
    }
    return out
  }
  const pruned = walk(nodes)
  const group = makeGroup(children)
  return { nodes: replaceNode(pruned, first, group), group }
}

/**
 * Does `maybeDescendantId` hang from `nodeId`? Moving a group inside itself (or
 * inside one of its children) would tear that branch off the tree forever.
 */
export function isDescendant(
  nodes: LayerNode[],
  nodeId: string,
  maybeDescendantId: string,
): boolean {
  const node = findNode(nodes, nodeId)
  if (!node || !isGroup(node)) return false
  return findNode(node.children, maybeDescendantId) !== null
}

/** Every layer (leaf) in the tree, in stack order. */
export function allLayers(nodes: LayerNode[]): Layer[] {
  return nodes.flatMap((node) => (isGroup(node) ? allLayers(node.children) : [node]))
}

/** Every node in the tree, with no hierarchy (for quick sweeps). */
/**
 * A fingerprint of the tree's STRUCTURE: everything except the controls'
 * values.
 *
 * The engine only needs to reconcile — creating and destroying containers,
 * loading media, rebuilding filter chains, repositioning masks — when the shape
 * of the montage changes. Moving a slider does not change the shape: it changes
 * a number `animate` already reads from the store on every frame. But since
 * dragging produces a new `layers` ~60 times a second, the whole reconciliation
 * fired at that rate, walking the tree and allocating `Set`s along the way.
 *
 * **It is built by REMOVING, not by listing.** Enumerating by hand the fields
 * the reconciliation looks at would be correct today and a trap tomorrow: the
 * day a node gained a new field and nobody thought to add it here, the engine
 * would stop hearing about that change and the bug would be invisible — the
 * layer simply would not update — and extremely hard to attribute. By removing
 * `params` and `transform`, any future field comes in on its own. At worst it
 * reconciles too much, which is the good side to be wrong on.
 */
// `points` (a path's) are left out too: the engine reads them every frame when
// drawing the shape, and dragging a point must not reconcile the whole tree.
const SIN_ESTRUCTURA = new Set(['params', 'transform', 'points'])
// Only the last tree: keyed by tree, the undo history kept 80 of these alive.
let lastKey: { nodes: LayerNode[]; key: string } | null = null
export function structuralKey(nodes: LayerNode[]): string {
  // Used as a store selector: it runs on every change of anything.
  if (lastKey?.nodes !== nodes) {
    const key = JSON.stringify(nodes, (clave, valor) => (SIN_ESTRUCTURA.has(clave) ? 0 : valor))
    lastKey = { nodes, key }
  }
  return lastKey.key
}

/**
 * The next free name in the series: «Capa 1», «Capa 2»…
 *
 * It goes by the HIGHEST already used and not by the number of nodes: by
 * counting, deleting «Capa 2» out of three and adding another would give a
 * second «Capa 3», and two layers with the same name in the panel is exactly
 * what a name is for avoiding.
 *
 * A name set by hand stops counting, so its number becomes free again: renaming
 * «Capa 3» and adding another gives «Capa 3» once more. It is not an oversight
 * — what a name has to guarantee is that there are no TWO alike in the panel,
 * and that holds. A counter that never reused anything would have to be stored
 * in the document, with its field and its migration, to avoid something that
 * bothers nobody.
 */
export function siguienteNombre(nodes: LayerNode[], prefijo: string): string {
  const patron = new RegExp(`^${prefijo} (\\d+)$`)
  let alto = 0
  for (const node of allNodes(nodes)) {
    const m = patron.exec(node.name)
    if (m) alto = Math.max(alto, Number(m[1]))
  }
  return `${prefijo} ${alto + 1}`
}

export function allNodes(nodes: LayerNode[]): LayerNode[] {
  return nodes.flatMap((node) => (isGroup(node) ? [node, ...allNodes(node.children)] : [node]))
}

/** One row of the layers panel: the node and the depth it is drawn at. */
export interface FlatRow {
  node: LayerNode
  depth: number
}

/** A flat list with depth, for painting the panel with indentation. */
export function flatten(nodes: LayerNode[], depth = 0): FlatRow[] {
  return nodes.flatMap((node) => {
    const row: FlatRow = { node, depth }
    if (isGroup(node) && !node.collapsed) return [row, ...flatten(node.children, depth + 1)]
    return [row]
  })
}

/**
 * Which node dropping BELOW row `index` really points at, given the indentation
 * (`level`) the cursor has reached.
 *
 * It exists to settle the one ambiguity of dragging in a tree: dropping after a
 * group's LAST row. The gap between that row and the next is a single point on
 * screen, but it stands for several different places in the tree — inside the
 * group, inside the grandparent, or already at the root — and without being able
 * to choose between them a layer cannot be dragged OUT of its group: every
 * destination in that list falls back inside.
 *
 * It is settled by the HORIZONTAL position, as in any tree with dragging: the
 * indentation you drop at picks the level, and the target becomes the ANCESTOR
 * living at that level. By returning the ancestor, the panel paints the guide on
 * its row — less indented — and the chosen level shows without drawing anything
 * else.
 *
 * `level` is clamped to the possible range: you cannot drop deeper than the row
 * you come from, nor shallower than the row below (below it, it rules, not this
 * gap).
 *
 * It only acts DOWNWARDS: dropping ON a row is never ambiguous, because that
 * insertion point is the same gap as the one below the previous row, and there
 * it is already settled by this very calculation.
 */
export function resolveDropLevel(rows: FlatRow[], index: number, level: number): string {
  const row = rows[index]
  const dentro = row.depth
  // With no row below, the gap reaches the root.
  const fuera = rows[index + 1]?.depth ?? 0
  if (fuera >= dentro) return row.node.id // there is nothing to choose

  const objetivo = Math.min(dentro, Math.max(fuera, level))
  if (objetivo === dentro) return row.node.id

  // The ancestor at that depth is the last earlier row that has it: `flatten`
  // emits each group right before its children.
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].depth === objetivo) return rows[i].node.id
  }
  return row.node.id
}

/**
 * The ROOT's last row, which is what dropping in the empty gap at the end of
 * the list points at. It is the single group's emergency exit: if all there is
 * in the stack is one group, its children have no sibling row to drop on and
 * without this they could never get out.
 */
export function lastRootId(nodes: LayerNode[]): string | null {
  return nodes.length ? nodes[nodes.length - 1].id : null
}
