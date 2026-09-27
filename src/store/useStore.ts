import { create } from 'zustand'
import { EFFECT_MAP } from '../effects/registry'
import { defaultParamState } from '../effects/types'
import { SHAPE_MAP } from '../shapes'
import { randomChain, type EffectSpec } from '../effects/random'
import {
  DEFAULT_LFO,
  DEFAULT_MODULATION,
  type AudioStem,
  DEFAULT_TEMPO,
  DEFAULT_TRANSFORM,
  cloneParams,
  cloneTransform,
  isNumberParam,
  normalizeStops,
  allNodes,
  extractNode,
  extractNodes,
  findNode as findNodeIn,
  groupNodes,
  insertNodes,
  isDescendant,
  isGroup,
  mapNode,
  topLevelIds,
  type Band,
  type BlendMode,
  type DropPosition,
  type EffectInstance,
  type EffectRandom,
  type Keyframe,
  type NodeSpan,
  type PathPoint,
  type Group,
  type Layer,
  type LayerNode,
  type LayerTransform,
  type Lfo,
  type MaskMode,
  type NumberParam,
  type ParamState,
  type RampStop,
  type Shape,
  type ShapeKind,
  type ProjectFont,
  type Tempo,
  type VideoClip,
} from './tree'
import { siguienteNombre } from './tree'
import { TRANSFORM_PARAM_MAP } from './transform'
import {
  baseAt,
  copyKeyTime,
  keyIndexAt,
  moveKeyTime,
  normalizeKeys,
  playhead,
  toggleKey,
  writeValue,
} from './keyframes'
import {
  normalizeEffectRandom,
  normalizeFonts,
  normalizeLfos,
  normalizeNodes,
  normalizeTempo,
} from './migrations'
import { TEXT_PARAMS } from '../text'
import { GRADIENT_PARAMS, GRADIENT_PRESETS } from '../gradient'
import { BUNDLED_MAP, bundledProjectFont, DEFAULT_BUNDLED_ID } from '../fonts'
import { DEFAULT_DEPTH_ADJUST, normalizeDepthAdjust, type DepthAdjust } from './depthAdjust'
import {
  INITIAL_LIVE,
  liveReducer,
  type LiveEvent,
  type LiveKind,
  type LiveState,
} from '../ui/liveAudioState'

// The document's data model (nodes and effects) lives entirely in `tree.ts`,
// which depends on nobody: that way the migrations module can read it without
// dragging the store along. Here it is only re-exported so the UI's imports do
// not have to change.
export type {
  EffectRandom,
  PathPoint,
  LfoPoint,
  Keyframe,
  NodeSpan,
  Band,
  ShapeMode,
  Shape,
  Modulation,
  AudioModulation,
  LfoModulation,
  Lfo,
  LfoWave,
  Tempo,
  ParamState,
  EffectInstance,
  Layer,
  Group,
  LayerNode,
  LayerTransform,
  BlendMode,
  DropPosition,
  MaskMode,
  VideoClip,
  FlatRow,
  ShapeKind,
  ShapeState,
  TextState,
  ProjectFont,
  NumberParam,
  RampParam,
  TextParam,
  RampStop,
} from './tree'
export {
  DEFAULT_SHAPE,
  DEFAULT_TRANSFORM,
  DEFAULT_LFO,
  DEFAULT_TEMPO,
  DEFAULT_CLIP,
  DEFAULT_EFFECT_RANDOM,
  LFO_WAVES,
  BLEND_MODES,
  MASK_MODES,
  isGroup,
  isNumberParam,
  normalizeStops,
  DEFAULT_RAMP,
  findNode,
  flatten,
  resolveDropLevel,
  lastRootId,
  allLayers,
} from './tree'

let effectUid = 0
const nextEffectId = () => `fx${++effectUid}`
let layerUid = 0
const nextLayerId = () => `ly${++layerUid}`

/**
 * A deep copy of a node with NEW ids for it and its effects (the engine indexes
 * filters and envelopes by id: two nodes cannot share them).
 *
 * It records every copied LAYER in `pairs` as [oldId, newId]: the image lives in
 * IndexedDB under its layer's key, and whoever pastes/duplicates has to
 * duplicate the file too or the copy would lose its image on reload.
 */
const cloneNode = (node: LayerNode, pairs: [string, string][]): LayerNode => {
  const id = nextLayerId()
  const effects = node.effects.map((e) => ({
    ...e,
    id: nextEffectId(),
    params: cloneParams(e.params),
  }))
  const transform = cloneTransform(node.transform)
  if (isGroup(node)) {
    return {
      ...node,
      id,
      effects,
      transform,
      children: node.children.map((c) => cloneNode(c, pairs)),
    }
  }
  pairs.push([node.id, id])
  return { ...node, id, effects, transform }
}

/**
 * When restoring a session the counters have to be pushed past the ids already
 * in use; otherwise the next element would be born with a repeated id and React
 * would mix up two different cards.
 */
const bumpUids = (nodes: LayerNode[]) => {
  for (const node of allNodes(nodes)) {
    const ln = Number(node.id.replace(/^ly/, ''))
    if (Number.isFinite(ln) && ln > layerUid) layerUid = ln
    for (const e of node.effects) {
      const n = Number(e.id.replace(/^fx/, ''))
      if (Number.isFinite(n) && n > effectUid) effectUid = n
    }
  }
}

/**
 * The initial state of all an effect's controls, according to the registry.
 *
 * A freshly added effect starts at each param's neutral value and its
 * recommended sensitivity.
 */
const defaultParams = (
  type: string,
  /**
   * `true` leaves the controls STATIC (sensitivity 0) instead of at the
   * recommended reaction. It is what to use when completing an effect that
   * already existed in a saved project: if a new control were born reacting to
   * the audio, opening an old project would change it by itself, with nobody
   * having touched it.
   */
  inert = false,
): Record<string, ParamState> => {
  const def = EFFECT_MAP[type]
  if (!def) return {}
  return Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, inert)]))
}

/**
 * Registers the FACTORY fonts some effect's font control points at and that the
 * document does not have yet.
 *
 * A text layer registers its font when it is created (`addText`); an effect has
 * no such moment of its own, and font controls reach it by many routes: adding
 * it, applying a preset, pasting a chain, duplicating a layer or completing a
 * project saved before the control existed. Without this, the Balls would be
 * born pointing at Inter with Inter never being loaded, and the letters would
 * come out in the fallback — which changes from one computer to another.
 *
 * Factory ones only: an embedded font needs its bytes, and those arrive when it
 * is chosen in the picker, which already registers it. It returns the SAME list
 * if none is missing, so as not to wake whoever watches `fonts` by identity.
 */
const withEffectFonts = (fonts: ProjectFont[], nodes: LayerNode[]): ProjectFont[] => {
  let out = fonts
  for (const node of allNodes(nodes)) {
    for (const e of node.effects) {
      const def = EFFECT_MAP[e.type]
      if (!def) continue
      for (const p of def.params) {
        if (p.control !== 'font') continue
        const state = e.params[p.key]
        const id = state?.kind === 'text' ? state.value : ''
        if (!id || out.some((f) => f.id === id)) continue
        const bundledId = id.startsWith('b-') ? id.slice(2) : ''
        if (!BUNDLED_MAP[bundledId]) continue
        out = [...out, bundledProjectFont(bundledId)]
      }
    }
  }
  return out
}

/**
 * Completes the controls a saved effect did not have yet.
 *
 * When a new version adds a param to an effect that already existed (the
 * glitch's slices, the RGB's direction…), saved projects do not carry it. This
 * is NOT a migration — it is today's code completing today's schema — and that
 * is why it lives here and not in `migrations.ts`, which cannot look at the
 * registry. Each new param's default value was chosen to be exactly what the
 * previous version did, so the project looks the same.
 */
const withRegistryDefaults = (nodes: LayerNode[]): LayerNode[] =>
  nodes.map((node) => {
    const effects = node.effects.map((e) => {
      const def = EFFECT_MAP[e.type]
      // Unknown type: left untouched, with whatever it carried. Neither
      // completed nor deleted.
      if (!def) return e
      // Missing controls come in STATIC, at their neutral value: opening a
      // saved project cannot change how it looks.
      return { ...e, params: { ...defaultParams(e.type, true), ...e.params } }
    })
    if (isGroup(node)) {
      return { ...node, effects, children: withRegistryDefaults(node.children) }
    }
    // The same with text: controls a new version adds come in STATIC and at
    // their neutral value, so the project looks the same.
    if (node.text) {
      const base = Object.fromEntries(
        TEXT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      return { ...node, effects, text: { ...node.text, params: { ...base, ...node.text.params } } }
    }
    // And with the gradient.
    if (node.gradient) {
      const base = Object.fromEntries(
        GRADIENT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      return {
        ...node,
        effects,
        gradient: { ...node.gradient, params: { ...base, ...node.gradient.params } },
      }
    }
    // The same with the shape: if a new version adds a control, the saved
    // project does not carry it and it comes in STATIC at its neutral value.
    const shape = node.shape
    if (!shape) return { ...node, effects }
    const def = SHAPE_MAP[shape.kind]
    if (!def) return { ...node, effects }
    const base = Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, true)]))
    return { ...node, effects, shape: { ...shape, params: { ...base, ...shape.params } } }
  })

/**
 * Stage formats.
 * The resolution is the render/export one; on screen it is scaled to fit.
 */
export interface Format {
  id: string
  label: string
  width: number
  height: number
}

/**
 * Limits on the stage's size.
 *
 * The real maximum is set by the GPU (`MAX_TEXTURE_SIZE`, typically 4096–16384)
 * and the engine asks for it; this is only the hard cap in case it cannot be
 * asked. And width and height are ALWAYS even: H.264 does not take odd
 * dimensions and the video export would fail when configuring the encoder.
 */
export const MIN_CANVAS = 64
export const MAX_CANVAS = 8192

/**
 * How many steps back the history keeps.
 *
 * Each entry is a COMPLETE snapshot of the document (the layer tree with its
 * effects), so the cost grows with the size of the montage: with no cap, an
 * afternoon's work leaves hundreds of copies of the tree alive in memory.
 */
export const MAX_HISTORY = 80

/**
 * The preview's quality. It is NOT part of the project: it is a preference of
 * this machine and this screen, like the zoom.
 */
export const PREVIEW_QUALITIES = [
  { value: 1, label: 'Nativa' },
  { value: 0.5, label: 'Media (rápida)' },
  { value: 0.25, label: 'Baja (muy rápida)' },
]
const QUALITY_KEY = 'audioreactive:previewQuality:v1'
/** The output equipment's latency: the machine's, not the project's. */
const DEVICE_LATENCY_KEY = 'audioreactive:deviceLatency:v1'
const loadDeviceLatency = (): number => {
  try {
    const n = Number(localStorage.getItem(DEVICE_LATENCY_KEY))
    return Number.isFinite(n) ? Math.max(0, Math.min(800, n)) : 0
  } catch {
    return 0
  }
}

