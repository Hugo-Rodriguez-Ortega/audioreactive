/**
 * Migrations for the saved document.
 *
 * A saved project outlives changes to the code, so the document carries a
 * version number and here lives the chain that raises it from ANY earlier
 * version to the current one.
 *
 * The rule: **one entry in `MIGRATIONS` per version step**, taking the document
 * exactly as it was and returning the next version's. A published migration is
 * never edited — the next one is added.
 *
 * IMPORTANT RULE: a migration may NOT read the effect registry nor any constant
 * from today's code. It is a HISTORICAL document: it describes how the world was
 * back then. If it looked at today's registry, changing an effect tomorrow would
 * break yesterday's migration. That is why the tables below are written by hand
 * and stay frozen forever.
 */

import { normalizeSpan } from './nodeSpan'
import { normalizeKeys } from './keyframes'
import { normalizeDepthAdjust } from './depthAdjust'
import {
  type CameraState,
  DEFAULT_LFO,
  DEFAULT_SHAPE,
  DEFAULT_TEMPO,
  type EffectRandom,
  LFO_WAVES,
  type LayerNode,
  type LayerTransform,
  type Lfo,
  type LfoPoint,
  type Modulation,
  normalizeStops,
  type NumberParam,
  type ProjectFont,
  type ShapeState,
  type ParamState,
  type RampStop,
  type Tempo,
  type TextState,
  type GradientState,
  isAudioStem,
  type VideoClip,
} from './tree'
import { normalizeGuides } from './guides'

/** The version this build writes. ALWAYS raise it when the doc's shape changes. */
export const DOC_VERSION = 24

/** A half-migrated document: it does not meet the `SavedDoc` contract yet. */
type AnyDoc = Record<string, unknown>

/**
 * The param key each effect had in version 1, when an effect was exactly ONE
 * control.
 *
 * FROZEN: it describes the world as it was in v1. Even if a param is renamed in
 * the registry tomorrow, this map is not touched — a v2 → v3 migration is added
 * to do the renaming.
 */
const V1_PARAM_KEY: Record<string, string> = {
  brightness: 'brightness',
  contrast: 'contrast',
  saturation: 'saturation',
  threshold: 'cut',
  keyWhite: 'amount',
  keyBlack: 'amount',
  pixelate: 'size',
  noise: 'amount',
  edges: 'strength',
  dot: 'grain',
  blur: 'strength',
  glitch: 'offset',
  rgbSplit: 'offset',
  twist: 'angle',
  zoomBlur: 'strength',
  scale: 'scale',
  rotate: 'angle',
  posX: 'offset',
  posY: 'offset',
  trail: 'seconds',
  trailZoom: 'zoom',
  trailSpin: 'spin',
}

/**
 * An effect as v1 saved it: a single control per effect, with the modulation
 * hanging off the effect and not off the param.
 */
interface V1Effect {
  id: string
  type: string
  enabled?: boolean
  base?: number
  amount?: number
  band?: { low?: number; high?: number }
  shape?: Record<string, unknown>
}

/**
 * Fills in the fields older versions did not carry.
 *
 * It is still the store's net when hydrating (an `.arproj` from another machine
 * can arrive with anything), as well as being the body of the 0 → 1 migration.
 *
 * CAREFUL: effects of an unknown type are NOT thrown away. If the file comes
 * from a newer version, deleting them would silently destroy the user's work;
 * the engine already ignores them and the panel shows them as "unrecognised".
 */
export function normalizeNodes(nodes: LayerNode[]): LayerNode[] {
  return nodes.map((node): LayerNode => {
    const effects = (node.effects ?? []).map((e) => ({
      ...e,
      enabled: e.enabled ?? true,
      params: normalizeParams(e.params),
      random: normalizeEffectRandom(e.random),
    }))
    const maskMode = node.maskMode ?? null
    const maskInvert = node.maskInvert ?? false
    const span = normalizeSpan(node.span)
    const transform = normalizeTransform(node.transform)
    if (node.kind === 'group') {
      return {
        ...node,
        effects,
        transform,
        maskMode,
        maskInvert,
        span,
        children: normalizeNodes(node.children ?? []),
      }
    }
    return {
      ...node,
      kind: 'layer',
      effects,
      transform,
      maskMode,
      maskInvert,
      span,
      // Sessions from before video do not carry `mediaType`.
      mediaType: node.mediaType ?? 'image',
      shape: normalizeShape(node.shape, node.mediaType),
      text: normalizeText(node.text, node.mediaType),
      gradient: normalizeGradient(node.gradient, node.mediaType),
      camera: normalizeCamera(node.camera, node.mediaType),
      clip: normalizeClip(node.clip),
      pingPong: node.pingPong === true,
      depth: normalizeDepthAdjust(node.depth),
    }
  })
}

