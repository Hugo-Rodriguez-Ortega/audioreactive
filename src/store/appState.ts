import { type EffectSpec } from '../effects/random'
import { type Band, type BlendMode, type DropPosition, type EffectInstance, type EffectRandom, type Keyframe, type NodeSpan, type PathPoint, type Group, type Layer, type LayerNode, type LayerTransform, type Lfo, type MaskMode, type RampStop, type Shape, type ShapeKind, type ProjectFont, type Tempo, type VideoClip } from './tree'
import { type DepthAdjust } from './depthAdjust'
import { type LiveEvent, type LiveState } from '../ui/liveAudioState'

import type { Format } from './preferences'
import type { ModSource, ParamTarget } from './modSource'
import type { Guides } from './guides'

/**
 * The "document": the part of the state that belongs to the undo/redo history.
 * The audio (playback) is deliberately left out.
 */
export interface Doc {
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
  /** Magnet, margin and grid. Never part of what is exported. */
  guides: Guides
}

/**
 * The session's single clipboard (not saved). ⌘C copies from whichever panel
 * you are working in: effects if effects are selected, layers if not.
 */
export type Clipboard =
  | { kind: 'effects'; effects: EffectInstance[]; sourceId: string | null }
  | { kind: 'nodes'; nodes: LayerNode[] }

export interface AppState extends Doc {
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
  setShapeText: (key: string, value: string) => void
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
  toggleLayerLocked: (id: string) => void
  /** The isolated node («only this one»). Screen state: not saved, not exported. */
  soloId: string | null
  toggleSolo: (id: string) => void
  setGuides: (patch: Partial<Guides>) => void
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

/** The fields of a node that can be patched, be it layer or group. */
export type NodePatch = Partial<Omit<Layer, 'kind'> & Omit<Group, 'kind'>>