/**
 * Which live input was last used ON THIS MACHINE.
 *
 * In `localStorage` and not in the project, for three reasons: the `deviceId`
 * belongs to each browser and changes when site data is cleared; the same
 * project is opened on two computers with different interfaces; and a shared tab
 * cannot be remembered in any way at all. The project describes the piece; this
 * describes the studio.
 *
 * On reload it does NOT reopen by itself: it stays preselected and Activate has
 * to be pressed (Hugo's decision, 2026-09-12). Switching on a microphone without
 * warning startles people, and a tab needs a click anyway.
 */
const AUDIO_INPUT_KEY = 'audioreactive:audioInput:v1'

interface AudioInputPrefs {
  source: 'file' | 'live'
  kind: LiveKind
  deviceId: string | null
  label: string | null
  trimDb: number
}

const loadAudioInputPrefs = (): AudioInputPrefs => {
  const porDefecto: AudioInputPrefs = { source: 'file', kind: 'display', deviceId: null, label: null, trimDb: 0 }
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIO_INPUT_KEY) ?? 'null') as Partial<AudioInputPrefs> | null
    if (!raw || typeof raw !== 'object') return porDefecto
    return {
      source: raw.source === 'live' ? 'live' : 'file',
      kind: raw.kind === 'device' ? 'device' : 'display',
      deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : null,
      label: typeof raw.label === 'string' ? raw.label : null,
      trimDb: typeof raw.trimDb === 'number' && Number.isFinite(raw.trimDb) ? raw.trimDb : 0,
    }
  } catch {
    return porDefecto
  }
}

const saveAudioInputPrefs = (prefs: AudioInputPrefs) => {
  try {
    localStorage.setItem(AUDIO_INPUT_KEY, JSON.stringify(prefs))
  } catch {
    // With no localStorage the preference is lost, not the session.
  }
}

const audioInputPrefs = loadAudioInputPrefs()

const loadPreviewQuality = (): number => {
  try {
    const raw = Number(localStorage.getItem(QUALITY_KEY))
    return PREVIEW_QUALITIES.some((q) => q.value === raw) ? raw : 1
  } catch {
    return 1
  }
}

export const FORMATS: Format[] = [
  { id: '16:9', label: '16:9 · Horizontal', width: 1920, height: 1080 },
  { id: '9:16', label: '9:16 · Reel / Story', width: 1080, height: 1920 },
  { id: '1:1', label: '1:1 · Cuadrado', width: 1080, height: 1080 },
  { id: '4:5', label: '4:5 · Post vertical', width: 1080, height: 1350 },
  // 4K (2026-09-19, item 13 of the plan). By hand any size could already be
  // typed; what was missing was offering it. H.264, VP9 and AV1 encode it
  // (mediabunny picks the H.264 level by size), and the export writes to disk as
  // it goes.
  { id: '16:9-4k', label: '16:9 · 4K', width: 3840, height: 2160 },
  { id: '9:16-4k', label: '9:16 · 4K', width: 2160, height: 3840 },
]

/**
 * The "document": the part of the state that belongs to the undo/redo history.
 * The audio (playback) is deliberately left out.
 */
interface Doc {
  format: Format
  canvasColor: string
  /**
   * Evening out how much the effects react between tracks of different volume.
   *
   * It lives in the DOCUMENT and not in the application's preferences on
   * purpose: it changes the render's result, so if it depended on the machine
   * the same `.arproj` would export different videos on two computers.
   */
  autoGain: boolean
  layers: LayerNode[]
  /** The ACTIVE node: the one the right-hand panel edits. It is always in the selection. */
  selectedLayerId: string | null
  /** Multiple selection (⇧ range, ⌘ individual): move/copy/delete in bulk. */
  selectedLayerIds: string[]
  /**
   * The song's beat: the detector proposes it and it can be written by hand.
   *
   * It lives in the DOCUMENT and not in the audio state on purpose, even though
   * it is about the song: it is what makes the montage look the same when
   * reopened and the exported video match the preview. If it were recomputed on
   * load, a different detector tomorrow would move an old project's LFOs.
   */
  tempo: Tempo
  /**
   * The project's oscillators. Controls HOOK to them by id, so two layers
   * pointing at the same LFO breathe in phase and changing its division moves
   * both.
   */
  lfos: Lfo[]
  /**
   * The fonts the project uses.
   *
   * They live in the document, with the montage, and not in a global
   * application list: that is what makes sending the project elsewhere look the
   * same. The embedded ones' BYTES are not here but in the file store
   * (`fontKey`), like a layer's image.
   */
  fonts: ProjectFont[]
}

/**
 * The session's single clipboard (not saved). ⌘C copies from whichever panel
 * you are working in: effects if effects are selected, layers if not.
 */
export type Clipboard =
  | { kind: 'effects'; effects: EffectInstance[]; sourceId: string | null }
  | { kind: 'nodes'; nodes: LayerNode[] }

interface AppState extends Doc {
  // --- History ---
  past: Doc[]
  future: Doc[]

  // --- Audio state (not part of the history) ---
  audioName: string | null
  isPlaying: boolean
  /**
   * What went wrong with the sound, already written to be read on screen.
   *
   * Without this, every audio failure — a format the browser does not decode, a
   * blocked `play()` — showed up as nothing happening when the button was
   * pressed. The first outsider who used the application got stuck right
   * there.
   */
  audioError: string | null

  // The loop region on the timeline. `loopEnd: null` = to the end (the duration
  // is not known until the browser reads the metadata).
  loopEnabled: boolean
  loopStart: number
  loopEnd: number | null

  // The audio's duration (the transport bar publishes it on reading the metadata).
  duration: number

  // --- Live input (neither document nor history: it belongs to the studio, not the piece) ---
  /** Where whatever moves the scene comes from: the loaded file or a live input. */
  audioSource: 'file' | 'live'
  live: LiveState
  /** The live input's «sensitivity» in dB (see `audio.setLiveTrimDb`). */
  liveTrimDb: number
  /** The last device used, by name, to find it again if its id changes. */
  liveDeviceLabel: string | null
  /** A real-time recording in progress (the ⏺ Record button). */
  recording: { startedAt: number; fileName: string } | null

  // --- Video export (not part of the history) ---
  isExporting: boolean
  exportProgress: number
  /**
   * The graphics card has lost the WebGL context.
   *
   * It is not persisted: it describes THIS tab's state, not the project.
   * Reloading is precisely what fixes it.
   */
  glLost: boolean
  trackLufs: number | null

  // The last effect added (to open it in the accordion; outside the history).
  lastAddedId: string | null

  /** The resolution the preview is drawn at (it does not go in the project). */
  previewQuality: number
  setPreviewQuality: (quality: number) => void
  /** The output equipment's latency (Bluetooth headphones…), in ms. A machine preference. */
  deviceLatencyMs: number
  setDeviceLatencyMs: (ms: number) => void

  // The single clipboard (layers OR effects). It is not part of the document
  // and is not saved: it lives only for the session.
  clipboard: Clipboard | null

  // The active layer's selected effects (⇧/⌘ in the right-hand panel). It is
  // emptied when the layer changes; outside the history, like the clipboard.
  selectedEffectIds: string[]

  // --- Actions on the document (recorded in the history) ---
  setFormat: (format: Format) => void
  /** The stage size by hand (rounded to even and clamped). */
  setFormatSize: (width: number, height: number) => void
  setCanvasColor: (color: string, coalesce?: boolean) => void

  // --- Layers and groups ---
  addLayer: (imageUrl: string, imageName: string, mediaType?: 'image' | 'video') => string
  /** Creates a DRAWN layer (rectangle, ellipse…). It returns its id. */
  addShape: (kind: ShapeKind) => string
  // The selected node's SHAPE controls. The same controls as an effect's or a
  // placement channel's: value, sensitivity, band and response.
  setShapeBase: (key: string, value: number) => void
  setShapeAmount: (key: string, value: number) => void
  setShapeBand: (key: string, band: Band, coalesce?: boolean) => void
  setShapeShape: (key: string, patch: Partial<Shape>, coalesce?: boolean) => void
  setShapeSource: (key: string, source: ModSource) => void
  /**
   * Creates a TEXT layer with the given font (or the first factory one). It
   * returns its id.
   */
  addText: (fontId?: string) => string
  // The selected node's TEXT controls. The same controls as a shape's: size,
  // weight, letter spacing… all modulatable.
  setTextBase: (key: string, value: number) => void
  setTextAmount: (key: string, value: number) => void
  setTextBand: (key: string, band: Band, coalesce?: boolean) => void
  setTextShape: (key: string, patch: Partial<Shape>, coalesce?: boolean) => void
  setTextSource: (key: string, source: ModSource) => void
  /** The written content (a text control: it is not modulated). */
  setTextContent: (value: string) => void
  /** A path's points. With `coalesceKey`, a drag is one history entry. */
  setPathPoints: (id: string, points: PathPoint[], coalesceKey?: string | null) => void
  /**
   * The path being drawn or edited on the canvas. It is INTERFACE state, not
   * document state: it neither enters the history nor is saved.
   */
  pathEditing: { id: string; mode: 'draw' | 'edit' } | null
  setPathEditing: (editing: { id: string; mode: 'draw' | 'edit' } | null) => void
  /** Changes which of the project's fonts the selected layer points at. */
  setTextFont: (fontId: string) => void
  /**
   * Creates a GRADIENT layer, with the colours of the factory gradient `preset`
   * (the first one if not given). It returns its id.
   */
  addGradient: (preset?: number) => string
  // The selected node's GRADIENT controls. The same ones as a shape's or a
  // text's: value, sensitivity, band, response and source.
  setGradientBase: (key: string, value: number) => void
  setGradientAmount: (key: string, value: number) => void
  setGradientBand: (key: string, band: Band, coalesce?: boolean) => void
  setGradientShape: (key: string, patch: Partial<Shape>, coalesce?: boolean) => void
  setGradientSource: (key: string, source: ModSource) => void
  /** The gradient's colours (a ramp: it is not modulated). */
  setGradientRamp: (stops: RampStop[]) => void
  /** Replaces the selected gradient's colours with a factory gradient's. */
  applyGradientPreset: (preset: number) => void
  /**
   * Creates a CAMERA layer with the camera already open (its id and its name,
   * which the browser's track provides). It returns its id.
   */
  addCamera: (device: { deviceId: string; label: string }) => string
  /** Changes a layer's camera. */
  setCameraDevice: (id: string, device: { deviceId: string; label: string }) => void
  setCameraMirror: (id: string, mirror: boolean) => void
  /**
   * Registers a font in the project. Idempotent by id: two layers choosing the
   * same font share a single entry (and a single file).
   */
  addProjectFont: (font: ProjectFont) => void
  addGroup: () => string
  /** Groups the WHOLE selection into a new group, where the highest one was. */
  groupSelected: () => void
  /** Deletes a node. It returns the deleted LAYER ids (including those inside a
   * group) so the caller can forget their saved files. */
  removeNode: (id: string) => string[]
  /** Deletes the whole selection. It returns the deleted layer ids (so their
   * saved files can be forgotten). */
  removeSelectedNodes: () => string[]
  /** Duplicates the selection (above the highest layer). It returns the layer
   * [oldId, newId] pairs so their saved files can be duplicated. */
  duplicateSelected: () => [string, string][]
  selectLayer: (id: string) => void
  /** An explicit multiple selection (the panel works it out: ⇧ range, ⌘ individual). */
  selectLayers: (ids: string[], activeId: string) => void
  /** Nothing selected: a click on empty space on the canvas. */
  clearSelection: () => void
  toggleLayerVisible: (id: string) => void
  toggleGroupCollapsed: (id: string) => void
  // Opacity has NO action of its own: it is the placement's `opacity` channel
  // and is edited with `setTransformBase` like the scale or the position.
  setLayerBlend: (id: string, blend: BlendMode) => void
  renameLayer: (id: string, name: string) => void
  /** Turns the node into a mask for the one below, or back into a normal layer. */
  setNodeMask: (id: string, mode: MaskMode | null) => void
  /**
   * The stretch of video that repeats. `null` gives back the whole clip.
   *
   * It goes per layer and not per effect because it transforms nothing: it says
   * WHICH piece of the material is being used, just like the image it has
   * loaded.
   */
  setClip: (id: string, clip: VideoClip | null) => void
  /** Out-and-back looping (A→B→A) for the layer's video. */
  /** When the node exists in the song; `null` = all of it. */
  setNodeSpan: (id: string, span: NodeSpan | null) => void
  setPingPong: (id: string, on: boolean) => void
  toggleMaskInvert: (id: string) => void
  moveNode: (dragId: string, targetId: string, position: DropPosition) => void