/**
 * Completes a modulation however it arrives.
 *
 * It respects the SOURCE: a control hooked to an LFO cannot be flattened to
 * `kind: 'audio'` on load, because then opening a saved project would leave it
 * still and the user would see their montage broken with no warning. What it
 * does do is sanitise each source with its own fields.
 */
function normalizeMod(raw: unknown): Modulation {
  const mod = (raw ?? {}) as Record<string, unknown>
  const amount = typeof mod.amount === 'number' ? mod.amount : 0

  if (mod.kind === 'lfo') {
    return {
      kind: 'lfo',
      amount,
      // An empty id is a hook to nowhere: the engine reads it as signal 0 and
      // the panel shows it so it can be reassigned.
      lfoId: typeof mod.lfoId === 'string' ? mod.lfoId : '',
    }
  }

  const band = (mod.band ?? {}) as Record<string, unknown>
  return {
    kind: 'audio',
    amount,
    band: {
      low: typeof band.low === 'number' ? band.low : 20,
      high: typeof band.high === 'number' ? band.high : 20000,
    },
    // Without a complete `shape` the signal shaping would give NaN.
    shape: { ...DEFAULT_SHAPE, ...(mod.shape as object) },
    // Only a stem this build knows survives; anything else is the mix, which
    // is what the control would have listened to before stems existed.
    ...(isAudioStem(mod.stem) ? { stem: mod.stem } : {}),
  }
}

/**
 * Completes the node's placement. An `.arproj` from another machine can arrive
 * without it or with loose channels; the engine cannot compute with
 * `undefined`.
 */
function normalizeTransform(raw: unknown): LayerTransform {
  const t = (raw ?? {}) as Record<string, unknown>
  const canal = (key: string, neutro: number): NumberParam => {
    const p = (t[key] ?? {}) as Record<string, unknown>
    const keys = normalizeKeys(p.keys)
    return {
      kind: 'number',
      base: typeof p.base === 'number' ? p.base : neutro,
      mod: normalizeMod(p.mod),
      ...(keys ? { keys } : {}),
    }
  }
  return {
    scale: canal('scale', 1),
    rotation: canal('rotation', 0),
    x: canal('x', 0),
    y: canal('y', 0),
    stretchX: canal('stretchX', 1),
    stretchY: canal('stretchY', 1),
    opacity: canal('opacity', 100),
  }
}

/**
 * Completes ONE control so the engine never computes with `undefined`.
 *
 * The type is decided BY LOOKING AT THE DATA, not at the effect registry: a
 * migration consulting today's registry would break the day an effect changed a
 * control's type, and that is the rule `V1_PARAM_KEY` already rests on. With no
 * discriminant — everything saved up to v9 — it is a number, which is all that
 * existed.
 */
function normalizeParam(raw: unknown): ParamState {
  const p = (raw ?? {}) as Record<string, unknown>
  if (p.kind === 'ramp') return { kind: 'ramp', stops: normalizeStops(p.stops as RampStop[]) }
  if (p.kind === 'text') {
    return { kind: 'text', value: typeof p.value === 'string' ? p.value : '' }
  }
  const keys = normalizeKeys(p.keys)
  return {
    kind: 'number',
    base: typeof p.base === 'number' ? p.base : 0,
    mod: normalizeMod(p.mod),
    ...(keys ? { keys } : {}),
  }
}

/**
 * Completes a drawn layer's shape.
 *
 * The two fields have to agree: a layer claiming to be a shape but arriving with
 * no `shape` could not be drawn, and one carrying `shape` without saying so
 * would never be drawn. It is settled by looking at `mediaType`, which is the
 * field in charge, and whatever is surplus is discarded instead of guessing.
 *
 * The shape registry is NOT consulted: a migration cannot read today's code (the
 * same rule as `V1_PARAM_KEY`). Any missing controls are completed by
 * `withRegistryDefaults` when hydrating, which can.
 */