  // --- The effect chain (always the selected layer's) ---
  addEffect: (type: string) => void
  removeEffect: (id: string) => void
  toggleEffect: (id: string) => void
  // EACH control of each effect is tuned separately: static value, how much the
  // audio affects it, with which band and with which response.
  setParamBase: (id: string, key: string, value: number) => void
  /** Puts or removes a keyframe at the playhead (the diamond). The same on all four control types. */
  toggleParamKey: (id: string, key: string) => void
  toggleTransformKey: (channel: keyof LayerTransform) => void
  toggleShapeKey: (key: string) => void
  toggleTextKey: (key: string) => void
  toggleGradientKey: (key: string) => void
  /**
   * Moves ALL of a node's keyframes landing on `from` to `to` (dragging a
   * diamond on the timeline). Grouped per gesture with `coalesceKey`.
   */
  moveNodeKeys: (id: string, from: number, to: number, coalesceKey?: string | null) => void
  /** Changes the curve of the keyframe at the playhead (towards the next one). */
  setKeyEase: (target: ParamTarget, ease: Keyframe['ease']) => void
  /**
   * Moves (or, with `copy`, duplicates) ONE control's keyframe from `from` to
   * `to`: the animation lanes. Grouped per gesture with `coalesceKey`.
   */
  moveParamKey: (
    target: ParamTarget,
    from: number,
    to: number,
    copy?: boolean,
    coalesceKey?: string | null,
  ) => void
  /** Like `moveNodeKeys`, but keeping the originals (⌘ while dragging a diamond). */
  copyNodeKeys: (id: string, from: number, to: number, coalesceKey?: string | null) => void
  /**
   * Pastes into a control of the selected layer the keyframes copied from
   * another, REPLACING whatever it had. The instants are kept as they are: the
   * animation is glued to the song, not to the layer.
   */
  setParamKeys: (target: ParamTarget, keys: Keyframe[]) => void
  /**
   * Several `setParamKeys` in ONE history entry: pasting a whole layer's
   * animation is one gesture, and undoing it should take one ⌘Z.
   */
  pasteKeys: (writes: { target: ParamTarget; keys: Keyframe[] }[]) => void
  /**
   * Adjusts a layer's depth MAP (`null` = the map as it comes). All its depth
   * effects see it at once: it belongs to the map, not to the effect.
   */
  setDepthAdjust: (id: string, patch: Partial<DepthAdjust> | null) => void
  setParamAmount: (id: string, key: string, value: number) => void
  setParamBand: (id: string, key: string, band: Band, coalesce?: boolean) => void
  setParamShape: (
    id: string,
    key: string,
    patch: Partial<Shape>,
    coalesce?: boolean,
  ) => void
  /** Which source this control hangs from: the sound or one of the LFOs. */
  setParamSource: (id: string, key: string, source: ModSource) => void
  /**
   * The controls that are not numbers and therefore are not modulated: a
   * gradient's ramp and a stamp's text. They write the value and that is it —
   * there is no sensitivity, band or response to touch.
   */
  setParamRamp: (id: string, key: string, stops: RampStop[]) => void
  setParamText: (id: string, key: string, value: string) => void

  // --- The node's placement (scale, rotation, position) ---
  // They act on the selected NODE, not on an effect: nothing has to be added to
  // move a layer. Each channel is modulated like an effect control.
  setTransformBase: (channel: keyof LayerTransform, value: number) => void
  setTransformAmount: (channel: keyof LayerTransform, value: number) => void
  setTransformBand: (channel: keyof LayerTransform, band: Band, coalesce?: boolean) => void
  setTransformShape: (
    channel: keyof LayerTransform,
    patch: Partial<Shape>,
    coalesce?: boolean,
  ) => void
  setTransformSource: (channel: keyof LayerTransform, source: ModSource) => void
  /**
   * Moves THE SELECTION around the canvas: one delta per node, as a % of the
   * stage.
   *
   * It takes a delta per node and not a single one for all because each can hang
   * from a different group — rotated or scaled — and then the same mouse gesture
   * means a different number for each. The one doing that arithmetic is the
   * engine, the only one that knows how the frame was drawn; here it is only
   * written.
   */
  moveNodes: (
    deltas: ReadonlyArray<{ id: string; dx: number; dy: number }>,
    coalesceKey?: string | null,
  ) => void
  /**
   * Places SEVERAL nodes at once: the multiple selection's frame.
   *
   * It is `moveNodes`'s big brother and exists for the same reason — one
   * history entry for one gesture — but it also writes scale, rotation and
   * stretch. Scaling a selection is not «scale each one»: the layers also have
   * to move apart, so position and size have to travel in the SAME write or
   * they would be two entries and undo would take back half a gesture.
   *
   * `dx`/`dy` are deltas in the parent's space (as in `moveNodes`, the engine
   * works them out); the channels are ABSOLUTE values, already worked out by
   * whoever knows the gesture.
   */
  transformNodes: (
    cambios: ReadonlyArray<{
      id: string
      dx?: number
      dy?: number
      canales?: Partial<Record<keyof LayerTransform, number>>
    }>,
    coalesceKey?: string | null,
  ) => void
  /** Returns the selected node to its factory placement. */
  resetTransform: () => void

  // --- The song's beat and the oscillators ---
  setTempo: (patch: Partial<Tempo>, coalesce?: boolean) => void
  /** Creates an LFO and returns its id (to hook something to it right away). */
  addLfo: () => string
  /**
   * Deletes an LFO. The controls that hung from it keep POINTING at an id that
   * no longer exists (signal 0) instead of going back to the sound: sending them
   * there would invent a band and a response nobody chose, and the panel can
   * show the broken hook so it can be reassigned.
   */
  removeLfo: (id: string) => void
  /** `coalesce`: `true` groups per LFO; a string groups by THAT gesture. */
  setLfo: (id: string, patch: Partial<Lfo>, coalesce?: boolean | string) => void
  /**
   * Hooks ALL of an effect's (or the placement's) controls to a source AT ONCE.
   * It is the shortcut for "put this whole card on the LFO": the data still
   * lives control by control, this only writes to all of them together.
   */
  setEffectSource: (id: string, source: ModSource) => void
  /** Switches on, tunes or switches off (`null`) an effect's randomizer. */
  setEffectRandom: (id: string, random: EffectRandom | null) => void
  setNodeSource: (source: ModSource) => void
  /** The active layer's effect selection (the panel works out range/individual). */
  selectEffects: (ids: string[]) => void
  /** Moves a block of effects next to `targetId`, keeping their order. */
  moveEffects: (ids: string[], targetId: string, before: boolean) => void
  removeSelectedEffects: () => void

  /** REPLACES the selected node's chain (a preset or the dice). */
  applyChain: (specs: EffectSpec[]) => void
  /** A random chain on the selected node. */
  rollChain: () => void

  /** Copies a node's ENTIRE chain to the clipboard (the layer's ⧉ button). */
  copyEffects: (id: string) => void
  /** ⌘C: the selected effects if there are any; otherwise the selected layers. */
  copySelection: () => void
  /**
   * ⌘V: pastes whatever is in the clipboard. Effects → on top of the chain of
   * ALL the selected layers; layers → at the top of the stack. It returns the
   * layer [oldId, newId] pairs so their saved files can be duplicated.
   */
  pasteClipboard: () => [string, string][]

  // --- Audio actions ---
  // `null` when removing the track: audio the browser could not read must not
  // leave its name in place, or the interface claims a track is loaded.
  setAudioName: (name: string | null) => void
  setPlaying: (playing: boolean) => void
  setLoopEnabled: (enabled: boolean) => void
  setLoopRange: (start: number, end: number | null) => void
  setDuration: (duration: number) => void

  // --- Live input (orchestrated by `ui/liveAudio.ts`) ---
  setAudioSource: (source: 'file' | 'live') => void
  dispatchLive: (event: LiveEvent) => void
  setLiveTrimDb: (db: number) => void
  setLiveDeviceLabel: (label: string | null) => void
  setRecording: (recording: { startedAt: number; fileName: string } | null) => void

  // --- Export ---
  setAutoGain: (on: boolean) => void
  /**
   * The track's measured loudness (LUFS), or `null` if there is no measurement.
   *
   * Transient: it is recomputed when the audio loads and it is not part of the
   * document — it is a property of the file, not of the montage.
   */
  setTrackLufs: (lufs: number | null) => void
  setExporting: (exporting: boolean) => void
  setGlLost: (lost: boolean) => void
  setAudioError: (mensaje: string | null) => void
  setExportProgress: (progress: number) => void

  // --- Undo / redo ---
  undo: () => void
  redo: () => void

  /** Restores a saved session. It does not enter the history (it starts clean). */
  hydrate: (doc: Partial<Doc>) => void
}

/**
 * What a control hooks to. It is what the panel's source picker chooses: the
 * sound (with its band and its response) or one of the project's LFOs.
 */
/**
 * Where a control's signal comes from. `stem` narrows the sound down to one
 * instrument; without it, the whole mix.
 */
export type ModSource = { kind: 'audio'; stem?: AudioStem } | { kind: 'lfo'; lfoId: string }

/**
 * Wraps a tweak that only makes sense on a NUMERIC control.
 *
 * On a ramp or a text nothing is done and the control is returned untouched,
 * rather than raising an error or leaving a bulk write half done. It is not
 * tolerance for its own sake: the «all the controls on this card» shortcut and
 * the presets write over the whole card without looking at each control's type,
 * and with the discriminated union that is exactly the call that would start
 * arriving.
 */
/** Which control an action that works on all four types refers to. */
export type ParamTarget =
  | { kind: 'fx'; id: string; key: string }
  | { kind: 'tr'; channel: keyof LayerTransform }
  | { kind: 'sh'; key: string }
  | { kind: 'tx'; key: string }
  | { kind: 'gr'; key: string }

/** Each paste gets its own history key, so two pastes in a row are two ⌘Z. */
let pegadas = 0

const soloNumero =
  (fn: (p: NumberParam) => ParamState) =>
  (p: ParamState): ParamState =>
    isNumberParam(p) ? fn(p) : p

/**
 * Changes a control's source while keeping the SENSITIVITY.
 *
 * That `amount` survives the change is not a detail: it is what makes trying
 * "what if this went on the bar instead of the kick?" a single click instead of
 * tuning the range by eye all over again. What does not survive is the
 * configuration of the source being abandoned (see `Modulation` in
 * `tree.ts`).
 */
const withSourceNum = (p: NumberParam, source: ModSource): NumberParam => {
  const ya =
    p.mod.kind === source.kind &&
    (source.kind === 'audio'
      ? p.mod.kind === 'audio' && p.mod.stem === source.stem
      : p.mod.kind === 'lfo' && p.mod.lfoId === source.lfoId)
  if (ya) return p
  const amount = p.mod.amount
  // From the mix to an instrument, or between instruments, the band and the
  // response STAY: «the kick, but only the drums» is the same 40-120 Hz as
  // before, and retuning it by eye after every switch is what would stop anyone
  // from trying.
  if (source.kind === 'audio' && p.mod.kind === 'audio') {
    const { stem: _viejo, ...resto } = p.mod
    return { ...p, mod: source.stem ? { ...resto, stem: source.stem } : resto }
  }
  return {
    ...p,
    mod:
      source.kind === 'lfo'
        ? { kind: 'lfo', amount, lfoId: source.lfoId }
        : source.stem
          ? { ...DEFAULT_MODULATION(amount), stem: source.stem }
          : DEFAULT_MODULATION(amount),
  }
}

/**
 * The same on any control. One that is not a number has no source to change and
 * is returned untouched, rather than raising an error: the «all the controls on
 * this card» shortcut writes to all of them at once and has no business knowing
 * what type each one is.
 */
const withSource = (p: ParamState, source: ModSource): ParamState =>
  isNumberParam(p) ? withSourceNum(p, source) : p

/** The fields of a node that can be patched, be it layer or group. */
type NodePatch = Partial<Omit<Layer, 'kind'> & Omit<Group, 'kind'>>

/** The selected node (layer or group), or `null` if there is none. */
export const selectedLayer = (s: AppState): LayerNode | null =>
  s.selectedLayerId ? findNodeIn(s.layers, s.selectedLayerId) : null