function normalizeShape(raw: unknown, mediaType: unknown): ShapeState | null {
  if (mediaType !== 'shape') return null
  const s = (raw ?? {}) as Record<string, unknown>
  const kind = typeof s.kind === 'string' ? s.kind : 'rect'
  const params: Record<string, ParamState> = {}
  for (const [key, p] of Object.entries((s.params ?? {}) as Record<string, unknown>)) {
    params[key] = normalizeParam(p)
  }
  // Only a path has points; cleaned up, with nothing that is not a number. The
  // Bézier handles are kept when they are there and dropped when they are not,
  // which is the difference between an automatic point and one shaped by hand:
  // copying the point as `{x, y}` and nothing else — which is what this did
  // until 2026-09-20 — wiped every handle on the next load.
  const tirador = (h: unknown) => {
    const v = h as { x?: unknown; y?: unknown } | null | undefined
    return v && Number.isFinite(v.x) && Number.isFinite(v.y)
      ? { x: v.x as number, y: v.y as number }
      : undefined
  }
  const points = Array.isArray(s.points)
    ? (s.points as Record<string, unknown>[])
        .filter((p) => p && Number.isFinite(p.x as number) && Number.isFinite(p.y as number))
        .map((p) => {
          const hIn = tirador(p.hIn)
          const hOut = tirador(p.hOut)
          return {
            x: p.x as number,
            y: p.y as number,
            ...(hIn ? { hIn } : {}),
            ...(hOut ? { hOut } : {}),
          }
        })
    : undefined
  return {
    kind: kind as ShapeState['kind'],
    params,
    ...(kind === 'path' ? { points: points ?? [] } : {}),
  }
}

/**
 * Completes a written layer's text. Same deal as `normalizeShape`: the two
 * fields have to agree, `mediaType` is in charge and whatever is surplus is
 * discarded.
 */
function normalizeText(raw: unknown, mediaType: unknown): TextState | null {
  if (mediaType !== 'text') return null
  const t = (raw ?? {}) as Record<string, unknown>
  const params: Record<string, ParamState> = {}
  for (const [key, p] of Object.entries((t.params ?? {}) as Record<string, unknown>)) {
    params[key] = normalizeParam(p)
  }
  // An empty `fontId` is a layer pointing at no font: it is drawn with the
  // fallback and the panel lets you choose. Inventing one here would be writing
  // something into the document that the user did not choose.
  return { fontId: typeof t.fontId === 'string' ? t.fontId : '', params }
}

/**
 * Completes a gradient layer's controls. Same deal as `normalizeShape`:
 * `mediaType` is in charge and whatever does not agree is discarded. Missing
 * controls are completed by `withRegistryDefaults` when hydrating.
 */
function normalizeGradient(raw: unknown, mediaType: unknown): GradientState | null {
  if (mediaType !== 'gradient') return null
  const g = (raw ?? {}) as Record<string, unknown>
  const params: Record<string, ParamState> = {}
  for (const [key, p] of Object.entries((g.params ?? {}) as Record<string, unknown>)) {
    params[key] = normalizeParam(p)
  }
  return { params }
}

/**
 * Completes a camera layer's camera. Same deal as `normalizeShape`: `mediaType`
 * is in charge and whatever does not agree is discarded.
 *
 * A camera with no id and no name is not an error: the engine shows the
 * placeholder and the panel lets you choose another. Inventing one here would be
 * writing a camera nobody chose into the document.
 */
function normalizeCamera(raw: unknown, mediaType: unknown): CameraState | null {
  if (mediaType !== 'camera') return null
  const c = (raw ?? {}) as Record<string, unknown>
  return {
    deviceId: typeof c.deviceId === 'string' ? c.deviceId : '',
    label: typeof c.label === 'string' ? c.label : '',
    // With no value, mirrored: that is how every new camera is born.
    mirror: typeof c.mirror === 'boolean' ? c.mirror : true,
  }
}

/**
 * Completes the project's font list.
 *
 * It filters rather than fills: an entry with no id, or with no idea whether it
 * is embedded, is not an incomplete font, it is an entry no layer can use and
 * that would raise an error per frame when loading. Layers pointing at it fall
 * back to the fallback font, which is visible and fixed by choosing another.
 */
export function normalizeFonts(raw: unknown): ProjectFont[] {
  const lista = Array.isArray(raw) ? raw : []
  return lista
    .filter((f): f is Record<string, unknown> => typeof f === 'object' && f !== null)
    .filter((f) => typeof f.id === 'string' && f.id.length > 0)
    .map((f): ProjectFont => ({
      id: f.id as string,
      label: typeof f.label === 'string' ? f.label : (f.id as string),
      weight: typeof f.weight === 'string' ? f.weight : '400',
      embedded: f.embedded === true,
      ...(typeof f.bundledId === 'string' ? { bundledId: f.bundledId } : {}),
    }))
}

/** Completes every param so the engine never computes with `undefined`. */
function normalizeParams(
  params: LayerNode['effects'][number]['params'] | undefined,
): LayerNode['effects'][number]['params'] {
  const out: LayerNode['effects'][number]['params'] = {}
  for (const [key, p] of Object.entries(params ?? {})) out[key] = normalizeParam(p)
  return out
}

/**
 * Completes the saved video stretch.
 *
 * `null` (the whole clip) is the answer to anything that does not add up: a
 * stretch with impossible numbers would leave the video black, and keeping the
 * usual behaviour is better than that. Clamping against the clip's real duration
 * is NOT done here — the duration is not known until the browser reads the
 * metadata, so that is `clipRange`'s business.
 */
function normalizeClip(raw: unknown): VideoClip | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Record<string, unknown>
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback
  const length = num(c.length, 2)
  if (length <= 0) return null
  return {
    start: Math.max(0, num(c.start, 0)),
    length,
    unit: c.unit === 'seconds' ? 'seconds' : 'bars',
  }
}

/**
 * Completes the saved song beat.
 *
 * The limits are not decorative: a BPM of 0 or below would make the LFO's period
 * infinite or negative and all the modulation would come out NaN, which in
 * PixiJS turns into a layer that disappears without saying why.
 */
export function normalizeTempo(raw: unknown): Tempo {
  const t = (raw ?? {}) as Record<string, unknown>
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback
  const base = DEFAULT_TEMPO()
  return {
    bpm: Math.max(20, Math.min(400, num(t.bpm, base.bpm))),
    offset: Math.max(0, num(t.offset, base.offset)),
    beatsPerBar: Math.max(1, Math.min(16, Math.round(num(t.beatsPerBar, base.beatsPerBar)))),
    detected: t.detected === true,
  }
}

/**
 * Completes the project's LFO list.
 *
 * It always returns at least one: an empty list would force the interface to
 * have one more state ("there is no LFO yet") and the user to create one before
 * being able to try anything. An LFO nobody uses does nothing and costs
 * nothing.
 */