export const useStore = create<AppState>((set, get) => {
  /** Notes down the chosen live input (see `AUDIO_INPUT_KEY`). */
  const guardarEntrada = () => {
    const { audioSource, live, liveTrimDb, liveDeviceLabel } = get()
    saveAudioInputPrefs({
      source: audioSource,
      kind: live.kind,
      deviceId: live.deviceId,
      label: liveDeviceLabel,
      trimDb: liveTrimDb,
    })
  }

  const snapshot = (): Doc => {
    const { format, canvasColor, autoGain, layers, selectedLayerId, selectedLayerIds, tempo, lfos, fonts } =
      get()
    // The beat and the LFOs enter the history like everything else: changing an
    // LFO's division moves the whole piece, and not being able to undo it would
    // make it the only edit to the document with no way back.
    return { format, canvasColor, autoGain, layers, selectedLayerId, selectedLayerIds, tempo, lfos, fonts }
  }

  /**
   * A sanitised selection after the tree's structure changes: out go the ids
   * that no longer exist; if the active one fell, the first survivor becomes it
   * (or the first layer in the stack, as before).
   */
  const reselect = (nodes: LayerNode[]) => {
    const ids = get().selectedLayerIds.filter((id) => findNodeIn(nodes, id) !== null)
    const prev = get().selectedLayerId
    const active =
      prev && ids.includes(prev) ? prev : (ids[0] ?? nodes[0]?.id ?? null)
    const selectedLayerIds = ids.length ? ids : active ? [active] : []
    return { selectedLayerId: active, selectedLayerIds }
  }

  /**
   * Pushes a state onto the history, dropping the oldest ones past the cap.
   * Each entry is a snapshot of the whole tree: with no cap, a long working
   * session makes it grow without limit until it eats the memory.
   */
  const pushPast = (past: Doc[]): Doc[] => {
    const next = [...past, snapshot()]
    return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next
  }

  // Applies a change to the document, recording the previous state in the
  // history. `coalesceKey` groups consecutive changes of the same kind (e.g.
  // dragging the slider) into a single history entry. It also takes fields
  // outside the document (such as the effect selection) travelling in the same
  // set.
  let lastCoalesce: string | null = null
  const commit = (partial: Partial<AppState>, coalesceKey: string | null = null) => {
    // Every change to the tree comes through here, so it is the one place where
    // a font control cannot escape without its font (see `withEffectFonts`).
    if (partial.layers) {
      const base = partial.fonts ?? get().fonts
      const fonts = withEffectFonts(base, partial.layers)
      if (fonts !== base) partial = { ...partial, fonts }
    }
    if (coalesceKey && coalesceKey === lastCoalesce) {
      set(partial)
      return
    }
    lastCoalesce = coalesceKey
    set({ past: pushPast(get().past), future: [], ...partial })
  }

  // Updates a node by id at any level of the tree, mutating nothing.
  // The patch excludes `kind`: it is the union's discriminant (its intersection
  // would be `never`) and besides, a node never changes its nature.
  const patchNode = (id: string, patch: NodePatch): LayerNode[] =>
    mapNode(get().layers, id, (node) => ({ ...node, ...patch }) as LayerNode)

  /**
   * Changes the selected NODE's effect chain, be it layer or group. Every
   * effect action comes through here: the right-hand panel shows that node.
   */
  const patchSelectedEffects = (
    fn: (effects: EffectInstance[]) => EffectInstance[],
    coalesceKey: string | null = null,
  ) => {
    const id = get().selectedLayerId
    if (!id) return
    const node = findNodeIn(get().layers, id)
    if (!node) return
    commit({ layers: patchNode(id, { effects: fn(node.effects) }) }, coalesceKey)
  }

  /** Changes ONE channel of the selected node's placement. */
  /**
   * Tweaks ONE control of the selected node's shape.
   *
   * Sibling of `patchTransform`: same deal, different place in the node.
   * `patchParam` could not be reused because that one searches inside the effect
   * CHAIN, and a shape is not an effect.
   */
  const patchShape = (
    key: string,
    fn: (param: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => {
    const id = get().selectedLayerId
    if (!id) return
    const node = findNodeIn(get().layers, id)
    if (!node || isGroup(node) || !node.shape) return
    const actual = node.shape.params[key]
    if (!actual || !isNumberParam(actual)) return
    commit(
      {
        layers: patchNode(id, {
          shape: { ...node.shape, params: { ...node.shape.params, [key]: fn(actual) } },
        }),
      },
      coalesceKey,
    )
  }

  /**
   * Touches ONE control of the selected node's text.
   *
   * Unlike `patchShape`, this one takes controls of any type: the content is a
   * `TextParam` and everything else is numbers. Narrowing to `NumberParam` here
   * — as the shape does, whose controls are all numeric — would leave the
   * content with no way to be edited.
   */
  const patchText = (
    key: string,
    fn: (param: ParamState) => ParamState,
    coalesceKey: string | null,
  ) => {
    const id = get().selectedLayerId
    if (!id) return
    const node = findNodeIn(get().layers, id)
    if (!node || isGroup(node) || !node.text) return
    const actual = node.text.params[key]
    if (!actual) return
    commit(
      {
        layers: patchNode(id, {
          text: { ...node.text, params: { ...node.text.params, [key]: fn(actual) } },
        }),
      },
      coalesceKey,
    )
  }

  /** The same, but only for the numeric controls (which is almost all of them). */
  const patchTextNum = (
    key: string,
    fn: (param: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => patchText(key, (p) => (isNumberParam(p) ? fn(p) : p), coalesceKey)

  /**
   * Touches ONE control of the selected node's gradient. Of any type, like
   * `patchText`: the colours are a `RampParam` and everything else is numbers.
   */
  const patchGradient = (
    key: string,
    fn: (param: ParamState) => ParamState,
    coalesceKey: string | null,
  ) => {
    const id = get().selectedLayerId
    if (!id) return
    const node = findNodeIn(get().layers, id)
    if (!node || isGroup(node) || !node.gradient) return
    const actual = node.gradient.params[key]
    if (!actual) return
    commit(
      {
        layers: patchNode(id, {
          gradient: { ...node.gradient, params: { ...node.gradient.params, [key]: fn(actual) } },
        }),
      },
      coalesceKey,
    )
  }
  const patchGradientNum = (
    key: string,
    fn: (param: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => patchGradient(key, (p) => (isNumberParam(p) ? fn(p) : p), coalesceKey)

  const patchTransform = (
    channel: keyof LayerTransform,
    // A placement channel is always numeric (see `LayerTransform`), so there is
    // no type to narrow here.
    fn: (param: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => {
    const id = get().selectedLayerId
    if (!id) return
    const node = findNodeIn(get().layers, id)
    if (!node) return
    commit(
      {
        layers: patchNode(id, {
          transform: { ...node.transform, [channel]: fn(node.transform[channel]) },
        }),
      },
      coalesceKey,
    )
  }

  /** Changes ONE control of ONE effect on the active layer, touching no others. */
  const patchParam = (
    effectId: string,
    key: string,
    fn: (param: ParamState) => ParamState,
    coalesceKey: string | null,
  ) =>
    patchSelectedEffects(
      (effects) =>
        effects.map((e) => {
          if (e.id !== effectId) return e
          const current = e.params[key]
          // The control may not exist if the effect came from a project saved
          // by a version that did not have it; it is ignored rather than
          // creating rubbish.
          if (!current) return e
          return { ...e, params: { ...e.params, [key]: fn(current) } }
        }),
      coalesceKey,
    )

  /**
   * Changes ONE numeric control of the selected node, whether it belongs to an
   * effect, the placement, the shape or the text. It is used by the actions that
   * apply equally to all four (a keyframe's curve, the animation lanes).
   */
  const patchTarget = (
    target: ParamTarget,
    fn: (p: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => {
    if (target.kind === 'fx') patchParam(target.id, target.key, soloNumero(fn), coalesceKey)
    else if (target.kind === 'tr') patchTransform(target.channel, fn, coalesceKey)
    else if (target.kind === 'sh') patchShape(target.key, fn, coalesceKey)
    else if (target.kind === 'gr') patchGradientNum(target.key, fn, coalesceKey)
    else patchTextNum(target.key, fn, coalesceKey)
  }

  return {
    format: FORMATS[0],
    canvasColor: '#111118',
    autoGain: true,
    layers: [],
    selectedLayerId: null,
    selectedLayerIds: [],
    tempo: DEFAULT_TEMPO(),
    // It starts with ONE oscillator already created. A project with none would
    // force the interface to have one more state ("there are no LFOs yet") and
    // the user to create one before being able to try anything; one nobody uses
    // does nothing.
    lfos: [DEFAULT_LFO('lfo1', 'LFO 1')],
    // Empty: a project with no text drags no font along. The first one arrives
    // by itself when the first text layer is created.
    fonts: [],

    past: [],
    future: [],

    audioName: null,
    isPlaying: false,
    audioError: null,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: null,
    duration: 0,
    audioSource: audioInputPrefs.source,
    live: { ...INITIAL_LIVE, kind: audioInputPrefs.kind, deviceId: audioInputPrefs.deviceId },
    liveTrimDb: audioInputPrefs.trimDb,
    liveDeviceLabel: audioInputPrefs.label,
    recording: null,
    isExporting: false,
    exportProgress: 0,
    glLost: false,
    trackLufs: null,
    lastAddedId: null,
    previewQuality: loadPreviewQuality(),
    deviceLatencyMs: loadDeviceLatency(),
    clipboard: null,
    selectedEffectIds: [],

    setFormat: (format) => commit({ format }),
    setFormatSize: (width, height) => {
      const ajusta = (v: number) => {
        const n = Math.round(Number.isFinite(v) ? v : MIN_CANVAS)
        return Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, n - (n % 2)))
      }
      const w = ajusta(width)
      const h = ajusta(height)
      // If it matches a format in the list, it keeps its name.
      const conocido = FORMATS.find((f) => f.width === w && f.height === h)
      commit(
        { format: conocido ?? { id: 'custom', label: 'Personalizado', width: w, height: h } },
        'formatSize',
      )
    },
    setAutoGain: (autoGain) => commit({ autoGain }, null),
    setCanvasColor: (canvasColor, coalesce = false) =>
      commit({ canvasColor }, coalesce ? 'canvasColor' : null),

    // --- Layers and groups ---
    addShape: (kind) => {
      const def = SHAPE_MAP[kind]
      if (!def) return ''
      const layer: Layer = {
        kind: 'layer',
        mediaType: 'shape',
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        // A series of its own: mixing them with «Capa N» would make the numbers
        // jump and there would be no telling where they came from.
        name: siguienteNombre(get().layers, kind === 'path' ? 'Trazado' : 'Forma'),
        imageUrl: null,
        imageName: null,
        text: null,
        gradient: null,
        camera: null,
        shape: {
          kind,
          // A shape's controls are born STATIC, unlike an effect's: an effect
          // is added so that it reacts, but a shape is added so that it is
          // there — and if it were born pulsing, placing it would be chasing a
          // moving target.
          params: Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, true)])),
          // A path is born empty: the pen puts the points in.
          ...(kind === 'path' ? { points: [] } : {}),
        },
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      commit({
        layers: [layer, ...get().layers],
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
        selectedEffectIds: [],
      })
      return layer.id
    },
    addText: (fontId) => {
      /*
        La fuente entra en el documento AQUÍ, al crear la capa, y no al
        arrancar la aplicación. Es lo que mantiene `doc.fonts` como la lista de
        lo que el proyecto USA —no un catálogo de lo disponible— y por tanto lo
        que hace que el `.arproj` lleve dentro exactamente las fuentes que hacen
        falta para verlo, ni una más.
      */
      const elegida = fontId
        ? get().fonts.find((f) => f.id === fontId)
        : undefined
      const font = elegida ?? bundledProjectFont(DEFAULT_BUNDLED_ID)
      const fonts = get().fonts.some((f) => f.id === font.id)
        ? get().fonts
        : [...get().fonts, font]

      const layer: Layer = {
        kind: 'layer',
        mediaType: 'text',
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        // A series of its own, like the shapes': mixing the numbers of three
        // kinds of layer would make them jump with no telling why.
        name: siguienteNombre(get().layers, 'Texto'),
        imageUrl: null,
        imageName: null,
        shape: null,
        camera: null,
        gradient: null,
        text: {
          fontId: font.id,
          // Static, for the same reason as a shape's: text is added in order to
          // be placed, and if it were born pulsing, placing it would be chasing
          // a moving target.
          params: Object.fromEntries(
            TEXT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
          ),
        },
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      commit({
        layers: [layer, ...get().layers],
        fonts,
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
        selectedEffectIds: [],
      })
      return layer.id
    },
    addLayer: (imageUrl, imageName, mediaType = 'image') => {
      // A sequential default name, not the file's. The file's is usually noise
      // ("IMG_4471", "export_final_v3") and says nothing about the montage;
      // besides, a drawn layer or a group has no file to take one from. The
      // original name is kept in `imageName`, so nothing is lost.
      const layer: Layer = {
        kind: 'layer',
        mediaType,
        // No stretch: the whole clip looping, which is the usual behaviour. It
        // is trimmed when the user asks for it.
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        name: siguienteNombre(get().layers, 'Capa'),
        imageUrl,
        imageName,
        shape: null,
        text: null,
        gradient: null,
        camera: null,
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      // New layers enter at the TOP of the stack and end up selected.
      commit({
        layers: [layer, ...get().layers],
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
        selectedEffectIds: [],
      })
      return layer.id
    },
    addGroup: () => {
      const group: Group = {
        kind: 'group',
        id: nextLayerId(),
        name: siguienteNombre(get().layers, 'Grupo'),
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
        children: [],
        collapsed: false,
      }
      commit({
        layers: [group, ...get().layers],
        selectedLayerId: group.id,
        selectedLayerIds: [group.id],
        selectedEffectIds: [],
      })
      return group.id
    },
    // Puts the WHOLE selection into a new group, placed where the highest node
    // was; the selected ones keep their relative order in the stack.
    groupSelected: () => {
      const ids = new Set(get().selectedLayerIds)
      if (ids.size === 0) return
      const { nodes, group } = groupNodes(get().layers, ids, (children) => ({
        kind: 'group',
        id: nextLayerId(),
        name: children.length === 1 ? `Grupo de ${children[0].name}` : 'Grupo',
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
        children,
        collapsed: false,
      }))
      if (!group) return
      commit({
        layers: nodes,
        selectedLayerId: group.id,
        selectedLayerIds: [group.id],
        selectedEffectIds: [],
      })
    },
    removeNode: (id) => {
      const { nodes, removed } = extractNode(get().layers, id)
      if (!removed) return []
      commit({ layers: nodes, ...reselect(nodes), selectedEffectIds: [] })
      // Every LAYER that goes — including those inside the deleted group, which
      // would otherwise leave their image orphaned in IndexedDB forever.
      return allNodes([removed])
        .filter((n) => !isGroup(n))
        .map((n) => n.id)
    },
    removeSelectedNodes: () => {
      const picked = new Set(topLevelIds(get().layers, new Set(get().selectedLayerIds)))
      if (picked.size === 0) return []
      const { nodes, removed } = extractNodes(get().layers, picked)
      const first = nodes[0]?.id ?? null
      commit({
        layers: nodes,
        selectedLayerId: first,
        selectedLayerIds: first ? [first] : [],
        selectedEffectIds: [],
      })
      // Every LAYER that goes (including those inside deleted groups), so the
      // caller can forget their saved files.
      return allNodes(removed)
        .filter((n) => !isGroup(n))
        .map((n) => n.id)
    },
    duplicateSelected: () => {
      const picked = topLevelIds(get().layers, new Set(get().selectedLayerIds))
      if (picked.length === 0) return []
      const pairs: [string, string][] = []
      const clones = picked.map((id) => cloneNode(findNodeIn(get().layers, id)!, pairs))
      // The copies enter right ABOVE the highest node in the selection.
      const layers = insertNodes(get().layers, clones, picked[0], 'before')
      commit({
        layers,
        selectedLayerId: clones[0].id,
        selectedLayerIds: clones.map((c) => c.id),
        selectedEffectIds: [],
      })
      return pairs
    },
    selectLayer: (id) =>
      commit(
        { selectedLayerId: id, selectedLayerIds: [id], selectedEffectIds: [] },
        // Clicking around the layers must not fill the history with entries.
        'select',
      ),
    selectLayers: (ids, activeId) => {
      if (ids.length === 0) return
      const unique = [...new Set(ids)]
      commit(
        {
          selectedLayerId: unique.includes(activeId) ? activeId : unique[0],
          selectedLayerIds: unique,
          selectedEffectIds: [],
        },
        'select',
      )
    },
    clearSelection: () => {
      if (get().selectedLayerIds.length === 0 && get().selectedLayerId === null) return
      commit({ selectedLayerId: null, selectedLayerIds: [], selectedEffectIds: [] }, 'select')
    },
    toggleLayerVisible: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      const value = !node.visible
      // With the node inside a multiple selection, the eye acts on all of it
      // (the same final value for every one, the one the clicked node takes).
      const ids = get().selectedLayerIds
      const affected = ids.includes(id) && ids.length > 1 ? ids : [id]
      let layers = get().layers
      for (const target of affected) {
        layers = mapNode(layers, target, (n) => ({ ...n, visible: value }) as LayerNode)
      }
      commit({ layers })
    },
    toggleGroupCollapsed: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node || !isGroup(node)) return
      // Collapsing is a view matter: it does not dirty the history.
      set({ layers: patchNode(id, { collapsed: !node.collapsed }) })
    },
    setLayerBlend: (id, blend) => commit({ layers: patchNode(id, { blend }) }),
    renameLayer: (id, name) => commit({ layers: patchNode(id, { name }) }, `ly:${id}:name`),
    setNodeMask: (id, maskMode) => commit({ layers: patchNode(id, { maskMode }) }),
    setClip: (id, clip) => commit({ layers: patchNode(id, { clip }) }, `ly:${id}:clip`),
    setPingPong: (id, on) => commit({ layers: patchNode(id, { pingPong: on }) }),
    // Grouped per node: dragging a span's edge is dozens of changes.
    setNodeSpan: (id, span) => commit({ layers: patchNode(id, { span }) }, `ly:${id}:span`),
    toggleMaskInvert: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      commit({ layers: patchNode(id, { maskInvert: !node.maskInvert }) })
    },
    moveNode: (dragId, targetId, position) => {
      if (dragId === targetId) return
      // Dragging a node from the multiple selection moves the WHOLE BLOCK; one
      // from outside moves on its own (and does not touch the selection).
      const selection = get().selectedLayerIds
      const multi = selection.includes(dragId) && selection.length > 1
      const picked = new Set(
        multi ? topLevelIds(get().layers, new Set(selection)) : [dragId],
      )
      // Dropping onto something being moved (or onto one of its children) has
      // no valid destination: it would tear that branch off the tree.
      if (picked.has(targetId)) return
      for (const id of picked) {
        if (isDescendant(get().layers, id, targetId)) return
      }
      const { nodes, removed } = extractNodes(get().layers, picked)
      if (removed.length === 0) return
      commit({ layers: insertNodes(nodes, removed, targetId, position) })
    },

    // --- The selected node's effects (layer or group) ---
    addEffect: (type) => {
      if (!EFFECT_MAP[type]) return
      const fx: EffectInstance = {
        id: nextEffectId(),
        type,
        enabled: true,
        params: defaultParams(type),
        random: null,
      }
      // New effects appear at the TOP (first in the list and in the chain).
      set({ lastAddedId: fx.id })
      patchSelectedEffects((effects) => [fx, ...effects])
    },
    removeEffect: (id) => patchSelectedEffects((fx) => fx.filter((e) => e.id !== id)),
    toggleEffect: (id) =>
      patchSelectedEffects((fx) =>
        fx.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e)),
      ),
    setParamBase: (id, key, base) =>
      patchParam(id, key, (p) => writeValue(p, playhead(), base), `fx:${id}:${key}:base`),
    toggleParamKey: (id, key) => patchParam(id, key, (p) => toggleKey(p, playhead()), null),
    toggleTransformKey: (channel) =>
      patchTransform(channel, (p) => toggleKey(p, playhead()) as NumberParam, null),
    toggleShapeKey: (key) => patchShape(key, (p) => toggleKey(p, playhead()) as NumberParam, null),
    toggleTextKey: (key) => patchTextNum(key, (p) => toggleKey(p, playhead()) as NumberParam, null),
    toggleGradientKey: (key) =>
      patchGradientNum(key, (p) => toggleKey(p, playhead()) as NumberParam, null),
    moveNodeKeys: (id, from, to, coalesceKey = null) => {
      const mover = (p: ParamState): ParamState =>
        isNumberParam(p) && p.keys?.length ? { ...p, keys: moveKeyTime(p.keys, from, to) } : p
      const params = (ps: Record<string, ParamState>) =>
        Object.fromEntries(Object.entries(ps).map(([k, p]) => [k, mover(p)]))
      commit(
        {
          layers: mapNode(get().layers, id, (node) => {
            const movido = {
              ...node,
              transform: params(node.transform as unknown as Record<string, ParamState>) as unknown as LayerTransform,
              effects: node.effects.map((e) => ({ ...e, params: params(e.params) })),
            } as LayerNode
            if (isGroup(movido)) return movido
            return {
              ...movido,
              shape: movido.shape ? { ...movido.shape, params: params(movido.shape.params) } : null,
              text: movido.text ? { ...movido.text, params: params(movido.text.params) } : null,
              gradient: movido.gradient
                ? { ...movido.gradient, params: params(movido.gradient.params) }
                : null,
            }
          }),
        },
        coalesceKey,
      )
    },
    setKeyEase: (target, ease) =>
      patchTarget(
        target,
        (p) => {
          const i = p.keys ? keyIndexAt(p.keys, playhead()) : -1
          if (i < 0 || !p.keys) return p
          return { ...p, keys: p.keys.map((k, j) => (j === i ? { ...k, ease } : k)) }
        },
        null,
      ),
    moveParamKey: (target, from, to, copy = false, coalesceKey = null) =>
      patchTarget(
        target,
        (p) => (p.keys?.length ? { ...p, keys: (copy ? copyKeyTime : moveKeyTime)(p.keys, from, to) } : p),
        coalesceKey,
      ),
    setDepthAdjust: (id, patch) =>
      commit(
        {
          layers: mapNode(get().layers, id, (node) => {
            if (node.kind !== 'layer') return node
            const antes = node.depth ?? DEFAULT_DEPTH_ADJUST
            const depth = patch === null ? null : normalizeDepthAdjust({ ...antes, ...patch })
            return { ...node, depth }
          }),
        },
        // Moving an end is a continuous gesture: a single history entry.
        patch === null ? null : `depth:${id}`,
      ),
    setParamKeys: (target, keys) =>
      patchTarget(target, (p) => ({ ...p, keys: normalizeKeys(keys) }), null),
    pasteKeys: (writes) => {
      const clave = `pegar-animacion:${++pegadas}`
      for (const w of writes) {
        patchTarget(w.target, (p) => ({ ...p, keys: normalizeKeys(w.keys) }), clave)
      }
    },
    copyNodeKeys: (id, from, to, coalesceKey = null) => {
      const copiar = (p: ParamState): ParamState =>
        isNumberParam(p) && p.keys?.length ? { ...p, keys: copyKeyTime(p.keys, from, to) } : p
      const params = (ps: Record<string, ParamState>) =>
        Object.fromEntries(Object.entries(ps).map(([k, p]) => [k, copiar(p)]))
      commit(
        {
          layers: mapNode(get().layers, id, (node) => {
            const copiado = {
              ...node,
              transform: params(node.transform as unknown as Record<string, ParamState>) as unknown as LayerTransform,
              effects: node.effects.map((e) => ({ ...e, params: params(e.params) })),
            } as LayerNode
            if (isGroup(copiado)) return copiado
            return {
              ...copiado,
              shape: copiado.shape ? { ...copiado.shape, params: params(copiado.shape.params) } : null,
              text: copiado.text ? { ...copiado.text, params: params(copiado.text.params) } : null,
              gradient: copiado.gradient
                ? { ...copiado.gradient, params: params(copiado.gradient.params) }
                : null,
            }
          }),
        },
        coalesceKey,
      )
    },
    setParamAmount: (id, key, amount) =>
      patchParam(
        id,
        key,
        soloNumero((p) => ({ ...p, mod: { ...p.mod, amount } })),
        `fx:${id}:${key}:amount`,
      ),
    // The band and the response belong to the SOUND. If the control hangs from
    // an LFO there is nothing to tune and the action does nothing: the panel does
    // not even draw those controls, but a keyboard shortcut or a test could call
    // it.
    setParamBand: (id, key, band, coalesce = false) =>
      patchParam(
        id,
        key,
        soloNumero((p) => (p.mod.kind === 'audio' ? { ...p, mod: { ...p.mod, band } } : p)),
        coalesce ? `fx:${id}:${key}:band` : null,
      ),
    setParamShape: (id, key, patch, coalesce = false) =>
      patchParam(
        id,
        key,
        soloNumero((p) =>
          p.mod.kind === 'audio'
            ? { ...p, mod: { ...p.mod, shape: { ...p.mod.shape, ...patch } } }
            : p,
        ),
        coalesce ? `fx:${id}:${key}:shape` : null,
      ),
    // The controls that are not numbers. They carry no modulation, so their
    // action is just writing the value; the coalescing is the usual one so that
    // dragging a ramp stop does not leave 60 entries in the history.
    setParamRamp: (id, key, stops) =>
      patchParam(
        id,
        key,
        (p) => (p.kind === 'ramp' ? { kind: 'ramp', stops: normalizeStops(stops) } : p),
        `fx:${id}:${key}:ramp`,
      ),
    setParamText: (id, key, value) =>
      patchParam(
        id,
        key,
        (p) => (p.kind === 'text' ? { kind: 'text', value } : p),
        `fx:${id}:${key}:text`,
      ),
    setParamSource: (id, key, source) =>
      patchParam(id, key, (p) => withSource(p, source), null),
    setShapeBase: (key, base) =>
      patchShape(key, (p) => writeValue(p, playhead(), base) as NumberParam, `sh:${key}:base`),
    setShapeAmount: (key, amount) =>
      patchShape(key, (p) => ({ ...p, mod: { ...p.mod, amount } }), `sh:${key}:amount`),
    setShapeBand: (key, band, coalesce = false) =>
      patchShape(
        key,
        (p) => (p.mod.kind === 'audio' ? { ...p, mod: { ...p.mod, band } } : p),
        coalesce ? `sh:${key}:band` : null,
      ),
    setShapeShape: (key, patch, coalesce = false) =>
      patchShape(
        key,
        (p) =>
          p.mod.kind === 'audio'
            ? { ...p, mod: { ...p.mod, shape: { ...p.mod.shape, ...patch } } }
            : p,
        coalesce ? `sh:${key}:shape` : null,
      ),
    setShapeSource: (key, source) => patchShape(key, (p) => withSourceNum(p, source), null),
    setTextBase: (key, base) =>
      patchTextNum(key, (p) => writeValue(p, playhead(), base) as NumberParam, `tx:${key}:base`),
    setTextAmount: (key, amount) =>
      patchTextNum(key, (p) => ({ ...p, mod: { ...p.mod, amount } }), `tx:${key}:amount`),
    setTextBand: (key, band, coalesce = false) =>
      patchTextNum(
        key,
        (p) => (p.mod.kind === 'audio' ? { ...p, mod: { ...p.mod, band } } : p),
        coalesce ? `tx:${key}:band` : null,
      ),
    setTextShape: (key, patch, coalesce = false) =>
      patchTextNum(
        key,
        (p) =>
          p.mod.kind === 'audio'
            ? { ...p, mod: { ...p.mod, shape: { ...p.mod.shape, ...patch } } }
            : p,
        coalesce ? `tx:${key}:shape` : null,
      ),
    setTextSource: (key, source) => patchTextNum(key, (p) => withSourceNum(p, source), null),
    // Typing in the text area fires one change per key: they are coalesced into
    // a single history entry, like a slider's drag. Without this, undoing a
    // headline would mean undoing it letter by letter.
    setPathPoints: (id, points, coalesceKey = null) =>
      commit(
        {
          layers: mapNode(get().layers, id, (node) =>
            isGroup(node) || !node.shape ? node : ({ ...node, shape: { ...node.shape, points } } as LayerNode),
          ),
        },
        coalesceKey,
      ),
    pathEditing: null,
    setPathEditing: (editing) => set({ pathEditing: editing }),
    setTextContent: (value) =>
      patchText('content', (p) => (p.kind === 'text' ? { kind: 'text', value } : p), 'tx:content'),
    setTextFont: (fontId) => {
      const id = get().selectedLayerId
      if (!id) return
      const node = findNodeIn(get().layers, id)
      if (!node || isGroup(node) || !node.text) return
      commit({ layers: patchNode(id, { text: { ...node.text, fontId } }) })
    },
    addGradient: (preset = 0) => {
      const elegido = GRADIENT_PRESETS[preset] ?? GRADIENT_PRESETS[0]
      const params = Object.fromEntries(
        GRADIENT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      params.colors = { kind: 'ramp', stops: normalizeStops(elegido.stops) }
      const layer: Layer = {
        kind: 'layer',
        mediaType: 'gradient',
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        // A series of its own, like the shapes' and the texts'.
        name: siguienteNombre(get().layers, 'Degradado'),
        imageUrl: null,
        imageName: null,
        shape: null,
        text: null,
        camera: null,
        // Static, like a shape or a text: it is added in order to be set up,
        // and it reacts once you give it sensitivity.
        gradient: { params },
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      commit({
        layers: [layer, ...get().layers],
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
        selectedEffectIds: [],
      })
      return layer.id
    },
    setGradientBase: (key, base) =>
      patchGradientNum(key, (p) => writeValue(p, playhead(), base) as NumberParam, `gr:${key}:base`),
    setGradientAmount: (key, amount) =>
      patchGradientNum(key, (p) => ({ ...p, mod: { ...p.mod, amount } }), `gr:${key}:amount`),
    setGradientBand: (key, band, coalesce = false) =>
      patchGradientNum(
        key,
        (p) => (p.mod.kind === 'audio' ? { ...p, mod: { ...p.mod, band } } : p),
        coalesce ? `gr:${key}:band` : null,
      ),
    setGradientShape: (key, patch, coalesce = false) =>
      patchGradientNum(
        key,
        (p) =>
          p.mod.kind === 'audio'
            ? { ...p, mod: { ...p.mod, shape: { ...p.mod.shape, ...patch } } }
            : p,
        coalesce ? `gr:${key}:shape` : null,
      ),
    setGradientSource: (key, source) =>
      patchGradientNum(key, (p) => withSourceNum(p, source), null),
    // Dragging a stop is sixty changes a second: one history entry.
    setGradientRamp: (stops) =>
      patchGradient(
        'colors',
        (p) => (p.kind === 'ramp' ? { kind: 'ramp', stops: normalizeStops(stops) } : p),
        'gr:colors',
      ),
    applyGradientPreset: (preset) => {
      const elegido = GRADIENT_PRESETS[preset]
      if (!elegido) return
      patchGradient(
        'colors',
        (p) => (p.kind === 'ramp' ? { kind: 'ramp', stops: normalizeStops(elegido.stops) } : p),
        null,
      )
    },
    addCamera: (device) => {
      const layer: Layer = {
        kind: 'layer',
        mediaType: 'camera',
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        // A series of its own, like the shapes' and the texts'.
        name: siguienteNombre(get().layers, 'Cámara'),
        imageUrl: null,
        imageName: null,
        shape: null,
        text: null,
        gradient: null,
        // Mirrored by default (Hugo's decision): whoever stands in front sees
        // themselves as in a mirror, which is the natural way to get in
        // place.
        camera: { deviceId: device.deviceId, label: device.label, mirror: true },
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      commit({
        layers: [layer, ...get().layers],
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
        selectedEffectIds: [],
      })
      return layer.id
    },
    setCameraDevice: (id, device) => {
      const node = findNodeIn(get().layers, id)
      if (!node || isGroup(node) || !node.camera) return
      commit({ layers: patchNode(id, { camera: { ...node.camera, ...device } }) })
    },
    setCameraMirror: (id, mirror) => {
      const node = findNodeIn(get().layers, id)
      if (!node || isGroup(node) || !node.camera) return
      commit({ layers: patchNode(id, { camera: { ...node.camera, mirror } }) })
    },
    addProjectFont: (font) => {
      const fonts = get().fonts
      // It was already there: the entry is neither duplicated nor overwritten.
      // Two layers with the same font share an entry AND a file.
      if (fonts.some((f) => f.id === font.id)) return
      commit({ fonts: [...fonts, font] })
    },
    setTransformBase: (channel, base) =>
      patchTransform(channel, (p) => writeValue(p, playhead(), base) as NumberParam, `tr:${channel}:base`),
    setTransformAmount: (channel, amount) =>
      patchTransform(
        channel,
        (p) => ({ ...p, mod: { ...p.mod, amount } }),
        `tr:${channel}:amount`,
      ),
    setTransformBand: (channel, band, coalesce = false) =>
      patchTransform(
        channel,
        (p) => (p.mod.kind === 'audio' ? { ...p, mod: { ...p.mod, band } } : p),
        coalesce ? `tr:${channel}:band` : null,
      ),
    setTransformShape: (channel, patch, coalesce = false) =>
      patchTransform(
        channel,
        (p) =>
          p.mod.kind === 'audio'
            ? { ...p, mod: { ...p.mod, shape: { ...p.mod.shape, ...patch } } }
            : p,
        coalesce ? `tr:${channel}:shape` : null,
      ),
    setTransformSource: (channel, source) =>
      patchTransform(channel, (p) => withSourceNum(p, source), null),
    moveNodes: (deltas, coalesceKey = null) => {
      if (deltas.length === 0) return
      const layers = get().layers
      /*
        The EFFECTIVE selection, as in grouping, duplicating or deleting: if a
        group and one of its children are both marked, the child already travels
        inside the group and moving it separately would shift it twice. It is
        filtered here and not in the caller so no future path can skip it.
      */
      const permitidos = new Set(topLevelIds(layers, new Set(deltas.map((d) => d.id))))
      const porId = new Map(deltas.filter((d) => permitidos.has(d.id)).map((d) => [d.id, d]))
      if (porId.size === 0) return

      const { x: defX, y: defY } = TRANSFORM_PARAM_MAP
      // The cap is the control's own (±100% of the stage): dragging cannot take
      // a layer somewhere the slider cannot reach, or the panel's number and
      // what is on screen would stop being the same thing.
      const acotar = (v: number, def: { min: number; max: number }) =>
        Math.max(def.min, Math.min(def.max, v))
      const ahora = playhead()

      const aplicar = (nodes: LayerNode[]): LayerNode[] =>
        nodes.map((node) => {
          const d = porId.get(node.id)
          const movido = d
            ? ({
                ...node,
                transform: {
                  ...node.transform,
                  // The BASE is moved, not the painted value: if X or Y hang
                  // from the audio, the layer keeps pulsing around the new spot
                  // instead of losing its reaction for having been dragged.
                  // With keyframes, the animated value is moved AT THE PLAYHEAD
                  // and recorded there (auto-key), just as with the slider.
                  x: writeValue(node.transform.x, ahora, acotar(baseAt(node.transform.x, ahora) + d.dx, defX)) as NumberParam,
                  y: writeValue(node.transform.y, ahora, acotar(baseAt(node.transform.y, ahora) + d.dy, defY)) as NumberParam,
                },
              } as LayerNode)
            : node
          // A moved group drags its children along by itself (its container
          // carries them), so there is no need to go down and touch them.
          return isGroup(movido) && !d
            ? { ...movido, children: aplicar(movido.children) }
            : movido
        })

      commit({ layers: aplicar(layers) }, coalesceKey)
    },
    transformNodes: (cambios, coalesceKey = null) => {
      if (cambios.length === 0) return
      const layers = get().layers
      // The same effective selection as in `moveNodes`: a child inside a marked
      // group already travels with it and touching it as well would apply the
      // gesture twice.
      const permitidos = new Set(topLevelIds(layers, new Set(cambios.map((c) => c.id))))
      const porId = new Map(cambios.filter((c) => permitidos.has(c.id)).map((c) => [c.id, c]))
      if (porId.size === 0) return

      const acotar = (v: number, canal: keyof LayerTransform) => {
        const def = TRANSFORM_PARAM_MAP[canal]
        return Math.max(def.min, Math.min(def.max, v))
      }
      const ahora = playhead()

      const aplicar = (nodes: LayerNode[]): LayerNode[] =>
        nodes.map((node) => {
          const c = porId.get(node.id)
          if (!c) {
            return isGroup(node) ? { ...node, children: aplicar(node.children) } : node
          }
          const transform = { ...node.transform }
          if (c.dx !== undefined || c.dy !== undefined) {
            if (c.dx !== undefined) {
              transform.x = writeValue(
                transform.x,
                ahora,
                acotar(baseAt(transform.x, ahora) + c.dx, 'x'),
              ) as NumberParam
            }
            if (c.dy !== undefined) {
              transform.y = writeValue(
                transform.y,
                ahora,
                acotar(baseAt(transform.y, ahora) + c.dy, 'y'),
              ) as NumberParam
            }
          }
          for (const [canal, valor] of Object.entries(c.canales ?? {})) {
            const k = canal as keyof LayerTransform
            transform[k] = writeValue(transform[k], ahora, acotar(valor, k)) as NumberParam
          }
          return { ...node, transform } as LayerNode
        })

      commit({ layers: aplicar(layers) }, coalesceKey)
    },
    resetTransform: () => {
      const id = get().selectedLayerId
      if (!id) return
      commit({ layers: patchNode(id, { transform: DEFAULT_TRANSFORM() }) })
    },

    setTempo: (patch, coalesce = false) =>
      commit({ tempo: { ...get().tempo, ...patch } }, coalesce ? 'tempo' : null),

    addLfo: () => {
      const lfos = get().lfos
      // An id from a counter and not from an index: deleting LFO 2 and creating
      // another cannot give back the same id, or the controls that hung from the
      // deleted one would hook themselves to the new one.
      const usados = lfos.map((l) => Number(l.id.replace(/^lfo/, '')) || 0)
      const n = Math.max(0, ...usados) + 1
      const lfo = DEFAULT_LFO(`lfo${n}`, `LFO ${lfos.length + 1}`)
      commit({ lfos: [...lfos, lfo] })
      return lfo.id
    },
    removeLfo: (id) => {
      const lfos = get().lfos
      // The list is never left empty: see the initial state.
      if (lfos.length <= 1) return
      commit({ lfos: lfos.filter((l) => l.id !== id) })
    },
    setLfo: (id, patch, coalesce = false) =>
      commit(
        { lfos: get().lfos.map((l) => (l.id === id ? { ...l, ...patch } : l)) },
        typeof coalesce === 'string' ? coalesce : coalesce ? `lfo:${id}` : null,
      ),

    setEffectRandom: (id, random) => {
      // Only the TWEAKS are grouped (dragging «Cuánto» is dozens of ticks).
      // Switching on and off are one entry each: with the same key, switching off
      // right after switching on merged with the switch-on and undo skipped the
      // switch-off.
      const nodo = get().selectedLayerId ? findNodeIn(get().layers, get().selectedLayerId!) : null
      const antes = nodo?.effects.find((e) => e.id === id)?.random ?? null
      patchSelectedEffects(
        (effects) => effects.map((e) => (e.id === id ? { ...e, random } : e)),
        antes && random ? `fx:${id}:random` : null,
      )
    },
    setEffectSource: (id, source) =>
      patchSelectedEffects((effects) =>
        effects.map((e) =>
          e.id === id
            ? {
                ...e,
                params: Object.fromEntries(
                  Object.entries(e.params).map(([k, p]) => [k, withSource(p, source)]),
                ),
              }
            : e,
        ),
      ),
    setNodeSource: (source) => {
      const id = get().selectedLayerId
      if (!id) return
      const node = findNodeIn(get().layers, id)
      if (!node) return
      // Channel by channel and not with `Object.fromEntries`: that returns a
      // loose index that can only be forced into a `LayerTransform`, and that
      // cast would stop warning the day a channel is added.
      const transform = { ...node.transform }
      for (const canal of Object.keys(transform) as (keyof LayerTransform)[]) {
        transform[canal] = withSourceNum(transform[canal], source)
      }
      commit({ layers: patchNode(id, { transform }) })
    },

    selectEffects: (selectedEffectIds) => set({ selectedEffectIds }),
    moveEffects: (ids, targetId, before) => {
      const wanted = new Set(ids)
      if (wanted.has(targetId)) return
      patchSelectedEffects((effects) => {
        // The block keeps its relative order within the chain.
        const block = effects.filter((e) => wanted.has(e.id))
        if (block.length === 0) return effects
        const rest = effects.filter((e) => !wanted.has(e.id))
        const at = rest.findIndex((e) => e.id === targetId)
        if (at < 0) return effects
        const index = before ? at : at + 1
        return [...rest.slice(0, index), ...block, ...rest.slice(index)]
      })
    },
    removeSelectedEffects: () => {
      const wanted = new Set(get().selectedEffectIds)
      if (wanted.size === 0) return
      patchSelectedEffects((effects) => effects.filter((e) => !wanted.has(e.id)))
      set({ selectedEffectIds: [] })
    },

    applyChain: (specs) => {
      // New ids always: the engine indexes envelopes and filters by id, so two
      // layers cannot share those of the same preset.
      const effects: EffectInstance[] = specs
        .filter((spec) => EFFECT_MAP[spec.type])
        .map((spec) => ({
          id: nextEffectId(),
          type: spec.type,
          enabled: true,
          // It starts from the registry's values and the preset's go on top:
          // that way a preset saved before the effect gained a new control still
          // applies, and the missing control takes its neutral value.
          // A spec with no `params` (a corrupt preset, someone else's JSON)
          // gives the effect at its neutral values instead of bringing the
          // application down. Controls the preset does not carry come in static:
          // a preset must sound as it was saved, not debut reactions its author
          // never put in.
          params: { ...defaultParams(spec.type, true), ...cloneParams(spec.params ?? {}) },
          // The randomizer travels with the preset, put through the same sieve
          // as when opening a project: an old or foreign preset cannot slip
          // rubbish in.
          random: normalizeEffectRandom(spec.random),
        }))
      patchSelectedEffects(() => effects)
    },
    rollChain: () => {
      const { effects, transform } = randomChain()
      const id = get().selectedLayerId
      if (!id) return
      // Chain and placement in ONE history entry: the dice is a single gesture,
      // and undoing it has to bring everything back at once.
      get().applyChain(effects)
      set({ layers: patchNode(id, { transform }) })
    },

    copyEffects: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      set({ clipboard: { kind: 'effects', effects: node.effects, sourceId: id } })
    },
    copySelection: () => {
      const state = get()
      // With effects selected the effects panel rules; otherwise the layers do.
      const layer = selectedLayer(state)
      if (state.selectedEffectIds.length > 0 && layer) {
        const chosen = layer.effects.filter((e) => state.selectedEffectIds.includes(e.id))
        if (chosen.length > 0) {
          set({ clipboard: { kind: 'effects', effects: chosen, sourceId: layer.id } })
          return
        }
      }
      const picked = topLevelIds(state.layers, new Set(state.selectedLayerIds))
      if (picked.length === 0) return
      // Immutable snapshots: they still hold even if the original is deleted.
      set({
        clipboard: {
          kind: 'nodes',
          nodes: picked.map((id) => findNodeIn(state.layers, id)!),
        },
      })
    },
    pasteClipboard: () => {
      const clip = get().clipboard
      if (!clip) return []

      if (clip.kind === 'effects') {
        if (clip.effects.length === 0) return []
        // It is pasted ON TOP of the chain of ALL the selected layers, each
        // with its own clones: new ids and a deep copy of the band and the
        // shaping (the engine indexes envelopes by id, and sharing the `shape`
        // object would make touching one move the other).
        const targets = new Set(get().selectedLayerIds)
        if (targets.size === 0) return []
        const pasteInto = (list: LayerNode[]): LayerNode[] =>
          list.map((node) => {
            const walked = isGroup(node)
              ? { ...node, children: pasteInto(node.children) }
              : node
            if (!targets.has(node.id)) return walked
            const clones = clip.effects.map((e) => ({
              ...e,
              id: nextEffectId(),
              params: cloneParams(e.params),
            }))
            return { ...walked, effects: [...clones, ...walked.effects] }
          })
        commit({ layers: pasteInto(get().layers) })
        return []
      }

      // Layers/groups: the clones enter at the TOP of the stack and end up
      // selected (ready to be dragged into place).
      const pairs: [string, string][] = []
      const clones = clip.nodes.map((node) => cloneNode(node, pairs))
      commit({
        layers: [...clones, ...get().layers],
        selectedLayerId: clones[0].id,
        selectedLayerIds: clones.map((c) => c.id),
        selectedEffectIds: [],
      })
      return pairs
    },

    // New audio invalidates the previous one's loop region.
    setAudioName: (audioName) =>
      set({ audioName, loopEnabled: false, loopStart: 0, loopEnd: null, duration: 0 }),
    setPlaying: (isPlaying) => set({ isPlaying }),
    setLoopEnabled: (loopEnabled) => set({ loopEnabled }),
    setLoopRange: (loopStart, loopEnd) => set({ loopStart, loopEnd }),
    setDuration: (duration) => set({ duration }),

    setAudioSource: (audioSource) => {
      set({ audioSource })
      guardarEntrada()
    },
    dispatchLive: (event) => {
      set({ live: liveReducer(get().live, event) })
      if (event.type === 'select') guardarEntrada()
    },
    setLiveTrimDb: (liveTrimDb) => {
      set({ liveTrimDb })
      guardarEntrada()
    },
    setLiveDeviceLabel: (liveDeviceLabel) => {
      set({ liveDeviceLabel })
      guardarEntrada()
    },
    setRecording: (recording) => set({ recording }),

    setPreviewQuality: (previewQuality) => {
      set({ previewQuality })
      try {
        localStorage.setItem(QUALITY_KEY, String(previewQuality))
      } catch {
        // With no localStorage the preference is lost, not the session.
      }
    },

    setDeviceLatencyMs: (ms) => {
      const deviceLatencyMs = Math.max(0, Math.min(800, Math.round(ms)))
      set({ deviceLatencyMs })
      try {
        localStorage.setItem(DEVICE_LATENCY_KEY, String(deviceLatencyMs))
      } catch {
        // With no localStorage the preference is lost, not the session.
      }
    },

    setExporting: (isExporting) => set({ isExporting }),
    setGlLost: (glLost) => set({ glLost }),
    setAudioError: (audioError) => set({ audioError }),
    setTrackLufs: (trackLufs) => set({ trackLufs }),
    setExportProgress: (exportProgress) => set({ exportProgress }),

    undo: () => {
      const { past } = get()
      if (past.length === 0) return
      lastCoalesce = null
      const previous = past[past.length - 1]
      set({
        past: past.slice(0, -1),
        future: [snapshot(), ...get().future],
        ...previous,
      })
    },

    hydrate: (doc) => {
      const layers = doc.layers
        ? withRegistryDefaults(normalizeNodes(doc.layers))
        : undefined
      if (layers) bumpUids(layers)
      lastCoalesce = null
      // Sessions saved before multiple selection do not carry it.
      const selectedLayerIds =
        doc.selectedLayerIds ?? (doc.selectedLayerId ? [doc.selectedLayerId] : [])
      set({
        ...doc,
        selectedLayerIds,
        ...(layers ? { layers } : {}),
        // A project older than v7 carries neither of the two, and an `.arproj`
        // from another machine can carry them with any value at all.
        tempo: normalizeTempo(doc.tempo),
        lfos: normalizeLfos(doc.lfos),
        // A project saved before the Balls had a font gets one when its
        // controls are completed: it is registered right here.
        fonts: withEffectFonts(normalizeFonts(doc.fonts), layers ?? get().layers),
        past: [],
        future: [],
        selectedEffectIds: [],
      })
    },

    redo: () => {
      const { future } = get()
      if (future.length === 0) return
      lastCoalesce = null
      const next = future[0]
      set({
        past: pushPast(get().past),
        future: future.slice(1),
        ...next,
      })
    },
  }
})