export function normalizeLfos(raw: unknown): Lfo[] {
  const lista = Array.isArray(raw) ? raw : []
  const out = lista
    .filter((l): l is Record<string, unknown> => typeof l === 'object' && l !== null)
    .map((l, i): Lfo => {
      const base = DEFAULT_LFO(typeof l.id === 'string' ? l.id : `lfo${i + 1}`, `LFO ${i + 1}`)
      const num = (v: unknown, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? v : fallback
      return {
        id: base.id,
        name: typeof l.name === 'string' ? l.name : base.name,
        wave: LFO_WAVES.includes(l.wave as Lfo['wave']) ? (l.wave as Lfo['wave']) : base.wave,
        sync: l.sync !== false,
        division: Math.max(1 / 64, Math.min(64, num(l.division, base.division))),
        hz: Math.max(0.01, Math.min(40, num(l.hz, base.hz))),
        phase: Math.max(0, Math.min(100, num(l.phase, base.phase))),
        bipolar: l.bipolar === true,
        ...(normalizePoints(l.points) ? { points: normalizePoints(l.points) } : {}),
      }
    })
  return out.length ? out : [DEFAULT_LFO('lfo1', 'LFO 1')]
}

/**
 * The migration chain. The index is the STARTING version: `MIGRATIONS[0]` turns
 * a version 0 document into a version 1 one.
 */
const MIGRATIONS: Array<(doc: AnyDoc) => AnyDoc> = [
  // 0 → 1: before this the document was not versioned and nodes could arrive
  // with no `kind`, no `shape`, no `maskMode`/`maskInvert` or no `mediaType`
  // (all of it filled in on the fly on every load). Here it is written down.
  (doc) => ({ ...doc, layers: fillV0Nodes((doc.layers ?? []) as AnyDoc[]) }),

  // 1 → 2: an effect goes from having ONE control to having several, each with
  // its own modulation. What was `{ base, amount, band, shape }` hanging off the
  // effect becomes `params: { <key>: { base, mod: { ... } } }`.
  (doc) => ({ ...doc, layers: mapEffectsDeep((doc.layers ?? []) as AnyDoc[], v1EffectToV2) }),

  // 2 → 3: scale, rotation and position stop being EFFECTS and become a
  // property of the node. Whatever transform effects there were are folded into
  // `transform` and disappear from the chain.
  (doc) => ({ ...doc, layers: foldTransformEffects((doc.layers ?? []) as AnyDoc[]) }),

  // 3 → 4: the MEANING of the chain's order is flipped. Up to v3 the first in
  // the list was the first to apply; from v4 it is the LAST, just as in the
  // layers panel (what is on top goes over).
  //
  // For a saved project to keep looking EXACTLY the same, the chain has to be
  // reversed: what was at the top and applied first moves to the bottom, where
  // it now applies first. What changes is what you see in the panel, not what
  // you see on the stage.
  (doc) => ({ ...doc, layers: reverseChains((doc.layers ?? []) as AnyDoc[]) }),

  // 4 → 5: the placement gains `stretchX`/`stretchY` (squash/stretch per axis).
  // There is nothing to convert: `normalizeTransform` fills them at their
  // neutral value (1 = leave alone) and static, so the project looks the same.
  // The entry exists to put the version step on record.
  (doc) => doc,

  // 5 → 6: opacity stops being a loose property of the node and becomes one
  // more placement channel, with its own band and response. Its unit changes
  // too: it was stored from 0 to 1 and now runs as a % (see `tree.ts`).
  (doc) => ({ ...doc, layers: foldOpacity((doc.layers ?? []) as AnyDoc[]) }),

  // 6 → 7: the document gains the song's beat (`tempo`) and the oscillator list
  // (`lfos`), which is the second modulation source.
  //
  // There is nothing to convert: no control in a v6 project points at an LFO —
  // they did not exist — so they are all still hooked to the sound and the
  // project looks exactly the same. `normalizeTempo` and `normalizeLfos` fill
  // the two new fields. The entry exists to put the step on record.
  (doc) => doc,

  // 7 → 8: a video layer can repeat a STRETCH instead of the whole clip
  // (`clip`). Nothing to convert: `clip: null` is the usual behaviour (the whole
  // video looping) and it is what `normalizeNodes` fills in, so saved projects
  // look the same.
  (doc) => doc,

  // 8 → 9: the document gains `autoGain`, which evens out how much the effects
  // react between tracks of different volume.
  //
  // It comes in SWITCHED ON in old projects too, and that does change how they
  // look: it is a deliberate exception to the rule that opening a saved project
  // cannot change anything. The reason is that the correction had already been
  // applied to everything since it was added; leaving it off here would not
  // restore the original look, it would only create a third behaviour different
  // from the two there have been. Better that every project behaves the same
  // and the setting is in plain sight to switch it off.
  (doc) => ({ ...doc, autoGain: true }),

  // 9 → 10: a control's state becomes a DISCRIMINATED union. Up to v9 it was
  // plain `{ base, mod }`, that is, always a number, and anything that was not —
  // a colour ramp, a character — had nowhere to live. From v10 it carries
  // `kind: 'number' | 'ramp' | 'text'`.
  //
  // There is nothing to convert here, and not out of laziness: the discriminant
  // is set by `normalizeParam`, which runs on EVERY load and not only when
  // migrating. It has to be that way because an `.arproj` brought from another
  // machine can arrive without it even while claiming to be v10, and then the
  // engine would read `base` off something it cannot tell is a number. Putting
  // it in both places would be writing the same rule twice, and the copy here is
  // the one that would go stale.
  //
  // Everything saved up to v9 is, by construction, numeric: it is all the model
  // allowed. The entry exists to put the step on record.
  (doc) => doc,

  // 10 → 11: a layer can be DRAWN instead of coming from a file
  // (`mediaType: 'shape'` + `shape`). Nothing to convert: no v10 layer could be
  // a shape — they did not exist — so they are all still image or video and
  // `normalizeShape` gives them `shape: null`. The entry exists to put the step
  // on record.
  (doc) => doc,

  // 11 → 12: a layer can be TEXT (`mediaType: 'text'` + `text`), and the
  // document gains the list of fonts it uses (`fonts`).
  //
  // Nothing to convert, for the usual reason: no v11 layer could be text and no
  // v11 project used a font, so `normalizeText` leaves `text: null` and
  // `normalizeFonts` an empty list. The entry exists to put the step on
  // record.
  (doc) => doc,

  // 12 → 13: a layer can be a live CAMERA (`mediaType: 'camera'` + `camera`).
  // Nothing to convert: no v12 layer could be one, so `normalizeCamera` gives
  // them `camera: null`. The entry exists to put the step on record.
  (doc) => doc,

  // 13 → 14: out-and-back looping on videos (`pingPong`). Nothing to convert:
  // every v13 video did the usual loop, which is what the normalisation leaves
  // (`pingPong: false`).
  (doc) => doc,

  // 14 → 15: per-effect randomizer (`random`). Nothing to convert: no v14
  // effect had one, and the normalisation gives them `random: null`.
  (doc) => doc,

  // 15 → 16: each node's span within the song (`span`). Nothing to convert:
  // every v15 node existed for the whole song, which is `span: null`.
  (doc) => doc,

  // 16 → 17: keyframes on the numeric controls (`keys`). Nothing to convert: no
  // v16 control was animated, and with no `keys` the base rules just the same.
  (doc) => doc,

  // 17 → 18: hand-drawn LFO (`custom` wave and `points`). Nothing to convert:
  // no v17 LFO was one.
  (doc) => doc,

  // 18 → 19: PATH layers (`path` shape with `points`). Nothing to convert: no
  // v18 shape was one.
  (doc) => doc,

  // 19 → 20: per-layer depth-map adjustments (`depth`). Nothing to convert: no
  // v19 layer had them, and `null` is the map as it comes.
  (doc) => doc,

  // 20 → 21: Bézier handles on a path's points (`hIn`/`hOut`). Nothing to
  // convert: a point with no handles is AUTOMATIC, which is exactly how every
  // v20 point behaved, so an old path is drawn identically. What DID have to
  // change is `normalizeShape`, which copied each point as `{x, y}` and would
  // therefore have wiped every handle on the next load.
  (doc) => doc,

  // 21 → 22: GRADIENT layers (`mediaType: 'gradient'` + `gradient`). Nothing to
  // convert: no v21 layer could be one, and `normalizeGradient` leaves the field
  // at `null` on every other kind.
  (doc) => doc,

  // 22 → 23: a sound modulation can listen to ONE instrument (`stem`). Nothing
  // to convert: the field is optional and its absence is the whole mix, which is
  // exactly what every v22 control listened to. `normalizeMod` is what keeps it
  // on load — it rebuilds the object, so without it the field would be wiped.
  (doc) => doc,

  // 23 → 24: composition aids (`guides`) and locked nodes (`locked`). Nothing to
  // convert: absent means aids off and unlocked. The bump keeps an older build
  // from saving over them and dropping them.
  (doc) => doc,
]

/**
 * Completes a drawn LFO's curve: points within 0..1, sorted, with no two at the
 * same phase. With fewer than two there is no curve to draw.
 */
export function normalizePoints(raw: unknown): LfoPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const acotar = (v: number) => Math.max(0, Math.min(1, v))
  const puntos = raw
    .filter(
      (p): p is LfoPoint =>
        typeof p === 'object' && p !== null && Number.isFinite((p as LfoPoint).x) && Number.isFinite((p as LfoPoint).y),
    )
    .map((p) => ({ x: acotar(p.x), y: acotar(p.y) }))
    .sort((a, b) => a.x - b.x)
  const unicos: LfoPoint[] = []
  for (const p of puntos) {
    if (unicos.length && Math.abs(unicos[unicos.length - 1].x - p.x) < 1e-4) continue
    unicos.push(p)
  }
  return unicos.length >= 2 ? unicos : undefined
}

/**
 * Completes an effect's randomizer however it arrives.
 *
 * Anything that is not a sensible object ends up `null` (off) rather than
 * inventing a randomness the user did not ask for. The numbers are clamped: a
 * division of 0 would leave the cycle at `Infinity` and the control at `NaN`.
 */
export function normalizeEffectRandom(raw: unknown): EffectRandom | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Partial<EffectRandom>
  const division =
    typeof r.division === 'number' && Number.isFinite(r.division) && r.division > 0
      ? Math.max(1 / 16, Math.min(16, r.division))
      : 1
  const amount =
    typeof r.amount === 'number' && Number.isFinite(r.amount) ? Math.max(0, Math.min(100, r.amount)) : 25
  return { division, amount, smooth: r.smooth === true }
}

/**
 * Migration 5 → 6: `node.opacity` (0..1) → `node.transform.opacity` (0..100).
 *
 * The old field is DELETED. Leaving it would have been gentler, but then opacity
 * would live in two places, and the day one of the two was edited without the
 * other the project would look different depending on where you looked.
 */
function foldOpacity(nodes: AnyDoc[]): AnyDoc[] {
  return nodes.map((node) => {
    const { opacity, ...resto } = node
    const previa = typeof opacity === 'number' ? opacity : 1
    const transform = { ...((resto.transform ?? {}) as AnyDoc) }
    transform.opacity = stillParam(Math.round(previa * 100))

    const migrado: AnyDoc = { ...resto, transform }
    if (node.kind === 'group') {
      migrado.children = foldOpacity((node.children ?? []) as AnyDoc[])
    }
    return migrado
  })
}

/** Reverses each node's effect chain, at any depth. */
function reverseChains(nodes: AnyDoc[]): AnyDoc[] {
  return nodes.map((node) => {
    const next: AnyDoc = { ...node, effects: [...((node.effects ?? []) as AnyDoc[])].reverse() }
    if (node.kind === 'group') {
      next.children = reverseChains((node.children ?? []) as AnyDoc[])
    }
    return next
  })
}

/** The `transform` channel each v2 transform effect goes to. */
const V2_TRANSFORM_CHANNEL: Record<string, { channel: string; param: string }> = {
  scale: { channel: 'scale', param: 'scale' },
  rotate: { channel: 'rotation', param: 'angle' },
  posX: { channel: 'x', param: 'offset' },
  posY: { channel: 'y', param: 'offset' },
}

/** Each channel's neutral value, frozen at the time of this migration. */
const V3_TRANSFORM_NEUTRAL: Record<string, number> = {
  scale: 1,
  rotation: 0,
  x: 0,
  y: 0,
}

const stillParam = (base: number): AnyDoc => ({
  base,
  mod: {
    kind: 'audio',
    amount: 0,
    band: { low: 20, high: 20000 },
    shape: { ...DEFAULT_SHAPE },
  },
})

/**
 * Migration 2 → 3: takes the transform effects out of the chain and leaves them
 * as the node's placement.
 *
 * One detail that matters: in v2 SEVERAL effects on the same channel could be
 * stacked (two scales, each following a different band), and they accumulated by
 * multiplying or adding. v3 has a single channel, so:
 *
 *  - the static values are composed as before (scale multiplies, rotation and
 *    position add), so the framing comes out IDENTICAL;
 *  - only one modulation can survive, and the one kept is that of the effect
 *    with the highest sensitivity, which is the one that actually showed.
 *
 * It is the only loss of information in the whole migration chain and it only
 * affects an unusual montage (two audio-reactive scales on the same layer); it
 * is reported to the console rather than done in silence.
 */
function foldTransformEffects(nodes: AnyDoc[]): AnyDoc[] {
  return nodes.map((node) => {
    const effects = (node.effects ?? []) as AnyDoc[]
    const transform: AnyDoc = {
      scale: stillParam(1),
      rotation: stillParam(0),
      x: stillParam(0),
      y: stillParam(0),
    }

    const resto: AnyDoc[] = []
    // The sensitivity of the modulation already kept on each channel, to know
    // whether the next one beats it.
    const ganadora: Record<string, number> = {}

    for (const effect of effects) {
      const destino = V2_TRANSFORM_CHANNEL[effect.type as string]
      if (!destino) {
        resto.push(effect)
        continue
      }
      const params = (effect.params ?? {}) as Record<string, AnyDoc>
      const p = params[destino.param]
      if (!p) continue

      const canal = transform[destino.channel] as AnyDoc
      const base = typeof p.base === 'number' ? p.base : V3_TRANSFORM_NEUTRAL[destino.channel]
      // Scale multiplies; rotation and position add. It is exactly what the
      // engine did when accumulating them, so the result does not move.
      canal.base =
        destino.channel === 'scale'
          ? (canal.base as number) * (base as number)
          : (canal.base as number) + (base as number)

      const mod = (p.mod ?? {}) as AnyDoc
      const amount = typeof mod.amount === 'number' ? mod.amount : 0
      if (amount > (ganadora[destino.channel] ?? -1)) {
        if (ganadora[destino.channel] !== undefined && amount > 0) {
          console.warn(
            `Migración v3: la capa "${node.name}" tenía varios efectos de ${destino.channel}; ` +
              'se conserva la reacción al audio del más fuerte.',
          )
        }
        ganadora[destino.channel] = amount
        canal.mod = mod
      }
    }

    const migrado: AnyDoc = { ...node, transform, effects: resto }
    if (node.kind === 'group') {
      migrado.children = foldTransformEffects((node.children ?? []) as AnyDoc[])
    }
    return migrado
  })
}

/** Migration 0 → 1: filling in the fields that did not exist. */
function fillV0Nodes(nodes: AnyDoc[]): AnyDoc[] {
  return nodes.map((node) => {
    const effects = ((node.effects ?? []) as AnyDoc[]).map((e) => ({
      ...e,
      shape: { ...DEFAULT_SHAPE, ...((e.shape ?? {}) as object) },
      band: {
        low: (e.band as AnyDoc)?.low ?? 20,
        high: (e.band as AnyDoc)?.high ?? 20000,
      },
    }))
    const common = {
      ...node,
      effects,
      maskMode: node.maskMode ?? null,
      maskInvert: node.maskInvert ?? false,
    }
    if (node.kind === 'group') {
      return { ...common, children: fillV0Nodes((node.children ?? []) as AnyDoc[]) }
    }
    return { ...common, kind: 'layer', mediaType: node.mediaType ?? 'image' }
  })
}

/** Applies `fn` to every effect in the tree, at any depth. */
function mapEffectsDeep(nodes: AnyDoc[], fn: (effect: AnyDoc) => AnyDoc): AnyDoc[] {
  return nodes.map((node) => {
    const next: AnyDoc = { ...node, effects: ((node.effects ?? []) as AnyDoc[]).map(fn) }
    if (node.kind === 'group') {
      next.children = mapEffectsDeep((node.children ?? []) as AnyDoc[], fn)
    }
    return next
  })
}

/**
 * A v1 effect into v2's multi-param schema.
 *
 * The controls v2 added (the glitch's slices, the RGB's direction, the twist's
 * radius…) are NOT written here: the store completes them on load with the
 * registry's default value, which was chosen on purpose to be exactly what v1
 * did. That way an old project looks the same.
 */
function v1EffectToV2(effect: AnyDoc): AnyDoc {
  // Already migrated (or written by a newer build): do not touch.
  if (effect.params && typeof effect.params === 'object') return effect

  const v1 = effect as unknown as V1Effect
  // An unknown type has no known key. It is stored under 'value' so the setting
  // is not lost: the effect is inert either way, but if it ever exists again the
  // data is still there.
  const key = V1_PARAM_KEY[v1.type] ?? 'value'

  return {
    id: v1.id,
    type: v1.type,
    enabled: v1.enabled ?? true,
    params: {
      [key]: {
        base: v1.base ?? 0,
        mod: {
          kind: 'audio',
          amount: v1.amount ?? 0,
          band: { low: v1.band?.low ?? 20, high: v1.band?.high ?? 20000 },
          shape: { ...DEFAULT_SHAPE, ...v1.shape },
        },
      },
    },
  }
}

/** Does this look like a project document? */
function looksLikeDoc(raw: unknown): raw is AnyDoc {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    Array.isArray((raw as AnyDoc).layers)
  )
}

/**
 * Raises a saved document to the current version.
 *
 * It returns `null` if it is not a recognisable document (a corrupt file, JSON
 * from another application) — better to open an empty project than to blow up
 * at startup.
 *
 * A document from a version NEWER than this build is returned as it is:
 * migrating backwards is not something we know how to do, but throwing it away
 * would be worse. Surplus fields are ignored on their own and missing ones are
 * filled in by `normalizeNodes`.
 */
export function migrateDoc<T>(raw: unknown): T | null {
  if (!looksLikeDoc(raw)) return null

  const version = typeof raw.version === 'number' ? raw.version : 0
  let doc: AnyDoc = raw

  for (let v = version; v < DOC_VERSION; v++) {
    const step = MIGRATIONS[v]
    // A gap in the chain: it should never happen, but aborting half way would
    // leave a document in a state nobody knows how to read.
    if (!step) return null
    doc = step(doc)
  }

  return {
    ...doc,
    layers: normalizeNodes((doc.layers ?? []) as LayerNode[]),
    tempo: normalizeTempo(doc.tempo),
    lfos: normalizeLfos(doc.lfos),
    fonts: normalizeFonts(doc.fonts),
    guides: normalizeGuides(doc.guides),
    // A project older than v9 does not carry it: switched on, like the new ones.
    autoGain: doc.autoGain !== false,
    version: Math.max(version, DOC_VERSION),
  } as T
}

/**
 * Raises a loose effect CHAIN (a saved preset, the dice's output) from v1.
 * Presets live in localStorage apart from the document, so they need the same
 * treatment or they would stop applying after an update.
 */
export function migrateEffectChain(effects: unknown): LayerNode['effects'] {
  if (!Array.isArray(effects)) return []
  return effects
    .filter((e): e is AnyDoc => typeof e === 'object' && e !== null)
    .map((e) => v1EffectToV2(e))
    .map((e) => ({
      ...e,
      params: normalizeParams(
        e.params as LayerNode['effects'][number]['params'] | undefined,
      ),
      random: normalizeEffectRandom(e.random),
    })) as LayerNode['effects']
}
