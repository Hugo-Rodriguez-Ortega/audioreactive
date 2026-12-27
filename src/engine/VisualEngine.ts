import {
  TextureSource,
  UPDATE_PRIORITY,
  Application,
  CanvasTextMetrics,
  Container,
  Sprite,
  Graphics,
  Point,
  Rectangle,
  Text,
  RenderTexture,
  Texture,
  ImageSource,
  VideoSource,
  type Filter,
  type Ticker,
} from 'pixi.js'
import { audioEngine, energyOf } from './audio'
import { fluxOf } from './bands'
import {
  ancestorsOf,
  findNode as findNodeIn,
  isNumberParam,
  mapNode,
  normalizeStops,
} from '../store/tree'

/**
 * Reads one pixel from the canvas to FORCE the GPU to finish what is pending.
 *
 * Without this, timing the drawing of N frames would time what it costs to
 * queue them, which is almost nothing and looks nothing like the real work.
 */
async function leerUnPixel(canvas: HTMLCanvasElement): Promise<void> {
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
  if (gl) {
    const px = new Uint8Array(4)
    ;(gl as WebGLRenderingContext).readPixels(0, 0, 1, 1, 0x1908, 0x1401, px)
    return
  }
  // With no access to the context, `toBlob` does the job too: it also waits for the render.
  await new Promise<void>((r) => canvas.toBlob(() => r()))
}
import {
  useStore,
  isGroup,
  type AudioModulation,
  type EffectInstance,
  type Layer,
  type LayerNode,
  type LayerTransform,
  type Lfo,
  type VideoClip,
  type Modulation,
  type Shape,
  type Tempo,
  DEFAULT_TEMPO,
} from '../store/useStore'
import { findLfo, lfoSignal } from './lfo'
import { clipRange, isPingPongReturn, pingPongAt, positiveMod, videoTimeAt } from './videoTime'
import { isRandomizable, randomSignal, withRandom } from './randomizer'
import { MAX_PASOS as MAX_DELAY_STEPS } from './delayRing'
import { REVERSE_MAX_SECONDS, buildReverseProxy } from './reverseProxy'
import { VideoDepth, depthTexture, requestDepth } from './depth'
import type { DepthAdjust } from '../store/depthAdjust'
import { applySpans, inSpan, spanSignature } from '../store/nodeSpan'
import { baseAt } from '../store/keyframes'
import { buildTimeMap, mapLookup, shapedCurve } from './timeMap'
import { EFFECT_MAP, seedFromId } from '../effects/registry'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS, buildTextStyle, textSignature } from '../text'
import { familyStack, fontGeneration } from '../fonts'
import { clampPan, clampZoom, zoomAt as zoomAtPoint, type ViewState } from './viewport'
import { songClock } from './songClock'
import { cameraPermissionGeneration, cameraPool, setCameraStatus, type CameraStatus } from './cameras'
import { listDevices, permissionState } from './mediaDevices'
import { pickDevice } from './devicePick'
import type { CameraState, ParamState } from '../store/tree'
import {
  IDENTITY_ECHO,
  IDENTITY_TIME,
  IDENTITY_TRAIL,
  type EchoDelta,
  type EffectDef,
  type ParamValues,
  type RenderContext,
  type StaticParams,
} from '../effects/types'
import { TRANSFORM_PARAMS } from '../store/transform'
import { spectrogramClient } from './spectrogramClient'
import { STEM_FPS, STEM_RATE, filaEn, stemFrames, stemsUsados } from './stemFrames'
import { MatteFilter } from './customFilters'
import { effectLevels, effectRaw, gradientOwner, shapeOwner, signalKey, textOwner, transformOwner } from './levels'
import { GRADIENT_FRAGMENT, GRADIENT_PARAMS, LUT_STEPS, buildGradientLut } from '../gradient'
import { makeShader, type ShaderFilter } from './shader'
import {
  decayStep,
  envelopeStep,
  isOnset,
  modulate,
  shapeOutput,
  slowAverageStep,
  trailDecay,
} from './shaping'

/**
 * The videos' time map resolution, in steps per second.
 *
 * At 50, a 4-minute track's spectrogram is ~12,000 FFTs (a couple of seconds, in
 * chunks); at 100 it would be twice that to gain a precision an envelope with a
 * 20 ms attack does not have. The table interpolates between steps.
 */
const TIME_MAP_RATE = 50

/**
 * ONE node's time map, for nodes with speed effects.
 *
 * `table` is the accumulated integral of the speed (see `timeMap.ts`). The
 * PREVIOUS table is kept while the new one is computed: jumping to the identity
 * during the recomputation would make the video lurch every time a slider is
 * touched.
 */
interface TimeMapState {
  key: string
  rate: number
  table: Float64Array | null
  promise: Promise<void> | null
}

/**
 * The active engine. `PixiCanvas` publishes it here at startup so the exporter
 * (which does not live in React's tree) can capture the canvas.
 */
export const engineRef: { current: VisualEngine | null } = { current: null }

const engineSubs = new Set<() => void>()

/**
 * Subscribing to "the engine now exists" (or stopped existing).
 *
 * The engine is created asynchronously, well after the first render, and
 * `engineRef` is a loose object: React has no way of finding out it has been
 * filled. Any figure coming out of the engine and painted in the interface — the
 * graphics card's texture limit, for instance — stayed at the first render's
 * fallback value forever, showing an invented number with total confidence.
 */
export function subscribeEngine(cb: () => void): () => void {
  engineSubs.add(cb)
  return () => {
    engineSubs.delete(cb)
  }
}

/** `PixiCanvas` calls it when publishing or withdrawing the engine. */
export function notifyEngineChanged() {
  for (const cb of engineSubs) cb()
}

/**
 * The filter area of any node with effects: a huge rectangle PixiJS clips to
 * the canvas by itself (`clipToViewport`).
 *
 * Without it, the filter area is the content's bounds — the original image's
 * RECTANGLE — and everything the effect spills outside (a heavy blur on a layer
 * with no background, a glitch, an RGB split) is cut off with a knife right at
 * that edge. Huge on purpose and not "the exact stage": the rect is declared in
 * the node's local coordinates, and a shrunk or rotated group would
 * shrink/rotate a snug rect along with it.
 */
const FILTER_AREA = new Rectangle(-1e5, -1e5, 2e5, 2e5)

/**
 * A node's trail state.
 *
 * It is TWO textures alternating: on each frame the previous accumulation is
 * painted onto the other with less alpha, and the current content on top. It
 * cannot accumulate onto a single texture because reading and writing it in the
 * same pass is undefined in WebGL.
 */
/**
 * What is needed to draw the echo's copies.
 *
 * `frame` stores this frame's node ALREADY composed (with its effect chain
 * applied); the copies are sprites of that same texture placed where the node
 * was at each past instant. It is what makes the echo cost ONE render and N
 * sprites instead of N whole compositions of the node — with the filter chain
 * measured in 2.7, recomposing eight times would multiply by eight a cost that
 * no longer fits a frame's budget.
 */
/**
 * The copy cap. Each one is a stage-sized texture alive at the same time, so the
 * cap is not about drawing but about MEMORY: at 1080×1080 that is ~4.6 MB each.
 * Only the ones needed are created (see `ensureEcho`), so a three-step echo pays
 * for three, not twelve.
 */
const MAX_ECHO_STEPS = 12

/** A snapshot of the layer: how it ended up, and at which song instant. */
interface EchoSlot {
  texture: RenderTexture
  /** The song instant it was taken at. `NaN` = a slot not filled yet. */
  songTime: number
}

/**
 * The echo does not recompute the past: it STORES it.
 *
 * Every `spacing` seconds it archives how the layer ended up — already composed,
 * with its effect chain applied and with whatever video frame it was showing —
 * and each copy draws the snapshot it is assigned. That is what makes the echo
 * replay, WITH A DELAY, everything the layer did, and not just where it went:
 * the audio-modulated effects appear in the copies exactly as they sounded, with
 * no special case, because nobody is recomputing them.
 *
 * The price is that this really is accumulated history, with everything that
 * implies: after the playhead jumps, the echo takes `steps · spacing` to fill
 * up, and when exporting a fragment that starts late, that same stretch has to
 * be drawn silently beforehand (see `echoPreRoll`).
 */
/** The reversed copy of a video stretch (see `reverseProxy`). */
interface Reverso {
  /** Which stretch of which video it is: if it changes, the copy is no good. */
  clave: string
  /** For discarding a copy that finishes being made once it is no longer needed. */
  token: number
  url: string | null
  video: HTMLVideoElement | null
  texture: Texture | null
  listo: boolean
}

interface EchoState {
  slots: EchoSlot[]
  copies: Sprite[]
  /** What is presented in the tree: the copies, siblings of the layer. */
  holder: Container
  width: number
  height: number
  /** When the last snapshot was archived. */
  lastCapture: number
  /** The next slot to write (the ring advances in a circle). */
  next: number
  /** The spacing it was filled at: if it changes, what is stored is no good. */
  spacing: number
}

interface TrailState {
  a: RenderTexture // the accumulator currently visible
  b: RenderTexture // the one being composed
  sprite: Sprite // what PixiJS's tree sees instead of the container
  fade: Sprite // the previous accumulator, drawn with alpha < 1
  holder: Container // wraps `fade`: the root node's alpha does not apply
  width: number
  height: number
}

/**
 * What a GRADIENT layer needs in order to be drawn.
 *
 * The shader paints into a stage-sized texture (`rt`) and what the layer shows
 * is a sprite of that texture. It is done in two steps, and not by putting the
 * filter straight on the displayed sprite, because a filter works in SCREEN
 * space: the placement's rotation and scale would turn the rectangle but not the
 * gradient inside it. Painted into its own texture first, the gradient is placed
 * exactly like a photo.
 */
interface GradientView {
  /** What the layer shows: the texture, centred like an image's sprite. */
  sprite: Sprite
  rt: RenderTexture
  /** A blank stage-sized sprite that only carries the filter. Never in the tree. */
  source: Sprite
  filter: ShaderFilter
  /** The colour table (`buildGradientLut`) the shader samples. */
  lut: ImageSource
  lutCtx: CanvasRenderingContext2D
  lutKey: string
  /** Format and export scale the texture was made for. */
  size: string
  /** Signature of the last thing painted: with static controls, nothing is redone. */
  key: string
}

/** The PixiJS objects that bring a document node to life (layer or group). */
interface LayerView {
  container: Container
  sprite: Sprite | null
  /**
   * A SHAPE layer's drawing. Mutually exclusive with `sprite`: a layer either
   * loads a file or is drawn, never both.
   */
  graphics: Graphics | null
  /**
   * A signature of the last thing drawn into `graphics`.
   *
   * Redrawing a shape means rebuilding its geometry and uploading it again, so
   * it cannot be done every frame «just in case»: with static controls — which
   * is how they are born — the shape never changes and the work would be thrown
   * away entirely. With a modulated control the signature changes on its own and
   * it is redrawn, which is exactly when it is needed.
   */
  shapeKey: string
  /**
   * A written layer's rasterised text. Mutually exclusive with `sprite` and with
   * `graphics`, for the same reason: a layer is of one kind.
   */
  text: Text | null
  /**
   * A signature of the last thing rasterised into `text`.
   *
   * It matters more here than with shapes. Rasterising text means drawing it on
   * a 2D canvas with the typeface and uploading the result to the GPU: it costs
   * considerably more than rebuilding a geometry, and doing it «just in case»
   * every frame would show in the fps with two or three text layers on screen.
   * The signature is computed by `textSignature`, which also quantises the
   * values so that a modulated control's jitter does not trigger an invisible
   * re-rasterisation per frame.
   */
  textKey: string
  /** A gradient layer's drawing. Mutually exclusive with the other kinds. */
  gradient: GradientView | null
  loadedUrl: string | null // which image it currently has loaded
  baseScale: number // the scale that "contains" the image within the format
  filters: Map<string, { type: string; filter: Filter }>
  chainKey: string // a signature of the active chain, so it is not rebuilt every frame
  trail: TrailState | null
  echo: EchoState | null
  /**
   * The node's output to a stable texture. It is needed when the node is a mask
   * or is masked: the clipping filter needs a texture that does NOT change
   * identity every frame (the trail alternates between two).
   */
  offscreen: RenderTexture | null
  offscreenSize: string
  /** The layer's video element, if it is a video layer. The audio clock drives it. */
  video: HTMLVideoElement | null
  /**
   * A camera layer's live camera.
   *
   * NEVER in `video`: a `<video>` holding a camera has infinite duration, and
   * everything that positions videos (stretch, «Velocidad», frame-by-frame
   * export) would do arithmetic with it — `NaN` positions, impossible seeks, the
   * camera paused while exporting. Here nobody touches it: it runs on its own.
   */
  liveVideo: HTMLVideoElement | null
  /**
   * What the camera layer has open (`deviceId|permission generation`), or empty.
   * It avoids reopening the camera on every reconciliation: `syncLayers` also
   * runs when an export starts and ends.
   */
  cameraKey: string
  /** The device requested from the pool, so it can be released. */
  cameraDevice: string | null
  mirror: boolean
  /**
   * The stretch of video that repeats, copied from the node when reconciling.
   *
   * It is cached here rather than looking the node up every frame because
   * `syncVideos` walks the VIEWS, not the tree; the same deal as `loadedUrl`.
   */
  clip: VideoClip | null
  /** Out-and-back looping, copied from the node just like `clip`. */
  pingPong: boolean
  /** The stretch's reversed copy, for the ping-pong's way back (preview only). */
  reverso: Reverso | null
  /**
   * The photo's depth map, painted every frame in STAGE coordinates and aligned
   * with it (see `updateDepthMaps`). Only if some effect on the layer asks for
   * it.
   */
  depth: { rt: RenderTexture; holder: Container; sprite: Sprite; size: string; listo: boolean } | null
  /**
   * A video's map, which has to be rebuilt every frame (`engine/depth.ts`). For
   * photos it is computed once and lives in the module's cache; here it belongs
   * to the layer, because it depends on the frame being shown.
   */
  depthVideo: VideoDepth | null
  /** The layer's map adjustments, copied from the node for the context. */
  depthAdjust: DepthAdjust | null
  /** The original video's texture, to come back to it when the return leg ends. */
  texturaVideo: Texture | null
  /**
   * The video's own clock when LIVE with out-and-back looping, in video seconds.
   *
   * With a file the position comes from song time; live there is no position to
   * go back to, but to know whether it is going out or coming back you have to
   * count how much video has been consumed, at each frame's speed.
   */
  liveClock: number
  /**
   * The video's instantaneous speed on THIS frame (`animate` publishes it).
   *
   * Careful about what it is and is not: the video's expected POSITION always
   * comes from the time map, which is the deterministic part; this only adjusts
   * the element's `playbackRate` so that between corrections the video runs at
   * the right speed instead of chasing it in jumps.
   */
  speedNow: number
  /** The sprite shown in the tree when the node is clipped. */
  present: Sprite | null
  matte: MatteFilter | null
  matteSource?: TextureSource
  /**
   * This node's ALREADY MODULATED placement on the last frame drawn.
   *
   * It is kept because there is a question that can only be answered by looking
   * at what was really painted: how far a node has to move to follow the mouse.
   * If the node hangs from a rotated or scaled group, a screen pixel is not one
   * of its pixels, and the conversion needs its parents' EFFECTIVE rotation and
   * scale — which can come from the audio and not from the document.
   *
   * It is a snapshot of the previous frame, not the current one, and that is
   * fine: at 60 fps the difference is smaller than the shake of a hand.
   */
  placed: Record<keyof LayerTransform, number> | null
  /**
   * Which PixiJS object represents the node RIGHT NOW: its container, the
   * trail's sprite or the clipping one. `syncLevel` decides according to what is
   * there, and `animate` needs it in order to put this frame's opacity on it
   * without resolving the same chain of cases again.
   */
  surface: Container | null
}

/**
 * The controls that are NOT numbers, as an effect sees them.
 *
 * They are not modulated and do not change from one frame to the next, so there
 * is no signal chain to walk here: the document is read and, if the project does
 * not carry the control, it falls back to what the registry declares. An effect
 * with no controls of this kind never even notices — `apply` can ignore the
 * argument.
 *
 * It is a facade with methods, and not the raw object, so the effect does not
 * have to narrow types nor handle the "it is missing" case: it asks for a ramp
 * and receives a usable ramp, always.
 */
function staticParams(fx: EffectInstance, def: EffectDef): StaticParams {
  const declarado = (key: string) => def.params.find((p) => p.key === key)
  return {
    ramp(key) {
      const state = fx.params[key]
      if (state?.kind === 'ramp') return state.stops
      return normalizeStops(declarado(key)?.defaultStops)
    },
    text(key) {
      const state = fx.params[key]
      if (state?.kind === 'text') return state.value
      return declarado(key)?.defaultText ?? ''
    },
  }
}

/** 0 = no cap: one frame per screen refresh. */
const ACTIVE_FPS = 0
const IDLE_FPS = 10
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const

/** Nodes switched off by the eye, their own or a parent group's. */
function hiddenIds(nodes: LayerNode[], off = false, out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    const hidden = off || !n.visible
    if (hidden) out.add(n.id)
    if (isGroup(n)) hiddenIds(n.children, hidden, out)
  }
  return out
}

/**
 * The visual engine.
 *
 * It draws a STACK of layers: each with its image, its effect chain, its opacity
 * and its blend mode. Each effect is modulated with its own equaliser range and
 * its own audio sensitivity.
 *
 * The declarative state lives in the store; here it is only reconciled
 * (`syncLayers`) and animated (`update`, which reads the store every frame so as
 * to cache nothing that could go stale).
 */
export class VisualEngine {
  readonly app = new Application()
  private root = new Container()
  private views = new Map<string, LayerView>()
  private placeholder: Graphics | null = null
  private t = 0 // accumulated time (for the placeholder's animation)

  /**
   * The SONG instant being drawn. It is not the same as `t`, which is the
   * accumulated internal clock: `t` always runs, while this one stands still on
   * pause, jumps when scrubbing and, in the offline render, is the instant the
   * exporter dictates.
   *
   * It is what the LFOs read, and that is why the exported video comes out
   * identical to what was on screen: the same song instant is drawn, not the
   * same number of frames since anything started.
   */
  private songTime = 0
  /**
   * The song instant stems are read at while the paused scrub warms the
   * envelopes up step by step; `null` means «the frame being drawn».
   */
  private stemClock: number | null = null
  /** The song instant the exporter dictates while the render lasts. */
  private offlineTime = 0
  /** The document's beat and oscillators, re-read on every frame. */
  private tempo: Tempo = DEFAULT_TEMPO()
  /** For discarding reversed copies that finish once they are no longer needed. */
  private reversoToken = 0
  /** Which spanned nodes were inside at the last reconciliation. */
  private spanFirma = ''
  /** The ones currently outside their span (not visible: a click does not pick them). */
  private fueraDeTramo = new Set<string>()

  /** Is the node outside its span at this instant? */
  isOutOfSpan(id: string): boolean {
    return this.fueraDeTramo.has(id)
  }

  /**
   * The tree with the spans applied at the current song instant.
   *
   * Live they are not applied: there is no song, and the live clock starts when
   * it is switched on, so a cut at second 30 would mean nothing.
   */
  private conTramos(nodes: LayerNode[]): LayerNode[] {
    return audioEngine.liveActive ? nodes : applySpans(nodes, this.songTime)
  }

  private firmaTramos(nodes: LayerNode[]): string {
    return audioEngine.liveActive ? '' : spanSignature(nodes, this.songTime)
  }
  private lfos: readonly Lfo[] = []
  /** The last font generation seen, to know when to throw the metrics away. */
  private generacionFuentes = -1
  private fitScale = 1 // the scale that "fits" it into the viewport
  private viewZoom = 1 // the user's zoom over that fit
  /**
   * The view's pan, in screen pixels, from the viewport's centre to the canvas's
   * centre. Like the zoom, it belongs to the screen and not to the project: it is
   * neither saved nor entered in the history. The arithmetic lives in
   * `viewport.ts`.
   */
  private viewPanX = 0
  private viewPanY = 0
  /**
   * The PREVIEW's quality (1 = native, 0.5 = half, 0.25 = a quarter).
   *
   * Every filter is a full-screen pass, and the preview draws at the format's
   * resolution MULTIPLIED by the screen's density: on a 1080p over a Retina that
   * is 3840×2160 per pass. With a chain of six effects that does not hold up at
   * 60 fps. Lowering this only affects what you see while working — the export
   * always uses its own resolution.
   */
  private previewQuality = 1
  /** True while the exporter is in charge: nobody else should touch the resolution. */
  private exporting = false
  // In offline mode the exporter is in charge: nobody syncs videos on their own.
  private offline = false
  /**
   * The export's supersampling: everything is drawn at this factor and scaled
   * down at the end. It is what made the preview look better than the file — a
   * Retina screen already draws at double and scales down when displaying.
   */
  private exportScale = 1
  // Each effect's envelope (smoothed value), between frames.
  private envelopes = new Map<string, number>()
  // Preview while paused: if a scrub arrives while another is being computed,
  // the last instant asked for is noted and served when it finishes.
  private previewBusy = false
  private previewQueued: number | null = null
  // For beat mode only: the slow average to compare against, and the instant of
  // the last trigger (so it does not fire a hundred times on the same kick).
  private slowAverages = new Map<string, number>()
  private lastOnsets = new Map<string, number>()
  /** The time map per node with speed effects (see `TimeMapState`). */
  private timeMaps = new Map<string, TimeMapState>()
  /**
   * The offline spectrogram, cached for the time maps.
   *
   * Rebuilding it costs seconds; rebuilding a map from it costs nothing. With
   * the cache, dragging the effect's slider recomputes only the envelope and the
   * integral, not the twelve thousand FFTs.
   */
  private specCache: {
    key: string
    promise: Promise<{ rows: Uint8Array[]; sampleRate: number }>
  } | null = null

  async init(host: HTMLDivElement) {
    await this.app.init({
      background: useStore.getState().canvasColor,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      // Without this, the browser may clear the buffer after painting and the
      // frame exported to PNG/JPEG would come out black.
      preserveDrawingBuffer: true,
      // Our own filters (threshold, dropping whites, paths) are written in GLSL
      // only: we force WebGL so it does not try to use them with WebGPU.
      preference: 'webgl',
    })
    host.appendChild(this.app.canvas)

    // The stack's order is applied by zIndex, not by insertion order.
    this.root.sortableChildren = true
    this.app.stage.addChild(this.root)

    this.placeholder = new Graphics()
    this.app.stage.addChild(this.placeholder)

    this.app.ticker.add(this.update)
    // Pixi asks for the next frame only after its listeners return, so a single
    // throw would freeze the canvas until reload. Both listeners are guarded.
    this.app.ticker.remove(this.app.render, this.app)
    this.app.ticker.add(this.draw, this, UPDATE_PRIORITY.LOW)
    for (const type of ACTIVITY) window.addEventListener(type, this.wake, { capture: true, passive: true })
    // Speed tables depend on control values, which do not trigger `syncLayers`.
    this.stopTimeWatch = useStore.subscribe((now, before) => {
      this.wake()
      if (
        now.layers === before.layers &&
        now.tempo === before.tempo &&
        now.lfos === before.lfos &&
        now.duration === before.duration
      )
        return
      clearTimeout(this.timeMapTimer)
      this.timeMapTimer = setTimeout(() => this.syncTimeMaps(useStore.getState().layers), 150)
    })
    this.resize()
  }

  /**
   * The maximum pixels per side this GPU allows. Going over does not give a
   * clear error: the textures come out black or the context falls over.
   */
  get maxTextureSize(): number {
    const gl = (this.app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl
    return gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096
  }

  /** Changes the stage's colour (the canvas's background). */
  setCanvasColor(color: string) {
    this.app.renderer.background.color = color
  }

  /**
   * Reconciles the layer stack with the document: it creates and destroys
   * containers, loads the images that changed, adjusts opacity/blend/order and
   * rebuilds the filter chains that need it.
   *
   * It is called on EVERY document change (including dragging a slider), so
   * everything expensive is guarded by a "did it change?" check.
   */
  syncLayers(nodes: LayerNode[]) {
    // 0. The spans within the song: whatever is outside its own at this instant
    // is reconciled as hidden (see `nodeSpan`). The fingerprint is noted so
    // `step` knows when it is needed again.
    this.spanFirma = this.firmaTramos(nodes)
    const conTramos = this.conTramos(nodes)
    this.fueraDeTramo = new Set()
    if (conTramos !== nodes) {
      const walk = (list: LayerNode[]) => {
        for (const n of list) {
          if (n.span && !inSpan(n.span, this.songTime)) this.fueraDeTramo.add(n.id)
          if (isGroup(n)) walk(n.children)
        }
      }
      walk(nodes)
    }
    nodes = conTramos

    // 1. Out go the views of nodes that no longer exist at ANY level.
    const live = new Set<string>()
    const collect = (list: LayerNode[]) => {
      for (const node of list) {
        live.add(node.id)
        if (isGroup(node)) collect(node.children)
      }
    }
    collect(nodes)
    const dead = [...this.views].filter(([id]) => !live.has(id))
    if (dead.length > 0) {
      // Before destroying anything, detach the LIVE views' surfaces from the
      // tree: they can hang from a dead container (undoing a grouping leaves the
      // child alive but kills the group) and `destroy({children: true})` would
      // take them down with it. `syncLevel` puts them back afterwards.
      for (const [id, view] of this.views) {
        if (!live.has(id)) continue
        view.container.parent?.removeChild(view.container)
        view.present?.parent?.removeChild(view.present)
        view.trail?.sprite.parent?.removeChild(view.trail.sprite)
        view.echo?.holder.parent?.removeChild(view.echo.holder)
      }
      for (const [id, view] of dead) {
        // The camera first: the sprite would go with the container, but the
        // track would stay open and the camera's light on.
        this.dropCamera(view)
        this.dropReverso(view)
        this.dropDepth(view)
        this.dropTrail(view)
        this.dropEcho(view)
        this.dropOffscreen(view)
        view.present?.destroy()
        view.matte?.destroy()
        view.graphics?.destroy()
        this.dropGradient(view)
        // The image's or video's texture goes with the children too: unless it
        // is asked for explicitly, PixiJS leaves the texture alive on the GPU
        // and the deleted layer keeps taking up memory until the page
        // reloads.
        view.container.destroy({ children: true, texture: true, textureSource: true })
        for (const { filter } of view.filters.values()) filter.destroy()
        this.views.delete(id)
      }
    }

    // 2. Registering or updating the rest, level by level.
    this.syncLevel(nodes, this.root)
    // Once, over the whole tree: it drops the maps of whatever it does not see.
    this.syncTimeMaps(nodes)

    // The teaser circle only while nothing is set up.
    if (this.placeholder) this.placeholder.visible = nodes.length === 0

    // Release the envelopes and levels of whatever no longer exists. There are
    // two kinds of signal owner: an effect (`fx3`) and a node's placement
    // (`tr:ly1`).
    const liveOwners = new Set<string>()
    const collectFx = (list: LayerNode[]) => {
      for (const node of list) {
        liveOwners.add(transformOwner(node.id))
        liveOwners.add(shapeOwner(node.id))
        liveOwners.add(textOwner(node.id))
        liveOwners.add(gradientOwner(node.id))
        for (const e of node.effects) liveOwners.add(e.id)
        if (isGroup(node)) collectFx(node.children)
      }
    }
    collectFx(nodes)
    // The key is `<owner>:<control>`, and the owner can carry a colon inside
    // (`tr:ly1:scale`), so it is split at the LAST one.
    const stale = (key: string) => !liveOwners.has(key.slice(0, key.lastIndexOf(':')))
    for (const map of [this.envelopes, this.slowAverages, this.lastOnsets, effectLevels, effectRaw]) {
      for (const key of map.keys()) {
        if (stale(key)) map.delete(key)
      }
    }
  }

  /** Reconciles one level of the tree inside its parent container. */
  private syncLevel(nodes: LayerNode[], parent: Container) {
    const { format } = useStore.getState()

    nodes.forEach((node, i) => {
      const view = this.views.get(node.id) ?? this.createView(node.id)

      // A hidden mask does not clip: it behaves as if it were not there.
      const masking = !!node.maskMode && node.visible && i + 1 < nodes.length
      const above = i > 0 ? nodes[i - 1] : null
      const maskedBy = above?.maskMode && above.visible ? above : null

      const hasTrail = node.effects.some(
        (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'trail',
      )
      // Mask and masked both need output to a texture; the trail already has one.
      const needsOffscreen = masking || !!maskedBy
      if (needsOffscreen) this.ensureOffscreen(view, format)
      else this.dropOffscreen(view)

      if (hasTrail) this.ensureTrail(view)
      else this.dropTrail(view)

      // Which object represents the node in PixiJS's tree.
      let surface: Container
      if (masking) {
        // It is not drawn: it only feeds the clipping of the one below.
        this.present(view, parent, null)
        surface = view.container
      } else if (maskedBy) {
        surface = this.ensureMatte(view, parent, maskedBy)
      } else if (hasTrail) {
        surface = view.trail!.sprite
        this.present(view, parent, surface)
      } else {
        surface = view.container
        this.present(view, parent, surface)
      }

      // Opacity is NO longer set here: it is a placement channel and can react
      // to the audio, so `animate` sets it on every frame. Here only WHERE to
      // set it is noted.
      view.surface = surface
      // CAREFUL: never `visible = false` to hide a mask. `render()` discards
      // invisible containers, so its texture would come out empty and clip
      // nothing. To keep it from being drawn it is enough that it is out of the
      // tree, which `present()` already takes care of.
      surface.visible = node.visible
      surface.blendMode = node.blend
      // Index 0 of the document is drawn on TOP: in PixiJS, a higher zIndex.
      surface.zIndex = nodes.length - i

      if (view.trail && surface !== view.trail.sprite) {
        // If the trail is not the surface, its sprite only feeds textures: it
        // has to be rendered clean, without the node's opacity or blend.
        view.trail.sprite.alpha = 1
        view.trail.sprite.blendMode = 'normal'
      }

      if (surface !== view.container) {
        // Opacity and blending are carried by the surface: if they stayed on
        // the container as well they would be applied twice.
        view.container.alpha = 1
        view.container.blendMode = 'normal'
        view.container.visible = true
      }

      if (isGroup(node)) {
        // A pivot at the stage's centre makes scaling or rotating the group
        // turn around the centre, not the top-left corner.
        view.container.pivot.set(format.width / 2, format.height / 2)
        view.container.sortableChildren = true
        this.syncLevel(node.children, view.container)
      } else {
        view.clip = node.clip
        view.pingPong = node.pingPong
        /*
          A layer is of ONE kind: file, shape or text. Changing kind has to
          release the previous kind's belongings — otherwise the `Graphics` of a
          shape turned into text would stay drawn underneath, alive and with
          nobody pointing at it, and neither the panel nor the tree would say a
          word.
        */
        if (node.mediaType === 'shape') {
          // A shape has no file to load. If the layer CAME from one it still
          // has to be released: `loadMedia(null)` destroys sprite, texture and
          // video, which would otherwise stay alive with nobody pointing at
          // them.
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropCamera(view)
          this.dropText(view)
          this.dropGradient(view)
          this.syncShape(view)
        } else if (node.mediaType === 'text') {
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropCamera(view)
          this.dropShape(view)
          this.dropGradient(view)
          this.syncText(view)
        } else if (node.mediaType === 'gradient') {
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropCamera(view)
          this.dropShape(view)
          this.dropText(view)
          this.syncGradient(view)
        } else if (node.mediaType === 'camera') {
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropShape(view)
          this.dropText(view)
          this.dropGradient(view)
          this.syncCamera(view, node.id, node.camera)
        } else {
          this.dropCamera(view)
          this.dropShape(view)
          this.dropText(view)
          this.dropGradient(view)
          if (node.imageUrl !== view.loadedUrl) {
            this.loadMedia(view, node.imageUrl, node.mediaType)
          }
        }
      }

      this.syncFilters(view, node)
    })
  }

  /**
   * Leaves EXACTLY `surface` as the node's representative in `parent` (or none
   * with `null`), taking the other two candidates out of the tree.
   */
  private present(view: LayerView, parent: Container, surface: Container | null) {
    for (const candidate of [view.container, view.trail?.sprite, view.present]) {
      if (candidate && candidate !== surface && candidate.parent) {
        candidate.parent.removeChild(candidate)
      }
    }
    if (surface && surface.parent !== parent) parent.addChild(surface)
  }

  /** The stable texture the node is rendered into every frame. */
  private ensureOffscreen(view: LayerView, format: { width: number; height: number }) {
    // The scale is part of the signature: changing it means rebuilding the texture.
    const size = `${format.width}x${format.height}@${this.exportScale}`
    if (view.offscreen && view.offscreenSize === size) return
    view.offscreen?.destroy(true)
    view.offscreen = RenderTexture.create({
      width: format.width,
      height: format.height,
      resolution: this.exportScale,
    })
    view.offscreenSize = size
    // The texture changed identity: the filter sampling it is no longer valid.
    this.dropMatte(view)
  }

  private dropMatte(view: LayerView) {
    if (view.present) view.present.filters = []
    view.matte?.destroy()
    view.matte = null
  }

  private dropOffscreen(view: LayerView) {
    if (!view.offscreen) return
    view.offscreen.destroy(true)
    view.offscreen = null
    view.offscreenSize = ''
  }

  /** The sprite of the content clipped by the mask above's texture. */
  private ensureMatte(view: LayerView, parent: Container, mask: LayerNode): Container {
    const maskView = this.views.get(mask.id)
    const matteTexture = maskView?.offscreen
    if (!view.offscreen || !matteTexture) {
      // There are no textures yet (first frame): it is drawn unclipped.
      this.present(view, parent, view.container)
      return view.container
    }

    if (!view.present) view.present = new Sprite()
    view.present.texture = view.offscreen
    // Another layer became the mask: the filter still samples the previous one.
    if (view.matte && view.matteSource !== matteTexture.source) this.dropMatte(view)
    if (!view.matte) {
      view.matte = new MatteFilter(
        matteTexture.source,
        mask.maskMode === 'luma',
        mask.maskInvert,
      )
      view.present.filters = [view.matte]
      view.matteSource = matteTexture.source
    } else {
      view.matte.luma = mask.maskMode === 'luma'
      view.matte.invert = mask.maskInvert
    }
    this.present(view, parent, view.present)
    return view.present
  }

  private createView(id: string): LayerView {
    const container = new Container()
    this.root.addChild(container)
    const view: LayerView = {
      container,
      sprite: null,
      graphics: null,
      shapeKey: '',
      text: null,
      textKey: '',
      gradient: null,
      loadedUrl: null,
      baseScale: 1,
      filters: new Map(),
      chainKey: '',
      trail: null,
      echo: null,
      offscreen: null,
      offscreenSize: '',
      video: null,
      liveVideo: null,
      cameraKey: '',
      cameraDevice: null,
      mirror: false,
      clip: null,
      pingPong: false,
      reverso: null,
      texturaVideo: null,
      depth: null,
      depthVideo: null,
      depthAdjust: null,
      liveClock: 0,
      speedNow: 1,
      present: null,
      matte: null,
      surface: null,
      placed: null,
    }
    this.views.set(id, view)
    return view
  }

  /**
   * Prepares a node's trail and returns the sprite that represents it.
   *
   * The container LEAVES PixiJS's tree: from here on it is drawn by hand into
   * the accumulating texture, and what is seen in its place is the sprite.
   */
  private ensureTrail(view: LayerView): Sprite {
    const { format } = useStore.getState()
    if (!view.trail) {
      const make = () =>
        RenderTexture.create({
          width: format.width,
          height: format.height,
          resolution: this.exportScale,
        })
      const fade = new Sprite()
      const holder = new Container()
      holder.addChild(fade)
      const trail: TrailState = {
        a: make(),
        b: make(),
        sprite: new Sprite(),
        fade,
        holder,
        width: format.width,
        height: format.height,
      }
      trail.sprite.texture = trail.a
      view.trail = trail
    }
    return view.trail.sprite
  }

  /** Removes the trail and frees its textures. */
  /**
   * Gets the echo's ring ready for however many steps are needed.
   *
   * The ring GROWS but does not shrink: «Pasos» can be modulated by the audio
   * and change several times a second, and destroying and recreating textures at
   * that rate would be worse than keeping one or two extra. It is only rebuilt
   * entirely if the stage's format changes.
   */
  private ensureEcho(
    view: LayerView,
    format: { width: number; height: number },
    pasos: number,
  ): EchoState {
    const quiere = Math.min(MAX_ECHO_STEPS, Math.max(1, pasos)) + 1
    const state = view.echo
    if (state && state.width === format.width && state.height === format.height) {
      while (state.slots.length < quiere) {
        state.slots.push({
          texture: RenderTexture.create({ width: format.width, height: format.height }),
          songTime: Number.NaN,
        })
      }
      while (state.copies.length < quiere - 1) {
        const s = new Sprite()
        s.visible = false
        state.holder.addChild(s)
        state.copies.push(s)
      }
      return state
    }

    this.dropEcho(view)
    const holder = new Container()
    const slots: EchoSlot[] = []
    const copies: Sprite[] = []
    for (let i = 0; i < quiere; i++) {
      slots.push({
        texture: RenderTexture.create({ width: format.width, height: format.height }),
        songTime: Number.NaN,
      })
    }
    for (let i = 0; i < quiere - 1; i++) {
      const s = new Sprite()
      s.visible = false
      holder.addChild(s)
      copies.push(s)
    }
    view.echo = {
      slots,
      copies,
      holder,
      width: format.width,
      height: format.height,
      lastCapture: Number.NaN,
      next: 0,
      spacing: Number.NaN,
    }
    return view.echo
  }

  private dropEcho(view: LayerView) {
    const e = view.echo
    if (!e) return
    e.holder.parent?.removeChild(e.holder)
    // The sprites do NOT own their texture (they share it with the ring), so
    // they are destroyed without it and the textures are released separately.
    e.holder.destroy({ children: true })
    for (const slot of e.slots) slot.texture.destroy(true)
    view.echo = null
  }

  /** Forgets what was archived: the old no longer joins up with the new. */
  private resetEcho(state: EchoState, spacing: number) {
    for (const slot of state.slots) slot.songTime = Number.NaN
    state.lastCapture = Number.NaN
    state.next = 0
    state.spacing = spacing
  }

  /**
   * Archives the layer if it is due, and places the copies.
   *
   * The copies are NOT repositioned: the snapshot already carries where the
   * layer was, how its effects stood and which frame it was showing. They are
   * drawn as they are, centred, and the only things applied to them are the fade
   * and — if asked for — the per-step scale, which is the one ornament left.
   */
  private drawEcho(
    view: LayerView,
    echo: EchoDelta,
    format: { width: number; height: number },
  ) {
    const pasos = Math.max(0, Math.min(MAX_ECHO_STEPS, Math.round(echo.steps)))
    const state = this.ensureEcho(view, format, pasos)
    const ahora = this.songTime
    const spacing = Math.max(0.01, echo.spacing)

    // What is archived stops being valid if the spacing changes (the snapshots
    // would be out of time) or if the clock jumped: a scrub, or the start of an
    // offline render in the middle of the track.
    const salto =
      !Number.isFinite(state.lastCapture) ||
      ahora < state.lastCapture ||
      ahora - state.lastCapture > spacing * (pasos + 2)
    if (state.spacing !== spacing || salto) this.resetEcho(state, spacing)

    if (!Number.isFinite(state.lastCapture) || ahora - state.lastCapture >= spacing) {
      const slot = state.slots[state.next]
      this.app.renderer.render({ container: view.container, target: slot.texture, clear: true })
      slot.songTime = ahora
      state.next = (state.next + 1) % state.slots.length
      state.lastCapture = ahora
    }

    for (const [i, copia] of state.copies.entries()) {
      const n = i + 1
      if (n > pasos) {
        copia.visible = false
        continue
      }
      // The snapshot from `n` steps ago: it walks back through the ring from
      // the last one written. If it has not filled up yet (the echo has just
      // started or there was a jump), that copy is simply not drawn — better
      // than showing a snapshot from another moment.
      const idx = (state.next - 1 - n + state.slots.length * 2) % state.slots.length
      const slot = state.slots[idx]
      if (!Number.isFinite(slot.songTime)) {
        copia.visible = false
        continue
      }
      copia.visible = true
      copia.texture = slot.texture
      copia.anchor.set(0.5)
      copia.position.set(format.width / 2, format.height / 2)
      const escala = Math.pow(echo.scale, n)
      copia.scale.set(escala, escala)
      copia.alpha = Math.pow(echo.decay, n)
    }
  }

  /**
   * How many seconds of past the echo needs in order to be full.
   *
   * The exporter uses it to draw that stretch silently BEFORE the range's first
   * frame: without it, exporting from minute 2 would start with an empty echo
   * that filled up in plain sight, which is not what the preview shows.
   */
  echoPreRoll(): number {
    let max = 0
    const numero = (p: ParamState | undefined) => (p && isNumberParam(p) ? p.base : 0)
    const walk = (nodes: LayerNode[]) => {
      for (const node of nodes) {
        // «Duplicar»'s staggered delay stores the past too, and it can sit
        // inside a group: its ring needs the same filling time as the echo.
        for (const fx of node.effects) {
          if (!fx.enabled || fx.type !== 'duplicate') continue
          const retardo = numero(fx.params.delay)
          if (retardo <= 0.005) continue
          const dir = Math.round(numero(fx.params.delayDir))
          const tramos = Math.round(numero(dir < 2 ? fx.params.columns : fx.params.rows)) - 1
          max = Math.max(max, (Math.min(MAX_DELAY_STEPS, Math.max(0, tramos)) + 1) * retardo)
        }
        if (isGroup(node)) {
          walk(node.children)
          continue
        }
        for (const fx of node.effects) {
          if (!fx.enabled || EFFECT_MAP[fx.type]?.kind !== 'echo') continue
          const pasos = fx.params.steps
          const sep = fx.params.spacing
          const n = pasos && isNumberParam(pasos) ? pasos.base : 0
          const s = sep && isNumberParam(sep) ? sep.base : 0
          max = Math.max(max, Math.min(MAX_ECHO_STEPS, n) * s)
        }
      }
    }
    walk(useStore.getState().layers)
    return max
  }

  private dropTrail(view: LayerView) {
    const t = view.trail
    if (!t) return
    t.sprite.parent?.removeChild(t.sprite)
    t.sprite.destroy()
    t.holder.destroy({ children: true })
    t.a.destroy(true)
    t.b.destroy(true)
    view.trail = null
  }

  /**
   * One frame of trail: what has accumulated is faded and the present is painted
   * on top.
   *
   * `seconds` is how long the trail takes to die out. It is turned into a
   * per-frame alpha with an exponential decay that TAKES `dt` INTO ACCOUNT: that
   * is why the same setting lasts the same at 24 as at 60 fps. With a fixed
   * per-frame alpha, the same trail lasted twice as long when the frame rate was
   * halved.
   *
   * The 4 in the exponent is how many time constants count as died out
   * (e⁻⁴ ≈ 2 % of what was there).
   */
  private drawTrail(
    view: LayerView,
    seconds: number,
    dt: number,
    zoomPerSecond: number,
    spinPerSecond: number,
  ) {
    const t = view.trail
    if (!t) return
    const { format } = useStore.getState()
    const renderer = this.app.renderer
    t.fade.texture = t.a
    t.fade.alpha = trailDecay(seconds, dt)
    // The trail is repainted transformed: since each step starts from the
    // previous accumulation, a tiny zoom repeated produces the infinite tunnel.
    // Both are per second, not per frame, so as not to depend on the fps.
    t.fade.anchor.set(0.5)
    t.fade.position.set(format.width / 2, format.height / 2)
    t.fade.scale.set(Math.pow(zoomPerSecond, dt))
    t.fade.rotation = (spinPerSecond * dt * Math.PI) / 180
    renderer.render({ container: t.holder, target: t.b, clear: true })
    renderer.render({ container: view.container, target: t.b, clear: false })

    // They are swapped: what was just composed becomes what is seen.
    const previous = t.a
    t.a = t.b
    t.b = previous
    t.sprite.texture = t.a

  }

  /** Rebuilds the trail textures when the stage format or the scale changes. */
  private refreshTrails() {
    const { format } = useStore.getState()
    for (const view of this.views.values()) {
      const t = view.trail
      const igual =
        t && t.width === format.width && t.height === format.height &&
        t.a.source.resolution === this.exportScale
      if (!t || igual) continue
      const make = () =>
        RenderTexture.create({
          width: format.width,
          height: format.height,
          resolution: this.exportScale,
        })
      const viejaA = t.a
      const viejaB = t.b
      t.a = make()
      t.b = make()
      // The accumulation is NOT thrown away: it is rendered rescaled into the
      // new texture. It used to be destroyed outright and the trail vanished
      // entirely right when exporting (the resolution change rebuilds the
      // textures): the PNG or the video started with no trail even though it was
      // on screen.
      const puente = new Sprite(viejaA)
      puente.width = format.width
      puente.height = format.height
      this.app.renderer.render({ container: puente, target: t.a, clear: true })
      puente.destroy()
      viejaA.destroy(true)
      viejaB.destroy(true)
      t.width = format.width
      t.height = format.height
      t.sprite.texture = t.a
    }
    // The mask textures are stage-sized too.
    for (const view of this.views.values()) {
      if (view.offscreen) this.ensureOffscreen(view, format)
    }
  }

  /**
   * Gets a shape layer's drawing surface ready.
   *
   * It only creates the `Graphics`; what is painted inside is decided by
   * `drawShape` on every frame, because it depends on the ALREADY modulated
   * values and those are not known when reconciling.
   */
  private syncShape(view: LayerView) {
    if (view.graphics) return
    const g = new Graphics()
    // Centred on the stage, like an image's sprite: the shape is drawn around
    // its own origin and what places it is the node's «Colocación» block. If it
    // were drawn in the corner, scaling or rotating it would do so around a
    // point that is not its centre.
    const { format } = useStore.getState()
    g.position.set(format.width / 2, format.height / 2)
    view.container.addChild(g)
    view.graphics = g
    view.shapeKey = ''
  }

  /**
   * Redraws a layer's shape if anything has changed.
   *
   * The signature includes the format because the sizes are a % of the stage's
   * short side: when the format changes the geometry has to be rebuilt even if
   * the controls are exactly the same.
   */
  private drawShape(view: LayerView, node: Layer, dt: number, frozen: boolean) {
    const g = view.graphics
    const estado = node.shape
    if (!g || !estado) return
    const def = SHAPE_MAP[estado.kind]
    if (!def) return

    const { format } = useStore.getState()
    const values: Record<string, number> = {}
    for (const p of def.params) {
      const state = estado.params[p.key]
      // As with the effects: a control the project does not carry (or that is
      // not a number) falls back to its neutral value instead of leaving a
      // gap.
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const signal = this.signalOf(signalKey(shapeOwner(node.id), p.key), state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
    }

    const key = `${estado.kind}|${format.width}x${format.height}|${def.params
      .map((p) => values[p.key].toFixed(3))
      .join(',')}|${estado.points ? JSON.stringify(estado.points) : ''}`
    if (key === view.shapeKey) return
    view.shapeKey = key

    g.clear()
    def.draw(g, values, { width: format.width, height: format.height, points: estado.points })
  }

  /** Releases a shape's drawing (the layer has stopped being one). */
  private dropShape(view: LayerView) {
    if (!view.graphics) return
    view.graphics.destroy()
    view.graphics = null
    view.shapeKey = ''
  }

  /**
   * Leaves a layer's camera open (or whatever has to be shown in its place).
   *
   * Idempotent by key: if it already has THAT camera open with THAT permission,
   * it does nothing beyond noting the mirroring. Changing camera, or permission
   * being granted (`activateCamera` raises the generation), changes the key and
   * reopens.
   */
  private syncCamera(view: LayerView, nodeId: string, cam: CameraState | null) {
    view.mirror = !!cam?.mirror
    if (!cam) {
      this.dropCamera(view)
      return
    }
    const clave = `${cam.deviceId}|${cameraPermissionGeneration()}`
    if (view.cameraKey === clave) return
    this.dropCamera(view)
    view.cameraKey = clave
    void this.openCameraFor(view, nodeId, cam, clave)
  }

  private async openCameraFor(view: LayerView, nodeId: string, cam: CameraState, clave: string) {
    const vigente = () => view.cameraKey === clave && !view.container.destroyed
    setCameraStatus(nodeId, 'connecting')

    /*
      Primero, qué cámara y con qué permiso.

      El id guardado cambia entre ordenadores; el nombre no, así que se busca
      por los dos. Las etiquetas solo llegan con permiso: sin ellas no se puede
      saber si la cámara falta o simplemente no se ve, y tampoco se abre sola —
      el navegador solo pregunta tras un clic, y eso lo pone «Activar».
    */
    const { devices, labelsKnown } = await listDevices('videoinput')
    const permiso = await permissionState('camera')
    if (!vigente()) return
    const { device, match } = pickDevice(cam, devices)
    if (permiso === 'denied') return this.cameraUnavailable(view, nodeId, 'denied')
    if (!labelsKnown && permiso !== 'granted') {
      return this.cameraUnavailable(view, nodeId, 'needs-permission')
    }
    if (!device && match === 'none') return this.cameraUnavailable(view, nodeId, 'missing')
    const deviceId = device?.deviceId ?? cam.deviceId

    let stream: MediaStream
    try {
      stream = await cameraPool.acquire(deviceId)
    } catch (error) {
      if (!vigente()) return
      const nombre = error instanceof Error ? error.name : ''
      return this.cameraUnavailable(
        view,
        nodeId,
        nombre === 'NotAllowedError'
          ? 'denied'
          : nombre === 'NotFoundError' || nombre === 'OverconstrainedError'
            ? 'missing'
            : nombre === 'NotReadableError'
              ? 'in-use'
              : 'error',
      )
    }
    if (!vigente()) {
      cameraPool.release(deviceId)
      return
    }
    view.cameraDevice = deviceId

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await new Promise<void>((resolve) => {
      if (video.readyState >= 2) return resolve()
      video.onloadeddata = () => resolve()
      // A camera sending no frames at all must not leave this hanging.
      setTimeout(resolve, 4000)
    })
    await video.play().catch(() => {})
    if (!vigente()) {
      video.srcObject = null
      return
    }

    this.clearCameraSprite(view)
    const sprite = new Sprite(videoTexture(video))
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    view.liveVideo = video
    // A camera can change resolution on its own (when a phone is rotated, or
    // while negotiating): the texture and the fit on the stage have to follow
    // it.
    video.addEventListener('resize', () => {
      if (view.liveVideo !== video || !view.sprite) return
      view.sprite.texture.source.resize(video.videoWidth, video.videoHeight)
      this.layoutView(view)
    })
    // Unplugged mid-session.
    for (const pista of stream.getVideoTracks()) {
      pista.addEventListener('ended', () => {
        if (view.liveVideo === video) this.cameraUnavailable(view, nodeId, 'missing')
      })
    }
    this.layoutView(view)
    setCameraStatus(nodeId, 'on')
  }

  /**
   * Shows a placeholder in the camera's place explaining that it is not there.
   *
   * A placeholder and not nothing: the layer is still there, with its selection
   * frame, its placement and its effects, and it can be moved while the
   * permission is being sorted out. The key is NOT cleared, just as `loadedUrl`
   * is not when a file fails: otherwise every reconciliation would try again
   * against the same wall.
   */
  private cameraUnavailable(view: LayerView, nodeId: string, status: CameraStatus) {
    if (view.liveVideo) {
      view.liveVideo.pause()
      view.liveVideo.srcObject = null
      view.liveVideo = null
    }
    if (view.cameraDevice) {
      cameraPool.release(view.cameraDevice)
      view.cameraDevice = null
    }
    this.clearCameraSprite(view)
    const sprite = new Sprite(cameraPlaceholder(status))
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    this.layoutView(view)
    setCameraStatus(nodeId, status)
  }

  private clearCameraSprite(view: LayerView) {
    if (!view.sprite) return
    view.sprite.destroy({ texture: true, textureSource: true })
    view.sprite = null
  }

  /** Releases a layer's camera (it was deleted, changed kind or changed camera). */
  private dropCamera(view: LayerView) {
    // With no key there is no camera: the sprite, if any, belongs to an image or a video.
    if (!view.cameraKey) return
    if (view.liveVideo) {
      view.liveVideo.pause()
      view.liveVideo.srcObject = null
      view.liveVideo = null
    }
    if (view.cameraDevice) {
      cameraPool.release(view.cameraDevice)
      view.cameraDevice = null
    }
    this.clearCameraSprite(view)
    view.cameraKey = ''
  }

  /** Releases the rasterised text (the layer has stopped being a text layer). */
  private dropText(view: LayerView) {
    if (!view.text) return
    // A bare `destroy()` throws the object away but NOT the texture the
    // rasterisation uploaded to the GPU, which is the expensive part. It is the
    // same care already taken with an image's sprite.
    view.text.destroy({ texture: true, textureSource: true })
    view.text = null
    view.textKey = ''
  }

  /**
   * Gets a text layer's surface ready.
   *
   * As with the shapes, only the object is created here: what it says and how it
   * looks is decided by `drawText` on every frame, because it depends on already
   * modulated values that are not known when reconciling.
   */
  private syncText(view: LayerView) {
    if (view.text) return
    const t = new Text({ text: '' })
    // Anchored at its centre, like an image's sprite: what places it is the
    // node's «Colocación» block, and rotating or scaling has to happen around
    // the text's centre, not its corner.
    t.anchor.set(0.5)
    const { format } = useStore.getState()
    t.position.set(format.width / 2, format.height / 2)
    view.container.addChild(t)
    view.text = t
    view.textKey = ''
  }

  /**
   * Re-rasterises a layer's text if anything has changed.
   *
   * Sibling of `drawShape` and with the same structure: the numeric controls are
   * modulated, the signature is composed and work only happens if the signature
   * changed. The difference is that two more things come into play here — the
   * content, which is a text control and is not modulated, and the font, which
   * can finish loading AFTER the first draw (hence the generation in the
   * signature).
   */
  private drawText(view: LayerView, node: Layer, dt: number, frozen: boolean) {
    const t = view.text
    const estado = node.text
    if (!t || !estado) return

    const { format, fonts } = useStore.getState()
    const values: Record<string, number> = {}
    let content = ''
    for (const p of TEXT_PARAMS) {
      const state = estado.params[p.key]
      if (p.control === 'text') {
        content = state?.kind === 'text' ? state.value : (p.defaultText ?? '')
        continue
      }
      // As with the effects and the shapes: a control the project does not
      // carry (or that is not of the expected type) falls back to its neutral
      // value.
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const signal = this.signalOf(signalKey(textOwner(node.id), p.key), state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
    }

    // The font may not be in the list (a half-migrated project, or an entry
    // deleted by hand): it is drawn with the fallback instead of drawing
    // nothing. Seeing it in another typeface is a failure that explains itself;
    // not seeing the text makes the layer look broken.
    const font = fonts.find((f) => f.id === estado.fontId)
    const family = familyStack(font?.id ?? 'none')
    const ctx = { width: format.width, height: format.height }
    const key = textSignature(content, values, family, ctx, fontGeneration())
    if (key === view.textKey) return
    view.textKey = key

    t.text = content
    t.style = buildTextStyle(values, family, ctx)
  }

  /**
   * Gets a gradient layer's surface ready: the texture, its sprite and the
   * filter that paints it. What is painted is decided by `drawGradient` on every
   * frame, because it depends on the ALREADY modulated values.
   */
  private syncGradient(view: LayerView) {
    const { format } = useStore.getState()
    const size = `${format.width}x${format.height}@${this.exportScale}`
    const g = view.gradient
    if (g && g.size === size) return
    const rt = RenderTexture.create({
      width: format.width,
      height: format.height,
      resolution: this.exportScale,
    })
    if (g) {
      // The format or the export scale changed: only the texture is rebuilt.
      const antigua = g.rt
      g.rt = rt
      g.sprite.texture = rt
      g.source.width = format.width
      g.source.height = format.height
      g.size = size
      g.key = ''
      antigua.destroy(true)
      return
    }

    const lienzo = document.createElement('canvas')
    lienzo.width = LUT_STEPS
    lienzo.height = 1
    const lutCtx = lienzo.getContext('2d')
    if (!lutCtx) return
    const lut = new ImageSource({ resource: lienzo, addressMode: 'clamp-to-edge', scaleMode: 'linear' })
    const filter = makeShader({
      name: 'gradient-layer',
      fragment: GRADIENT_FRAGMENT,
      uniforms: {
        uType: 0,
        uAngle: 0,
        uCx: 0,
        uCy: 0,
        uScale: 1,
        uOffset: 0,
        uRepeat: 0,
        uReverse: 0,
        uHue: 0,
        uSat: 1,
        uBright: 1,
        uGrain: 0,
        uSeed: 0,
        uW: format.width,
        uH: format.height,
      },
      textures: { uRamp: lut },
    })
    // At the target's resolution: at the default (1) exporting at 4K would
    // paint the gradient at 1080p and stretch it, grain included.
    filter.resolution = 'inherit'
    const source = new Sprite(Texture.WHITE)
    source.width = format.width
    source.height = format.height
    source.filters = [filter]

    const sprite = new Sprite(rt)
    // Centred, like an image's sprite: the placement turns and scales it around
    // its middle.
    sprite.anchor.set(0.5)
    sprite.position.set(format.width / 2, format.height / 2)
    view.container.addChild(sprite)
    view.gradient = { sprite, rt, source, filter, lut, lutCtx, lutKey: '', size, key: '' }
  }

  /**
   * Repaints a layer's gradient if anything changed. Sibling of `drawShape` and
   * `drawText`: the numeric controls are modulated, the signature is composed
   * and work only happens if it changed.
   */
  private drawGradient(view: LayerView, node: Layer, dt: number, frozen: boolean) {
    const estado = node.gradient
    if (!estado) return
    // The format or the export scale may have changed since the last reconcile.
    this.syncGradient(view)
    const g = view.gradient
    if (!g) return

    const { format } = useStore.getState()
    const values: Record<string, number> = {}
    let stops = GRADIENT_PARAMS[0].defaultStops ?? []
    for (const p of GRADIENT_PARAMS) {
      const state = estado.params[p.key]
      if (p.control === 'ramp') {
        if (state?.kind === 'ramp') stops = state.stops
        continue
      }
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const signal = this.signalOf(signalKey(gradientOwner(node.id), p.key), state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
    }

    // The table, only if the colours or the softness changed.
    const lutKey = `${stops.map((s) => `${s.at.toFixed(4)}:${s.color}`).join('|')}#${values.softness.toFixed(2)}`
    if (lutKey !== g.lutKey) {
      g.lutKey = lutKey
      const datos = buildGradientLut(stops, values.softness)
      g.lutCtx.putImageData(new ImageData(datos, LUT_STEPS, 1), 0, 0)
      g.lut.update()
    }

    // The grain changes with every frame of the song; with no grain the seed
    // stays still, so a static gradient is painted once and never again.
    const seed = values.grain > 0 ? Math.floor(this.songTime * 60) % 997 : 0
    const key = `${lutKey}|${g.size}|${seed}|${GRADIENT_PARAMS.filter((p) => p.control !== 'ramp')
      .map((p) => values[p.key].toFixed(3))
      .join(',')}`
    if (key === g.key) return
    g.key = key

    const f = g.filter
    f.set('uType', values.type)
    f.set('uAngle', (values.angle * Math.PI) / 180)
    f.set('uCx', values.x / 100)
    f.set('uCy', values.y / 100)
    f.set('uScale', values.scale / 100)
    f.set('uOffset', values.offset / 100)
    f.set('uRepeat', values.repeat)
    f.set('uReverse', values.reverse)
    f.set('uHue', (values.hue * Math.PI) / 180)
    f.set('uSat', values.saturation / 100)
    f.set('uBright', values.brightness / 100)
    f.set('uGrain', values.grain / 100)
    f.set('uSeed', seed)
    f.set('uW', format.width)
    f.set('uH', format.height)
    this.app.renderer.render({ container: g.source, target: g.rt, clear: true })
  }

  /** Releases a gradient's drawing (the layer has stopped being one, or died). */
  private dropGradient(view: LayerView) {
    const g = view.gradient
    if (!g) return
    view.gradient = null
    g.sprite.destroy()
    g.rt.destroy(true)
    g.source.destroy()
    // The filter takes its colour table with it (see `ShaderFilter`).
    g.filter.destroy()
  }

  /** Loads (or removes) a layer's media. Asynchronous: the texture takes time. */
  private async loadMedia(
    view: LayerView,
    url: string | null,
    mediaType: 'image' | 'video' = 'image',
  ) {
    view.loadedUrl = url
    // The reversed copy belonged to THIS video; with another one it is no good.
    // It is released before destroying the sprite, which might be showing it.
    this.dropReverso(view)
    view.texturaVideo = null
    if (view.sprite) {
      // A bare `destroy()` throws the sprite away but NOT its texture, which
      // stays taking up GPU memory with nobody pointing at it. Every image
      // change left an orphan; with 4K videos that shows up fast.
      view.sprite.destroy({ texture: true, textureSource: true })
      view.sprite = null
    }
    if (view.video) {
      view.video.pause()
      view.video.removeAttribute('src')
      view.video = null
    }
    if (!url) return

    let video: HTMLVideoElement | null = null
    let texture: Texture
    try {
      video = mediaType === 'video' ? await loadVideoElement(url) : null
      texture = video ? videoTexture(video) : await loadTextureFromUrl(url)
    } catch (error) {
      // A corrupt file or a format this browser does not decode. Without this
      // `catch` the promise was left rejected with nobody looking at it and the
      // layer came out blank with no explanation at all.
      console.error('Could not load the layer media:', url, error)
      // `loadedUrl` keeps pointing at the failed url ON PURPOSE: `syncLayers`
      // runs on every document change and would retry endlessly against a file
      // that is never going to load.
      return
    }

    // Between the request and the response the layer may have changed image or died.
    if (view.loadedUrl !== url || view.container.destroyed) {
      texture.destroy(true)
      return
    }
    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    view.video = video
    view.texturaVideo = video ? texture : null
    this.layoutView(view)
  }

  /**
   * Makes sure the stretch's reversed copy exists (or is being made).
   *
   * It waits half a second for the stretch to stop changing: dragging the
   * stretch's brackets would rebuild it dozens of times for nothing.
   */
  private ensureReverso(view: LayerView, tramo: { start: number; length: number }) {
    const url = view.loadedUrl
    if (!url || tramo.length > REVERSE_MAX_SECONDS) return
    const clave = `${url}|${tramo.start.toFixed(3)}|${tramo.length.toFixed(3)}`
    if (view.reverso?.clave === clave) return
    this.dropReverso(view)
    const token = ++this.reversoToken
    const reverso: Reverso = { clave, token, url: null, video: null, texture: null, listo: false }
    view.reverso = reverso
    const vigente = () => view.reverso?.token === token && !view.container.destroyed
    setTimeout(async () => {
      if (!vigente()) return
      try {
        const hecha = await buildReverseProxy(url, tramo.start, tramo.length, () => !vigente())
        if (!hecha) return
        if (!vigente()) {
          URL.revokeObjectURL(hecha)
          return
        }
        const video = await loadVideoElement(hecha)
        if (!vigente()) {
          video.removeAttribute('src')
          URL.revokeObjectURL(hecha)
          return
        }
        video.loop = false
        reverso.url = hecha
        reverso.video = video
        reverso.texture = videoTexture(video)
        reverso.listo = true
      } catch (error) {
        // With no copy it keeps seeking by hand, which works (at fewer fps).
        console.warn('No se pudo preparar la vuelta del ping-pong:', error)
      }
    }, 500)
  }

  /** Releases the reversed copy, going back to the original texture first if needed. */
  private dropReverso(view: LayerView) {
    const r = view.reverso
    if (!r) return
    this.mostrarVideo(view, 'original')
    r.video?.pause()
    r.video?.removeAttribute('src')
    r.texture?.destroy(true)
    if (r.url) URL.revokeObjectURL(r.url)
    view.reverso = null
  }

  /** What a video's sprite shows: the original or the reversed copy. */
  private mostrarVideo(view: LayerView, cual: 'original' | 'reverso') {
    const sprite = view.sprite
    const textura = cual === 'reverso' ? view.reverso?.texture : view.texturaVideo
    if (!sprite || !textura || sprite.texture === textura) return
    sprite.texture = textura
    // The copy is smaller: rescaling makes it take up the same room on screen.
    this.layoutView(view)
  }

  /**
   * Reconciles ONE layer's PixiJS filters.
   *
   * THE TRAIL'S POSITION SPLITS THE CHAIN IN TWO. The filters ABOVE «Estelas»
   * are applied to the frame before accumulating it; those BELOW are applied to
   * the already accumulated trail. They are very different things: blurring each
   * frame and then leaving a trail looks nothing like leaving a trail and then
   * blurring the whole trail.
   *
   * The whole chain used to go on the container and the trail always accumulated
   * at the end, so moving the «Estelas» card up or down changed nothing. Now its
   * position means something.
   */
  private syncFilters(view: LayerView, layer: LayerNode) {
    const ids = new Set(layer.effects.map((e) => e.id))
    for (const [id, entry] of view.filters) {
      if (!ids.has(id)) {
        entry.filter.destroy()
        view.filters.delete(id)
      }
    }
    const { format } = useStore.getState()
    for (const e of layer.effects) {
      const def = EFFECT_MAP[e.type]
      if (def?.kind !== 'filter') continue
      if (!view.filters.has(e.id)) {
        // The effect builds itself. Whatever rotates or zooms around a point is
        // anchored to the stage's centre on every `apply`, not only here:
        // that way changing format does not leave the pivot at the old centre.
        view.filters.set(e.id, {
          type: e.type,
          filter: def.create(this.renderContext(e.id, format)),
        })
      }
    }

    // Where «Estelas» sits in the chain. It is what separates "before" from "after".
    const trailAt = layer.effects.findIndex((e) => e.enabled && e.type === 'trail')
    // Each effect's index in the list, to know whether it falls above or below
    // the trail without looking it up over and over.
    const activos = layer.effects
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.enabled && EFFECT_MAP[e.type]?.kind === 'filter')

    // EL PRIMERO DE LA LISTA ES EL ÚLTIMO EN APLICARSE.
    //
    // It reads the same way as the layers panel: what is above goes ON TOP. A
    // blur over a pixelation blurs the pixelation, and not the other way round.
    // On top of that, new effects come in at the top, so what you just added
    // acts on what you already had, which is what one expects.
    const debajo = trailAt < 0 ? activos : activos.filter(({ i }) => i > trailAt)
    const encima = trailAt < 0 ? [] : activos.filter(({ i }) => i < trailAt)

    // Rebuild the chain only if it really changed (not on every tug of the
    // slider). The split point is part of the signature: moving «Estelas»
    // without touching the filters also has to rebuild it.
    const firma = (l: typeof activos) => l.map(({ e }) => e.id).join(',')
    const chainKey = `${firma(debajo)}|${firma(encima)}`
    if (chainKey === view.chainKey) return
    view.chainKey = chainKey

    // `.reverse()` is what translates "top = the last one" into the order
    // PixiJS expects, which applies `filters[0]` first.
    const cadena = (l: typeof activos) =>
      l
        .map(({ e }) => view.filters.get(e.id)!.filter)
        .reverse()

    // What is BELOW the trail is applied to the frame before accumulating it;
    // what is ABOVE, to the already accumulated trail.
    view.container.filters = cadena(debajo)
    // With filters, the working area is the whole stage, not the image.
    view.container.filterArea = debajo.length ? FILTER_AREA : undefined

    if (view.trail) {
      view.trail.sprite.filters = cadena(encima)
      view.trail.sprite.filterArea = encima.length ? FILTER_AREA : undefined
    }
  }

  /**
   * Each effect computes its value with ITS equaliser and ITS sensitivity:
   *   value = clamp(base + its_band_signal * (amount/100) * range, min, max)
   * where `range` = max - min. The sensitivity is a percentage of that range, so
   * 100 % means the same thing across every effect.
   * With amount = 0 the effect stays static (pure base), reacting to nothing.
   */
  private update = (ticker: Ticker) =>
    this.guard(() => {
      this.step(ticker.deltaMS / 1000)
      this.app.ticker.maxFPS = this.isIdle() ? IDLE_FPS : ACTIVE_FPS
    })

  private lastActivity = 0
  private wake = () => {
    this.lastActivity = performance.now()
    this.app.ticker.maxFPS = ACTIVE_FPS
  }

  /**
   * Nothing is moving on its own. It still redraws, only slower: whatever
   * changes without waking it (a late video frame, a font) shows within 100 ms.
   */
  private isIdle(): boolean {
    return (
      performance.now() - this.lastActivity > 500 &&
      !useStore.getState().isPlaying &&
      !audioEngine.liveActive &&
      !this.exporting &&
      !this.placeholder?.visible &&
      ![...this.views.values()].some((v) => v.liveVideo)
    )
  }

  private draw() {
    this.guard(() => this.app.render())
  }

  private lastError = ''
  private stopTimeWatch: () => void = () => {}
  private timeMapTimer: ReturnType<typeof setTimeout> | undefined

  /** Live preview only: the offline render calls `step` directly and must fail loudly. */
  private guard(work: () => void) {
    try {
      work()
    } catch (error) {
      // Once per message, not 60 times a second.
      const message = String(error)
      if (message !== this.lastError) console.error('Fallo al dibujar el fotograma:', error)
      this.lastError = message
    }
  }

  /**
   * Advances the animation by a specific interval and leaves it painted.
   *
   * Separated from the ticker on purpose: in the offline render it is called
   * with a fixed `dt` (1/fps) as many times as needed, however long each frame
   * takes. That way the result does not depend on the computer's speed.
   */
  private step(dt: number) {
    this.t += dt
    // A new frame: the cached spectrum stops being valid. From here on, the
    // first control that asks for energy queries the analyser and the rest
    // reaprovechan esa lectura.
    audioEngine.beginFrame()
    const { format, layers, isPlaying, tempo, lfos } = useStore.getState()
    this.tempo = tempo
    this.lfos = lfos
    /*
      El tiempo de CANCIÓN, que es lo que leen los LFOs, y si las señales corren.
      La tabla entera está en `songClock`:

      - Con fichero lo dice el reproductor (pausar los para, un scrub los
        recoloca), MENOS la latencia del análisis: el instante que se está
        OYENDO no es la posición del reproductor sino esa menos el retardo de
        salida que iguala sonido e imagen. Sin la resta, los LFOs de la preview
        irían 46 ms por delante de los del vídeo exportado.
      - En el render offline lo dicta el exportador.
      - En directo avanza siempre, desde que se activó la entrada.

      CONGELADO: con el fichero en pausa, las señales se quedan en su último
      valor y las estelas dejan de componerse. Sin esto, al pausar el analizador
      cae a cero, todos los efectos vuelven a su base y el fotograma que ves ya
      no es el que exportarías. Se sigue dibujando cada fotograma: mover un
      deslizador se ve al instante, sobre la imagen congelada.
    */
    const reloj = songClock({
      offline: this.offline,
      offlineTime: this.offlineTime,
      live: audioEngine.liveActive,
      liveElapsed: audioEngine.liveElapsed,
      playing: isPlaying,
      fileTime: audioEngine.currentTime,
      latency: audioEngine.visualLatency,
    })
    this.songTime = reloj.songTime
    // The video also goes to the instant being HEARD, not to the player's
    // position: otherwise the video's image would run ahead of its sound.
    // Offline the exporter is in charge: no video is touched here.
    if (reloj.videos === 'file') this.syncVideos(this.songTime, isPlaying)
    else if (reloj.videos === 'live') this.syncVideosLive(dt)
    const frozen = reloj.frozen

    // A layer has just entered or left its span: it is reconciled, which is what
    // the panel's eye does. It only happens when crossing an edge, not every
    // frame.
    if (this.firmaTramos(layers) !== this.spanFirma) this.syncLayers(layers)

    /*
      Una fuente que acaba de cargar obliga a tirar las MÉTRICAS cacheadas.

      PixiJS mide una vez por cadena de familias (`500 83px "ar-x", sans-serif`)
      y se guarda el ascenso y el descenso para siempre. Si esa medida se tomó
      antes de que la fuente estuviera disponible, se quedó con las del
      repuesto — y a partir de ahí el texto se dibuja con la letra BUENA pero
      centrado con las medidas de otra. La diferencia es de un par de píxeles:
      no se ve mirando, se ve al comparar el mismo proyecto recién abierto con
      el que llevaba un rato abierto, y entonces el export no coincide con la
      previsualización.

      La generación ya se recalcula en cada carga (es lo que fuerza el
      re-rasterizado); basta con vaciar la caché en el mismo momento, y antes de
      que ningún texto se rehaga este fotograma.
    */
    const generacion = fontGeneration()
    if (generacion !== this.generacionFuentes) {
      this.generacionFuentes = generacion
      CanvasTextMetrics.clearMetrics()
    }

    this.animate(this.conTramos(layers), dt, format, frozen)
    this.updateDepthMaps()

    if (this.placeholder?.visible) {
      const base = Math.min(format.width, format.height) * 0.18
      const r = base * (1 + Math.sin(this.t * 1.5) * 0.08)
      this.placeholder
        .clear()
        .circle(format.width / 2, format.height / 2, r)
        .fill({ color: 0xe8e2d0 })
        .stroke({ color: 0x8b5cf6, width: 6 })
    }
  }

  /**
   * Places the videos where they belong according to the audio clock.
   *
   * The rule: the video repeats as many times as needed to cover the fragment.
   * Its position is a FUNCTION of audio time (a modulo), not a separate clock —
   * that way the video lands the same on every pass of the loop, and the preview
   * and the exported video match.
   *
   * While running it is left to run on its own and only corrected if it drifts:
   * forcing `currentTime` every frame stutters.
   */
  private syncVideos(time: number, playing: boolean) {
    const { loopEnabled, loopStart, tempo } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    const hidden = hiddenIds(useStore.getState().layers)
    for (const [id, view] of this.views) {
      const video = view.video
      if (!video?.duration) continue
      // Eye off: no decoding. Out of its span it keeps running, so that a cut
      // never opens on a stale frame.
      if (hidden.has(id)) {
        video.pause()
        view.reverso?.video?.pause()
        continue
      }
      // With a speed effect, the instant and the loop's origin go through the
      // time map: the position is still a function of song time, only measured
      // in "video consumed".
      const { t: mt, b: mb } = this.mappedTimes(id, time, base)
      const esperado = videoTimeAt(mt, mb, view.clip, tempo, video.duration, view.pingPong)
      // The video is left to run on its own, so the loop is closed by hand on
      // reaching the end of the STRETCH: without this it would carry on to the
      // end of the clip.
      const tramo = clipRange(view.clip, tempo, video.duration)
      // With out-and-back looping, the element's own `loop` would jump to the
      // beginning right before turning around and a frame of A would show up in
      // the middle of B.
      if (video.loop === view.pingPong) video.loop = !view.pingPong
      if (view.pingPong) this.ensureReverso(view, tramo)
      else if (view.reverso) this.dropReverso(view)
      if (!playing) {
        // Paused the original rules: the exact frame, as in the export.
        view.reverso?.video?.pause()
        this.mostrarVideo(view, 'original')
        if (!video.paused) video.pause()
        if (Math.abs(video.currentTime - esperado) > 0.05) video.currentTime = esperado
        continue
      }

      /*
        La VUELTA del ping-pong (B→A). Un <video> no se reproduce hacia atrás
        —`playbackRate` no admite negativos—, así que se para y se lleva a mano
        al fotograma que toca. Mientras una búsqueda no ha terminado no se pide
        otra: encadenarlas vacía el decodificador y no llega ninguna.
      */
      if (view.pingPong && isPingPongReturn(mt - mb, tramo.length)) {
        if (!video.paused) video.pause()
        const r = view.reverso
        if (r?.listo && r.video) {
          // With the reversed copy ready, the way back is playing it forwards,
          // with the same drift correction as the normal video.
          this.mostrarVideo(view, 'reverso')
          const rv = r.video
          const q = positiveMod(mt - mb, tramo.length * 2) - tramo.length
          if (rv.paused) void rv.play().catch(() => {})
          const desfase = q - rv.currentTime
          if (Math.abs(desfase) > 0.3) {
            rv.currentTime = q
            rv.playbackRate = view.speedNow
          } else {
            rv.playbackRate = Math.max(0.0625, Math.min(16, view.speedNow * (1 + desfase * 1.5)))
          }
          continue
        }
        this.mostrarVideo(view, 'original')
        if (!video.seeking && Math.abs(video.currentTime - esperado) > 1 / 60) {
          video.currentTime = esperado
        }
        continue
      }
      // Outward: the original, with the copy still until the next return leg.
      if (view.reverso?.video && !view.reverso.video.paused) view.reverso.video.pause()
      this.mostrarVideo(view, 'original')

      if (video.paused) void video.play().catch(() => {})

      // The video element runs on its own and knows nothing about the sub-loop,
      // so it leaves the stretch by itself. The moment it does, it is put back
      // inside with a jump: correcting it with the speed would take seconds and
      // during that time material from outside the chosen stretch would be on
      // screen.
      const fuera =
        video.currentTime < tramo.start - 0.05 ||
        video.currentTime > tramo.start + tramo.length + 0.05
      if (fuera) {
        video.currentTime = esperado
        video.playbackRate = 1
        continue
      }

      // The difference by the STRETCH's short way round: if the stretch lasts
      // 2 s, the video is at 1.9 and 0.05 is due, that is 0.15 missing forwards,
      // not 1.85 to spare backwards. Measured over the whole clip's duration,
      // this calculation would give the long way round and the video would keep
      // slowing without ever arriving.
      const desfase = wrapDiff(esperado - video.currentTime, tramo.length)

      if (Math.abs(desfase) > 0.5) {
        // A big jump (a scrub, a loop change): it seeks and that is that.
        video.currentTime = esperado
        video.playbackRate = view.speedNow
      } else {
        // Small lags are corrected by SPEEDING UP OR SLOWING DOWN, not seeking:
        // every seek empties the decoder and, if the video is already tight,
        // the cure is worse than the disease. The effect's speed is the BASE of
        // the correction: without it, a video at ×2 would pile up half a second
        // of lag per second and would live jumping.
        video.playbackRate = Math.max(
          0.0625,
          Math.min(16, view.speedNow * (1 + desfase * 1.5)),
        )
      }
    }
  }

  /**
   * The videos with live input: they run on their own.
   *
   * With a file, a video's position is a function of song time, so the preview
   * and the export match frame by frame. Live there is no export to match and no
   * position to go back to, so correcting drift against a clock would be
   * stuttering for nothing: the video is left to run, at whatever speed its
   * «Velocidad» effect says (which can follow the sound live), and it is only
   * put back inside its stretch when it leaves.
   */
  private syncVideosLive(dt: number) {
    const { tempo } = useStore.getState()
    for (const view of this.views.values()) {
      const video = view.video
      if (!video?.duration) continue
      const tramo = clipRange(view.clip, tempo, video.duration)
      if (video.loop === view.pingPong) video.loop = !view.pingPong
      if (view.pingPong) {
        // Out-and-back live: its own clock counts the video consumed and the
        // return leg is seeked by hand, just as with a file.
        view.liveClock = positiveMod(view.liveClock + dt * view.speedNow, tramo.length * 2)
        const esperado = tramo.start + pingPongAt(view.liveClock, tramo.length)
        if (isPingPongReturn(view.liveClock, tramo.length)) {
          if (!video.paused) video.pause()
          if (!video.seeking && Math.abs(video.currentTime - esperado) > 1 / 60) {
            video.currentTime = esperado
          }
          continue
        }
        if (Math.abs(video.currentTime - esperado) > 0.25) video.currentTime = esperado
      }
      if (video.paused) void video.play().catch(() => {})
      if (
        video.currentTime < tramo.start - 0.05 ||
        video.currentTime > tramo.start + tramo.length + 0.05
      ) {
        video.currentTime = tramo.start
      }
      const ritmo = Math.max(0.0625, Math.min(16, view.speedNow))
      if (video.playbackRate !== ritmo) video.playbackRate = ritmo
    }
  }

  /** The last frame's song time (the tests look at it). */
  get currentSongTime(): number {
    return this.songTime
  }

  /**
   * Places the videos at an EXACT instant and waits for them to be there.
   *
   * The offline render uses it: since nothing is playing, the frame has to be
   * seeked and the `seeked` event awaited. The safety timeout keeps a browser
   * that does not fire it (for instance if it was already at that point) from
   * leaving the export hanging forever.
   */
  /**
   * Waits for this frame's VIDEO layers' depth maps.
   *
   * The export calls it after placing the videos and before drawing: otherwise
   * the file would carry the previous frame's map (which is what the preview is
   * allowed to do, where it does not show, but not here).
   */
  /**
   * Waits for the tables of every stem the document listens to. The exporter
   * calls it before the first frame: a control on the drums that woke up
   * halfway through the render would bake the jump into the file.
   */
  async stemsReady(): Promise<void> {
    await stemFrames.listas(stemsUsados(useStore.getState().layers))
  }

  async depthFramesReady(): Promise<void> {
    const esperas: Promise<void>[] = []
    for (const view of this.views.values()) {
      if (view.depthVideo && view.video) esperas.push(view.depthVideo.frame(view.video))
    }
    await Promise.all(esperas)
  }

  async seekVideos(time: number): Promise<void> {
    const { loopEnabled, loopStart, tempo } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    const esperas: Promise<void>[] = []

    for (const [id, view] of this.views) {
      const video = view.video
      if (!video?.duration) continue
      // The export (and scrubbing) ALWAYS use the original: the reversed copy
      // is lower resolution and only exists so the preview runs smoothly.
      view.reverso?.video?.pause()
      this.mostrarVideo(view, 'original')
      const { t: mt, b: mb } = this.mappedTimes(id, time, base)
      const esperado = videoTimeAt(mt, mb, view.clip, tempo, video.duration, view.pingPong)
      if (Math.abs(video.currentTime - esperado) < 0.001 && !video.seeking) continue
      esperas.push(
        new Promise<void>((resolve) => {
          const listo = () => {
            clearTimeout(limit)
            video.removeEventListener('seeked', onSeeked)
            resolve()
          }
          // A `seeked` can belong to an earlier seek that was still pending.
          const onSeeked = () => {
            if (!video.seeking) listo()
          }
          const limit = setTimeout(listo, this.offline ? 5000 : 300)
          video.addEventListener('seeked', onSeeked)
          video.currentTime = esperado
        }),
      )
    }
    await Promise.all(esperas)

    // Better no file than one with the wrong picture in it.
    if (this.offline && [...this.views.values()].some((v) => v.video?.seeking)) {
      throw new Error('Un vídeo no ha llegado a tiempo al fotograma pedido.')
    }

    // With the video stopped, the frame's upload to the GPU has to be requested.
    for (const view of this.views.values()) {
      if (view.video) view.sprite?.texture.source.update()
    }
  }

  /**
   * Repositions the visual at instant `time` with the audio PAUSED.
   *
   * When dragging the playhead with no sound there is nothing to analyse live,
   * so that instant's spectrum is computed from the samples (the same FFT as the
   * offline export) and half a second of envelopes is "warmed up" at 60 steps
   * per second: without that history, attack, decay and beat would mean nothing.
   * That way you choose the exact frame by looking at it, not by guessing where
   * to pause.
   */
  async previewAt(time: number) {
    // Live there is no whole song to analyse, and an imposed spectrum would
    // cover up the analyser listening to the input.
    if (useStore.getState().isPlaying || this.offline || audioEngine.liveActive) return
    if (this.previewBusy) {
      this.previewQueued = time
      return
    }
    this.previewBusy = true
    try {
      const dt = 1 / 60
      const from = Math.max(0, time - 1.5)
      // In the worker: that is 90 FFTs per drag of the playhead, and they used
      // to be paid on the main thread precisely while the user was dragging,
      // which is the worst possible moment. The first call decodes the whole MP3
      // (seconds); afterwards the samples already live in the worker.
      // `+ dt` so the last spectrum lands exactly on `time`.
      const spectra = await spectrogramClient.rows(from, time + dt, 60)
      // The rate the worker computed these spectra at. It matches the context's
      // because `decodeAudioData` resamples, but it is passed explicitly so as
      // not to depend on that (see `setFrozenSpectrum`).
      const rate = (await audioEngine.decode()).sampleRate
      const { layers, isPlaying } = useStore.getState()
      // If play was pressed while it was decoding, the live analysis rules.
      if (!isPlaying && !this.offline) {
        // A clean history: the envelope at `time` has to come from the audio
        // before that instant, not from wherever the playhead was before the
        // jump. Without this, jumping from a loud passage into silence left a
        // residue.
        this.envelopes.clear()
        this.slowAverages.clear()
        this.lastOnsets.clear()
        for (let i = 0; i < spectra.length; i++) {
          audioEngine.setFrozenSpectrum(spectra[i], rate)
          this.stemClock = from + i * dt
          this.warmSignals(layers, dt)
        }
      }
    } catch {
      // With no audio loaded there is nothing to preview.
    } finally {
      audioEngine.setFrozenSpectrum(null)
      this.stemClock = null
      this.previewBusy = false
    }
    if (this.previewQueued !== null) {
      const queued = this.previewQueued
      this.previewQueued = null
      void this.previewAt(queued)
    }
  }

  /** Advances ALL the controls' envelopes by one step (for the preview). */
  private warmSignals(nodes: LayerNode[], dt: number) {
    for (const node of nodes) {
      // The placement reacts to the audio too: without warming up, releasing
      // the playhead while paused would make the layer jump into place with a
      // jerk. Only the SOUND's signal has an envelope to warm up. The LFO's
      // carries no state — it is computed in full from song time — so it lands
      // in place without ever passing through here.
      for (const { key } of TRANSFORM_PARAMS) {
        const state = node.transform[key]
        if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
          this.shapedSignal(signalKey(`tr:${node.id}`, key), state.mod, dt)
        }
      }
      for (const fx of node.effects) {
        if (!fx.enabled) continue
        for (const [key, state] of Object.entries(fx.params)) {
          // Controls that are not numbers are not modulated, so they have no
          // signal to warm up.
          if (!isNumberParam(state)) continue
          if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
            this.shapedSignal(signalKey(fx.id, key), state.mod, dt)
          }
        }
      }
      if (isGroup(node)) this.warmSignals(node.children, dt)
    }
  }

  /**
   * ONE control's signal, wherever it comes from. It is the only place where
   * the engine decides what moves a param.
   *
   * The two sources behave very differently with playback stopped, and both are
   * correct:
   *
   *  - The SOUND's is frozen by hand at its last value. The analyser only hears
   *    what is playing now, so while paused it would fall to zero and everything
   *    would return to its base: the frame you see would stop being the one you
   *    would export.
   *  - The LFO's does not need freezing: it is a function of song time, which
   *    does not advance while paused. And since it does change when dragging the
   *    playhead, scrubbing repositions the movement where it belongs, for
   *    free.
   */
  private signalOf(key: string, mod: Modulation, dt: number, frozen: boolean): number {
    if (mod.amount === 0) return 0

    if (mod.kind === 'lfo') {
      const lfo = findLfo(this.lfos, mod.lfoId)
      // Hooked to a deleted LFO: still, and breaking nothing. The setting stays
      // in the document in case the user reassigns it.
      if (!lfo) return 0
      const signal = lfoSignal(lfo, this.tempo, this.songTime)
      effectLevels.set(key, signal)
      return signal
    }

    return frozen ? (effectLevels.get(key) ?? 0) : this.shapedSignal(key, mod, dt)
  }

  /**
   * ONE control's shaped signal: its band's energy → gain → envelope with
   * attack/decay → threshold → curve. The result (0..1) is what multiplies the
   * sensitivity, and it is published for the card's meter.
   *
   * `key` identifies the effect+param pair: each control carries its own
   * envelope, because each can follow a different band.
   */
  private shapedSignal(key: string, mod: AudioModulation, dtSeconds: number): number {
    const { shape } = mod
    const { energia, flujo } = this.bandSignal(mod)
    // The gain makes up for however quiet or compressed the track is; it
    // saturates at 1 so the rest of the chain keeps working in 0..1.
    const raw = Math.min(1, energia * shape.gain)
    effectRaw.set(key, raw)
    const previous = this.envelopes.get(key) ?? 0

    const level =
      shape.mode === 'trigger'
        ? // Beat mode does NOT look at the energy but at the spectral flux: how
          // much energy APPEARS against the previous instant. Plain energy
          // confuses a beat with a sustained loud passage.
          this.triggerLevel(key, shape, flujo(), previous, dtSeconds)
        : envelopeStep(raw, previous, shape.attack, shape.release, dtSeconds)
    this.envelopes.set(key, level)

    const signal = shapeOutput(level, shape.mode, shape.threshold, shape.curve)
    effectLevels.set(key, signal)
    return signal
  }

  /**
   * What a sound control hears: its band's energy, and a way to ask for the
   * flux only if beat mode needs it.
   *
   * The whole mix comes from the analyser (or the spectrum the export imposes
   * on it). A STEM comes from its precomputed table, read at the song instant
   * being drawn — `stemClock` while the paused scrub warms the envelopes up,
   * `songTime` otherwise — so preview, scrub and export read the same numbers.
   * While the table is still being built the control stays still; with a live
   * input there is no song to separate, so it stays still too.
   */
  private bandSignal(mod: AudioModulation): { energia: number; flujo: () => number } {
    const { low, high } = mod.band
    if (!mod.stem) {
      return { energia: audioEngine.getEnergy(low, high), flujo: () => audioEngine.getFlux(low, high) }
    }
    if (audioEngine.liveActive) return { energia: 0, flujo: () => 0 }
    const t = this.stemClock ?? this.songTime
    const stem = mod.stem
    const fila = stemFrames.fila(stem, t)
    if (!fila) return { energia: 0, flujo: () => 0 }
    return {
      energia: energyOf(fila, STEM_RATE, low, high),
      flujo: () => {
        const prev = stemFrames.fila(stem, t - 1 / STEM_FPS)
        return prev && prev !== fila ? fluxOf(fila, prev, STEM_RATE, low, high) : 0
      },
    }
  }

  /**
   * Beat mode: it fires to 1 when the energy JUMPS above its own recent
   * average, and falls with the "decay" time.
   *
   * Only the STATE lives here (the slow average and the instant of the last
   * trigger); the criteria are in `shaping.ts`, where they can be checked with
   * no browser.
   */
  private triggerLevel(
    key: string,
    shape: Shape,
    flux: number,
    previous: number,
    dt: number,
  ): number {
    const slow = this.slowAverages.get(key) ?? flux
    this.slowAverages.set(key, slowAverageStep(slow, flux, dt))

    const sinceLast = this.t - (this.lastOnsets.get(key) ?? -1)
    if (isOnset(flux, slow, shape.threshold, sinceLast)) {
      this.lastOnsets.set(key, this.t)
      return 1
    }
    return decayStep(previous, shape.release, dt)
  }

  /**
   * The already modulated value of EACH of an effect's controls on this frame.
   *
   * Every param has its own equaliser band and its own response, so each one
   * walks the whole chain separately: its band's energy → gain → envelope →
   * threshold → curve → a value within its range.
   */
  private paramValues(
    fx: EffectInstance,
    def: EffectDef,
    dt: number,
    frozen: boolean,
  ): ParamValues {
    const values: Record<string, number> = {}
    for (const p of def.params) {
      const state = fx.params[p.key]
      // A control the saved project did not carry: the store completes it when
      // hydrating, but someone else's `.arproj` could slip through without
      // it.
      if (!state) {
        values[p.key] = p.default
        continue
      }
      // Ramps and texts do not travel through here: they reach the effect via
      // `StaticParams`. It is filled with the neutral value all the same rather
      // than leaving a gap: if the key were missing, the filter would receive
      // `undefined` and push it into a uniform without complaining — a failure
      // that raises no error and only shows in the image. And if what is here is
      // a malformed NUMERIC control (someone else's `.arproj`, code building
      // params by hand without going through the normalisation), this is what
      // keeps the effect from going askew.
      if (!isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const key = signalKey(fx.id, p.key)
      const signal = this.signalOf(key, state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
      // The randomizer, on top of the above: it comes from song time, so while
      // paused it stays still and when exporting it gives the same result.
      const azar = fx.random
      if (azar && azar.amount !== 0 && isRandomizable(p)) {
        const r = randomSignal(fx.id, p.key, azar, this.tempo, this.songTime)
        values[p.key] = withRandom(values[p.key], r, azar.amount, p.min, p.max)
      }
    }
    return values
  }

  /**
   * The node's placement on this frame, with every channel already modulated.
   *
   * The same chain as an effect control's — each channel has its band and its
   * response — only the source is the node's property and not the list.
   */
  private transformValues(
    node: LayerNode,
    dt: number,
    frozen: boolean,
  ): Record<keyof LayerTransform, number> {
    const out = {} as Record<keyof LayerTransform, number>
    for (const { key, def } of TRANSFORM_PARAMS) {
      const state = node.transform[key]
      const signalId = signalKey(`tr:${node.id}`, key)
      const signal = this.signalOf(signalId, state.mod, dt, frozen)
      out[key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, def.min, def.max)
    }
    return out
  }

  /** What a filter needs to know about the canvas and its own seed. */
  private renderContext(
    effectId: string,
    format: { width: number; height: number },
    view?: LayerView,
  ): RenderContext {
    return {
      width: format.width,
      height: format.height,
      seed: seedFromId(effectId),
      time: this.t,
      songTime: this.songTime,
      depth: view?.depth?.listo ? view.depth.rt.source : null,
      depthAdjust: view?.depthAdjust ?? null,
    }
  }

  /**
   * Prepares (or releases) a layer's depth map according to what its effects
   * ask for.
   *
   * On a PHOTO the map is computed once and the `depth` module stores it; on a
   * VIDEO one per frame is needed, and a `VideoDepth` belonging to the layer
   * takes care of that. The live camera is left out for now: the map would
   * always arrive late and nobody has asked for it.
   */
  private ensureDepth(view: LayerView, node: LayerNode, format: { width: number; height: number }) {
    const medio = !isGroup(node) ? node.mediaType : null
    const quiere =
      !isGroup(node) &&
      (medio === 'image' || medio === 'video') &&
      !!view.loadedUrl &&
      node.effects.some((e) => {
        const def = e.enabled ? EFFECT_MAP[e.type] : undefined
        return def?.kind === 'filter' && def.needsDepth === true
      })
    if (!quiere) {
      this.dropDepth(view)
      return
    }
    view.depthAdjust = !isGroup(node) ? node.depth : null
    if (medio === 'image') {
      requestDepth(view.loadedUrl!)
    } else if (!view.depthVideo) {
      view.depthVideo = new VideoDepth(node.id)
    }
    const size = `${format.width}x${format.height}@${this.exportScale}`
    if (view.depth && view.depth.size === size) return
    this.dropDepth(view)
    const sprite = new Sprite()
    sprite.anchor.set(0.5)
    // Inside a container: the transform passed to `render` REPLACES the local
    // one of the object being painted, and the sprite would lose the scale that
    // stretches the map to the photo's size (it came out only in the centre).
    const holder = new Container()
    holder.addChild(sprite)
    view.depth = {
      rt: RenderTexture.create({ width: format.width, height: format.height, resolution: this.exportScale }),
      holder,
      sprite,
      size,
      listo: false,
    }
  }

  private dropDepth(view: LayerView) {
    view.depthAdjust = null
    view.depthVideo?.destroy()
    view.depthVideo = null
    if (!view.depth) return
    view.depth.holder.destroy({ children: true })
    view.depth.rt.destroy(true)
    view.depth = null
  }

  /**
   * Paints the depth map of every layer that uses one, aligned with its photo.
   *
   * It goes at the END of the step, with the photo's freshly computed global
   * transform: if it were painted earlier, with the previous pass's, a moving
   * layer would carry the map one frame behind. That way it works the same in
   * the preview as in the export, which also draws a step and then renders.
   */
  private updateDepthMaps() {
    for (const view of this.views.values()) {
      const d = view.depth
      if (!d) continue
      // On a video the map is rebuilt while you watch: in the preview the
      // current frame's is requested and it carries on (it will arrive in one or
      // two), and when exporting `depthFramesReady()` has already waited for it
      // before drawing.
      if (view.depthVideo && !this.offline) {
        // On the ping-pong's way back what is seen is the reversed copy: the
        // map has to come from THAT frame, not from the original, which is
        // stopped.
        const fuente =
          view.reverso?.texture && view.sprite?.texture === view.reverso.texture
            ? view.reverso.video
            : view.video
        if (fuente) view.depthVideo.refresh(fuente)
      }
      const mapa = view.depthVideo
        ? view.depthVideo.texture
        : view.loadedUrl
          ? depthTexture(view.loadedUrl)
          : null
      if (!mapa || !view.sprite) {
        d.listo = false
        continue
      }
      d.sprite.texture = mapa
      // The map is smaller than the photo: it is stretched to its size and,
      // with the same transform, lands on it pixel for pixel.
      d.sprite.scale.set(view.sprite.texture.width / mapa.width, view.sprite.texture.height / mapa.height)
      this.app.renderer.render({
        container: d.holder,
        target: d.rt,
        clear: true,
        transform: view.sprite.getGlobalTransform(),
      })
      d.listo = true
    }
  }

  /**
   * Applies one tree level's effects and descends into the children.
   *
   * On a layer, the transforms move its sprite; on a group they move the whole
   * container, so they drag all of its children at once (and multiply with
   * theirs, as they should).
   */
  private animate(
    nodes: LayerNode[],
    dt: number,
    format: { width: number; height: number },
    frozen = false,
  ) {
    for (const node of nodes) {
      const view = this.views.get(node.id)
      if (!view || !node.visible) continue

      // The placement belongs to the NODE, not to the chain: it always exists
      // and does not depend on there being any effects.
      const placed = this.transformValues(node, dt, frozen)
      // It is stored for whoever has to convert screen pixels into movement of
      // this node (dragging on the canvas). See `LayerView`.
      view.placed = placed

      // Opacity is one more placement channel, so it is applied here and not
      // when reconciling: it can come modulated by the audio and change on every
      // frame. It goes on the surface `syncLevel` chose (the container, the
      // trail's sprite or the clipping one), which is the same one that carries
      // the blending.
      if (view.surface) {
        view.surface.alpha = Math.max(0, Math.min(1, placed.opacity / 100))
      }

      const trail = IDENTITY_TRAIL()
      const echo = IDENTITY_ECHO()
      const timeFlow = IDENTITY_TIME()

      // The depth map, if any effect on the layer reads it.
      this.ensureDepth(view, node, format)
      for (const fx of node.effects) {
        if (!fx.enabled) continue
        const def = EFFECT_MAP[fx.type]
        // A type this build does not know (a project from a newer version): it
        // is ignored silently, which beats blowing up the frame.
        if (!def) continue

        const values = this.paramValues(fx, def, dt, frozen)

        // The engine no longer knows what 'trailZoom' is, nor any other name:
        // each effect declares its own and here it is only handed the
        // accumulator.
        if (def.kind === 'trail') {
          def.applyTrail(values, trail)
        } else if (def.kind === 'time') {
          def.applyTime(values, timeFlow)
        } else if (def.kind === 'echo') {
          def.applyEcho(values, echo)
        } else {
          const entry = view.filters.get(fx.id)
          if (entry) {
            def.apply(
              entry.filter,
              values,
              this.renderContext(fx.id, format, view),
              staticParams(fx, def),
            )
            if (def.isNeutral) entry.filter.enabled = !def.isNeutral(values)
          }
        }
      }

      // A fully transparent layer still pays for every pass of its chain. Skipped
      // only when nothing else reads what it draws: a texture, a trail, an echo
      // or a filter that keeps a history of its input.
      if (view.surface) {
        view.surface.renderable =
          view.surface.alpha > 0 ||
          !!(view.offscreen || view.trail || echo.steps > 0) ||
          node.effects.some((e) => e.type === 'duplicate' || e.type === 'timeDisplace')
      }

      // The shape, if there is one: it is redrawn here and not when reconciling
      // because its controls are modulated like any other and their value is
      // only known now.
      if (!isGroup(node) && node.mediaType === 'shape') {
        this.drawShape(view, node, dt, frozen)
      }

      // And the text, for the same reason: its controls are modulated like any other.
      if (!isGroup(node) && node.mediaType === 'text') {
        this.drawText(view, node, dt, frozen)
      }

      // And the gradient.
      if (!isGroup(node) && node.mediaType === 'gradient') {
        this.drawGradient(view, node, dt, frozen)
      }

      // The instantaneous speed is published, clamped to what a video element
      // knows how to play. The position does NOT come from here but from the
      // time map; this only puts the playbackRate in place (see LayerView).
      view.speedNow = Math.max(1 / 16, Math.min(16, timeFlow.speed))

      const dx = (placed.x / 100) * format.width
      const dy = (placed.y / 100) * format.height
      const radians = (placed.rotation * Math.PI) / 180

      // The per-axis stretch multiplies the uniform scale: 1 = leave alone.
      const sx = placed.scale * placed.stretchX
      const sy = placed.scale * placed.stretchY

      if (isGroup(node)) {
        // The pivot is already at the stage's centre: it has to be put back
        // there by adding the offset, or the group would come out out of
        // place.
        view.container.scale.set(sx, sy)
        view.container.rotation = radians
        view.container.position.set(format.width / 2 + dx, format.height / 2 + dy)
        this.animate(node.children, dt, format, frozen)
      } else {
        /*
          El contenido de la capa: la imagen cargada, la forma dibujada o el
          texto rasterizado. Los tres se colocan igual —son `Container`— y la
          única diferencia es la escala de partida: una imagen se encoge para
          CABER en el formato (`baseScale`), mientras que una forma y un texto
          ya se dibujan en unidades de la mesa y parten de 1.

          Este bloque decía `else if (view.sprite)` cuando llegaron las formas, y
          el resultado fue una forma perfecta clavada en el centro, sin posición,
          ni escala, ni giro, y sin ningún error por ninguna parte. Por eso lo
          que se coloca es «el contenido», no un tipo concreto.
        */
        const contenido = view.sprite ?? view.graphics ?? view.text ?? view.gradient?.sprite
        if (contenido) {
          const base = view.sprite ? view.baseScale : 1
          // The camera's mirroring goes HERE: this line rewrites the scale on
          // every frame, so applying it anywhere else would be lost on the next
          // one. Only with the camera connected: the placeholder explaining that
          // it is missing has text, and mirrored it would not read.
          const espejo = view.liveVideo && view.mirror ? -1 : 1
          contenido.scale.set(base * sx * espejo, base * sy)
          contenido.rotation = radians
          // The position is recomputed in full every frame (the format's centre
          // plus the offset), instead of accumulating on the previous one.
          contenido.position.set(format.width / 2 + dx, format.height / 2 + dy)
        }
      }

      /*
        El eco, DESPUÉS de colocar el contenido y ANTES de la estela.

        El orden importa: la textura tiene que recoger el nodo ya colocado en
        este fotograma, y la estela —si la hay— tiene que acumular el conjunto
        con sus copias, no solo la capa suelta.
      */
      if (!isGroup(node) && echo.steps > 0) {
        this.drawEcho(view, echo, format)
        /*
          El holder de las copias es HERMANO de la capa, nunca hijo suyo.

          Parece un detalle de dónde colgarlo y es la diferencia entre que
          funcione y que no: las copias muestran instantáneas del contenedor de
          la capa, y archivar una nueva mientras el holder cuelga dentro pondría
          como fuente del render la misma textura que se está escribiendo. Es un
          bucle de realimentación, y WebGL lo resuelve devolviendo transparente:
          las copias salían perfectamente colocadas y perfectamente invisibles.
        */
        const state = view.echo!
        const surface = view.surface ?? view.container
        const padre = surface.parent
        if (padre) {
          if (state.holder.parent !== padre) padre.addChild(state.holder)
          /*
            El orden se fija por zIndex, NO por el índice en el padre: la pila de
            capas se ordena así (`surface.zIndex = nodes.length - i`) y el padre
            tiene `sortableChildren`, de modo que colocar el holder por índice no
            servía de nada — se reordenaba solo y acababa con zIndex 0, o sea al
            fondo de TODAS las capas, no detrás de la suya.

            Media unidad arriba o abajo lo deja pegado a su capa sin invadir el
            hueco de la vecina, que está a una unidad entera.
          */
          state.holder.zIndex = surface.zIndex + (echo.inFront ? 0.5 : -0.5)
        }
      } else if (view.echo) {
        this.dropEcho(view)
      }

      // The trail is composed AFTER moving the content: that way it picks up
      // this frame's position, not the previous one's. And after descending into
      // the children, so a group accumulates its already animated children.
      // While paused it is NOT composed: the accumulation stays as it is (if it
      // kept fading, the trail would disappear while you choose the frame).
      if (trail.seconds !== null && !frozen) {
        this.drawTrail(view, trail.seconds, dt, trail.zoom, trail.spin)
      }

      // Rendering into the stable texture of whoever acts as a mask or is
      // clipped. It goes last so it picks up this frame's already animated
      // state.
      if (view.offscreen) {
        const fuente = view.trail ? view.trail.sprite : view.container
        this.app.renderer.render({ container: fuente, target: view.offscreen, clear: true })
      }
    }
  }

  /** Repositions/rescales a layer's image to "contain" it within the format. */
  private layoutView(view: LayerView) {
    const { format } = useStore.getState()
    if (!view.sprite) return
    const tex = view.sprite.texture
    view.baseScale = Math.min(format.width / tex.width, format.height / tex.height)
    view.sprite.position.set(format.width / 2, format.height / 2)
    view.sprite.scale.set(view.baseScale)
  }

  /** The resolution the preview is drawn at. */
  private get previewResolution(): number {
    return (window.devicePixelRatio || 1) * this.previewQuality
  }

  /** Changes the preview's quality and repaints. */
  setPreviewQuality(quality: number) {
    if (quality === this.previewQuality) return
    this.previewQuality = quality
    // During an export the exporter is in charge: it will apply when it ends.
    if (!this.exporting) this.resize()
  }

  /** Fits the render to the format's resolution and scales the canvas on screen. */
  resize() {
    const { format } = useStore.getState()
    // Resizing during an export would stomp on its resolution and the file
    // would come out the wrong size.
    this.app.renderer.resize(
      format.width,
      format.height,
      this.exporting ? this.app.renderer.resolution : this.previewResolution,
    )
    // The centre of the filters that rotate or zoom no longer has to be
    // refreshed here: each one sets it in its `apply`, on every frame.
    for (const view of this.views.values()) this.layoutView(view)
    this.refreshTrails()

    const host = this.app.canvas.parentElement
    if (!host) return
    const pad = 48
    this.fitScale = Math.min(
      (host.clientWidth - pad) / format.width,
      (host.clientHeight - pad) / format.height,
      1,
    )
    this.applyCanvasSize()
  }

  /**
   * The canvas's size and place on screen: fit-to-viewport × zoom, panned.
   *
   * The pan is a CSS `translate` over the centred position the viewport already
   * gives. Everything that measures the canvas with `getBoundingClientRect` —
   * the selection frame and its handles — picks it up on its own, without
   * knowing it exists. It is clamped here, on every change, because the limit
   * also changes when the viewport (the window), the format or the zoom
   * change.
   */
  private applyCanvasSize() {
    const { format } = useStore.getState()
    const host = this.app.canvas.parentElement
    if (host) {
      const v = clampPan(this.vista, {
        fit: this.fitScale,
        formatW: format.width,
        formatH: format.height,
        hostW: host.clientWidth,
        hostH: host.clientHeight,
      })
      this.viewPanX = v.panX
      this.viewPanY = v.panY
    }
    const s = this.fitScale * this.viewZoom
    this.app.canvas.style.width = `${format.width * s}px`
    this.app.canvas.style.height = `${format.height * s}px`
    this.app.canvas.style.transform = `translate(${this.viewPanX}px, ${this.viewPanY}px)`
  }

  /**
   * Switches the canvas to resolution 1 so the export comes out at EXACTLY the
   * format's pixels: with `devicePixelRatio` 2 the canvas is twice the size
   * (3840×2160 on a 16:9), which MediaRecorder cannot sustain in real time.
   */
  private useExportResolution(scale = 1) {
    this.exporting = true
    const { format } = useStore.getState()
    this.exportScale = scale
    this.app.renderer.resize(format.width, format.height, scale)
    // Changing the scale invalidates the trail and mask textures. Rebuilding
    // them is not enough: the tree has to be assembled again, because the
    // sprites and the clipping filter still point at the old ones (already
    // destroyed) and the render hangs.
    this.syncLayers(useStore.getState().layers)
    // The trails move to the export's resolution KEEPING their accumulation.
    this.refreshTrails()
    for (const view of this.views.values()) this.layoutView(view)
    this.applyCanvasSize()
  }

  /** Prepares the canvas for recording and returns its video stream. */
  beginExport(fps: number): MediaStream {
    this.useExportResolution()
    return this.app.canvas.captureStream(fps)
  }

  /**
   * Offline mode: the exporter is in charge, not the clock.
   *
   * The ticker is stopped so nobody else draws between frames, and the export's
   * resolution is adopted. It returns the canvas, which is what gets encoded.
   */
  beginOffline(scale = 1, startTime = 0): HTMLCanvasElement {
    this.offline = true
    this.offlineTime = startTime
    for (const view of this.views.values()) view.video?.pause()
    this.app.ticker.stop()
    // Nothing of what was being previewed may reach the file: two exports of
    // the same project have to match.
    this.t = startTime
    this.envelopes.clear()
    this.slowAverages.clear()
    this.lastOnsets.clear()
    for (const view of this.views.values()) {
      this.dropTrail(view)
      this.dropEcho(view)
    }
    this.useExportResolution(scale)
    return this.app.canvas
  }

  /**
   * Draws ONE frame of the offline render, advancing the internal clock by
   * `dt`.
   *
   * `songTime` is the song instant this frame corresponds to. Giving it is what
   * makes the exported video match the preview: the LFOs read that instant, not
   * how many frames have been drawn. Without it, it advances by `dt`, which is
   * what the visual tests want.
   */
  renderFrame(dt: number, songTime?: number) {
    this.offlineTime = songTime ?? this.offlineTime + dt
    this.step(dt)
    this.app.renderer.render(this.app.stage)
  }

  /** Closes offline mode and hands control back to the ticker. */
  endOffline() {
    this.offline = false
    this.endExport()
    this.app.ticker.start()
  }

  /**
   * Draws a few frames into the void so the filters' shaders compile BEFORE
   * recording starts: that compilation is precisely the stutter that sneaks into
   * the beginning of the video in a real-time recording.
   */
  /**
   * What each effect in the selected node's chain costs, in ms per frame.
   *
   * **It is measured by switching off, not by timing.** Wrapping each filter's
   * application in `performance.now()` would give pretty, false numbers: the GPU
   * works asynchronously, so the CPU's clock only measures what it costs to
   * QUEUE the work, not to do it. Here the whole chain is drawn, then drawn
   * again without ONE effect, and the difference is what that effect cost. Each
   * round ends by reading one pixel from the canvas, which forces the GPU to
   * finish everything pending before answering: without that read it would be
   * measuring the queue, not the work.
   *
   * The effects are switched off one at a time and not cumulatively because the
   * cost is not additive — a trail changes what the filters above it cost — and
   * what the user wants to know is «how much do I save if I remove THIS one».
   */
  async benchmarkChain(frames = 24): Promise<{ id: string; type: string; ms: number }[]> {
    const { selectedLayerId, layers } = useStore.getState()
    const nodo = selectedLayerId ? findNodeIn(layers, selectedLayerId) : null
    if (!nodo || nodo.effects.length === 0) return []

    const activos = nodo.effects.filter((e) => e.enabled)
    const original = nodo.effects

    const medir = async (efectos: EffectInstance[]): Promise<number> => {
      this.aplicarCadenaMedida(nodo.id, efectos)
      // A couple of warm-up frames: the first of a new chain pays for the
      // shader compilation, which is not part of the per-frame cost.
      this.warmUp(3)
      const t0 = performance.now()
      for (let i = 0; i < frames; i++) {
        this.step(1 / 60)
        this.app.renderer.render(this.app.stage)
      }
      await leerUnPixel(this.app.canvas as HTMLCanvasElement)
      return (performance.now() - t0) / frames
    }

    try {
      const conTodo = await medir(original)
      const salida: { id: string; type: string; ms: number }[] = []
      for (const fx of activos) {
        const sin = await medir(original.map((e) => (e.id === fx.id ? { ...e, enabled: false } : e)))
        // The floor at 0 is deliberate: measurement noise can give negative
        // differences on cheap effects, and a «−0.03 ms» means nothing.
        salida.push({ id: fx.id, type: fx.type, ms: Math.max(0, conTodo - sin) })
      }
      return salida.sort((a, b) => b.ms - a.ms)
    } finally {
      this.aplicarCadenaMedida(nodo.id, original)
      this.warmUp(2)
    }
  }

  /** Puts a chain into the engine WITHOUT touching the document (for measuring only). */
  private aplicarCadenaMedida(nodeId: string, efectos: EffectInstance[]) {
    const { layers } = useStore.getState()
    this.syncLayers(mapNode(layers, nodeId, (n) => ({ ...n, effects: efectos }) as LayerNode))
  }

  warmUp(frames = 6) {
    for (let i = 0; i < frames; i++) {
      this.step(1 / 60)
      this.app.renderer.render(this.app.stage)
    }
  }

  /**
   * Captures the current frame at the format's exact pixels. It repaints before
   * reading: the ticker may not have drawn at the new resolution yet.
   */
  async snapshot(mimeType: string, quality: number, scale = 1): Promise<Blob> {
    const { format } = useStore.getState()
    this.useExportResolution(scale)
    try {
      // Changing the scale rebuilds the mask textures, which come out EMPTY: an
      // animation step has to be taken (with dt 0, which moves nothing) so they
      // fill before reading the canvas. The trail ones keep their accumulation
      // (refreshTrails renders it into the new texture) and while paused that
      // step does not even touch them: the PNG comes out with the trail frozen
      // as it was.
      this.step(0)
      this.app.renderer.render(this.app.stage)
      const salida = scale > 1 ? downscale(this.app.canvas, format) : this.app.canvas
      return await new Promise<Blob>((resolve, reject) => {
        salida.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo leer el lienzo'))),
          mimeType,
          quality,
        )
      })
    } finally {
      this.endExport()
    }
  }

  /** Returns the canvas to screen resolution when the export ends. */
  endExport() {
    const { format } = useStore.getState()
    this.exportScale = 1
    this.exporting = false
    this.app.renderer.resize(format.width, format.height, this.previewResolution)
    this.syncLayers(useStore.getState().layers)
    // Back to screen resolution, again without losing the accumulation.
    this.refreshTrails()
    for (const view of this.views.values()) this.layoutView(view)
    this.applyCanvasSize()
  }

  /**
   * Keeps every video-with-speed-effects' time map up to date.
   *
   * The key sums up EVERYTHING that changes the integral: the time effects with
   * their controls, the beat, the REFERENCED LFOs (only those: touching an LFO
   * that is not used here must rebuild nothing), the loaded track and its
   * duration. If the key does not change, nothing happens — this runs on every
   * store change.
   *
   * While it recomputes, the previous table is kept: jumping to natural speed
   * during the computation would make the video lurch with every touch of a
   * slider.
   */
  private syncTimeMaps(nodes: LayerNode[]) {
    const { tempo, lfos, duration } = useStore.getState()
    const audioUrl = audioEngine.sourceUrl ?? ''
    const vivos = new Set<string>()

    const walk = (list: LayerNode[]) => {
      for (const node of list) {
        if (isGroup(node)) {
          // A speed effect on a group does nothing: the group has no video of
          // its own. The panel already says so.
          walk(node.children)
          continue
        }
        if (node.mediaType !== 'video') continue
        const activos = node.effects.filter(
          (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'time',
        )
        if (activos.length === 0) continue
        vivos.add(node.id)

        const usados = new Set(
          activos.flatMap((e) =>
            Object.values(e.params)
              .filter((p) => isNumberParam(p) && p.mod.kind === 'lfo')
              .map((p) => (isNumberParam(p) && p.mod.kind === 'lfo' ? p.mod.lfoId : '')),
          ),
        )
        const key = JSON.stringify([
          // With a randomizer, it and the effect's id go in too: the id is the
          // randomness's seed, so two identical effects do not give the same
          // map.
          activos.map((e) => ({ t: e.type, p: e.params, r: e.random, i: e.random ? e.id : null })),
          tempo,
          lfos.filter((l) => usados.has(l.id)),
          audioUrl,
          Math.round(duration * 100),
          TIME_MAP_RATE,
          // Same reason as in `spectrogramFor`: the map was built over rows
          // carrying a specific correction.
          audioEngine.autoGainDb.toFixed(2),
        ])

        const previo = this.timeMaps.get(node.id)
        if (previo?.key === key) continue

        const state: TimeMapState = {
          key,
          rate: TIME_MAP_RATE,
          table: previo?.table ?? null,
          promise: null,
        }
        state.promise = this.computeTimeMap(activos)
          .then((table) => {
            // If a newer key arrived while it was computing, this result
            // describes nothing any more: it is thrown away without touching the
            // state.
            if (this.timeMaps.get(node.id) !== state) return
            state.table = table
            state.promise = null
          })
          .catch((error) => {
            console.error('No se pudo calcular el mapa de tiempo:', error)
            if (this.timeMaps.get(node.id) === state) state.promise = null
          })
        this.timeMaps.set(node.id, state)
      }
    }
    walk(nodes)

    // Out go the maps of nodes that no longer need them.
    for (const id of [...this.timeMaps.keys()]) {
      if (!vivos.has(id)) this.timeMaps.delete(id)
    }
  }

  /**
   * Builds the table: the integral of the speed over the whole song.
   *
   * Each control contributes its signal step by step — analytically if it comes
   * from an LFO, measured over the spectrogram if it comes from the sound — and
   * at each step the effect is evaluated EXACTLY as `animate` would, with
   * `modulate` and `applyTime`. That is what guarantees the table and the live
   * run tell the same story.
   */
  private async computeTimeMap(efectos: EffectInstance[]): Promise<Float64Array> {
    const { tempo, lfos, duration } = useStore.getState()
    const rate = TIME_MAP_RATE
    // With no audio there is no clock advancing, but the offline render can ask
    // for any instant: 10 minutes of table cover any reasonable use.
    const seconds = duration > 0 ? duration + 1 : 600
    const steps = Math.max(2, Math.round(seconds * rate))
    const dt = 1 / rate

    // Is the spectrogram needed? Only if some control hangs from the sound.
    const necesitaAudio = efectos.some((e) =>
      Object.values(e.params).some(
        (p) => isNumberParam(p) && p.mod.kind === 'audio' && p.mod.amount !== 0 && !p.mod.stem,
      ),
    )
    const spec =
      necesitaAudio && audioEngine.sourceUrl
        ? await this.spectrogramFor(audioEngine.sourceUrl, seconds, rate)
        : null

    // Each control's signal, precomputed step by step.
    const señales = new Map<string, Float32Array | null>()
    for (const fx of efectos) {
      const def = EFFECT_MAP[fx.type]
      if (def?.kind !== 'time') continue
      for (const p of def.params) {
        const state = fx.params[p.key]
        // A control that is not a number has no signal: it is not modulated.
        const mod = state && isNumberParam(state) ? state.mod : null
        if (!mod || mod.amount === 0) {
          señales.set(`${fx.id}:${p.key}`, null)
          continue
        }
        if (mod.kind === 'lfo') {
          const lfo = findLfo(lfos, mod.lfoId)
          if (!lfo) {
            señales.set(`${fx.id}:${p.key}`, null)
            continue
          }
          const curva = new Float32Array(steps)
          for (let i = 0; i < steps; i++) curva[i] = lfoSignal(lfo, tempo, i * dt)
          señales.set(`${fx.id}:${p.key}`, curva)
        } else if (mod.stem) {
          // One instrument: its table, read at each step's instant. Nothing
          // else changes — the same shaping over the same kind of rows.
          const filas = await stemFrames.tabla(mod.stem)
          if (!filas) {
            señales.set(`${fx.id}:${p.key}`, null)
            continue
          }
          const { low, high } = mod.band
          const energia = (i: number) => {
            const fila = filaEn(filas, i * dt)
            return fila ? energyOf(fila, STEM_RATE, low, high) : 0
          }
          const flujo = (i: number) => {
            const fila = filaEn(filas, i * dt)
            const prev = filaEn(filas, i * dt - 1 / STEM_FPS)
            return i < 1 || !fila || !prev || prev === fila ? 0 : fluxOf(fila, prev, STEM_RATE, low, high)
          }
          señales.set(`${fx.id}:${p.key}`, shapedCurve(energia, mod.shape, steps, dt, flujo))
        } else if (spec) {
          // The band's energy per step, with the SAME calculation as the live
          // analyser, and then the same shaping.
          const ultimo = spec.rows.length - 1
          const energia = (i: number) =>
            ultimo < 0
              ? 0
              : // The loudness correction is already applied in the rows: the
                // worker computed them with the window shifted.
                energyOf(spec.rows[Math.min(i, ultimo)], spec.sampleRate, mod.band.low, mod.band.high)
          // And the flux, which is what fires beat mode: the rise against the
          // previous row. Without this, a control in beat mode driving a video's
          // speed would never fire in the export while it did in the preview —
          // the divergence this project does not allow.
          const flujo = (i: number) =>
            ultimo < 1 || i < 1
              ? 0
              : fluxOf(
                  spec.rows[Math.min(i, ultimo)],
                  spec.rows[Math.min(i - 1, ultimo)],
                  spec.sampleRate,
                  mod.band.low,
                  mod.band.high,
                )
          señales.set(`${fx.id}:${p.key}`, shapedCurve(energia, mod.shape, steps, dt, flujo))
        } else {
          // It hangs from the sound but there is no audio loaded: signal 0, control still.
          señales.set(`${fx.id}:${p.key}`, null)
        }
      }
    }

    // The speed at each step: every effect evaluated as `animate` would.
    const speedAt = (i: number): number => {
      const delta = IDENTITY_TIME()
      for (const fx of efectos) {
        const def = EFFECT_MAP[fx.type]
        if (def?.kind !== 'time') continue
        const values: Record<string, number> = {}
        for (const p of def.params) {
          const state = fx.params[p.key]
          if (!state || !isNumberParam(state)) {
            values[p.key] = p.default
            continue
          }
          const curva = señales.get(`${fx.id}:${p.key}`)
          const señal = curva ? curva[Math.min(i, curva.length - 1)] : 0
          // With keyframes, the base is also read at THIS step's instant.
          values[p.key] = modulate(baseAt(state, i * dt), señal, state.mod.amount, p.min, p.max)
          // The randomizer moves «Velocidad» too: the map has to see it or the
          // exported video's position would not be the preview's.
          const azar = fx.random
          if (azar && azar.amount !== 0 && isRandomizable(p)) {
            const r = randomSignal(fx.id, p.key, azar, tempo, i * dt)
            values[p.key] = withRandom(values[p.key], r, azar.amount, p.min, p.max)
          }
        }
        def.applyTime(values, delta)
      }
      return Math.max(1 / 16, Math.min(16, delta.speed))
    }

    return buildTimeMap(speedAt, steps, rate)
  }

  /**
   * The offline spectrogram for the time maps, cached.
   *
   * This used to come in 15 s chunks with half a second of PRE-ROLL discarded
   * per chunk. That was not a whim: in one go it was seconds of frozen main
   * thread right after letting go of a slider, and since the temporal smoothing
   * did not travel between calls, without the warm-up the seam between chunks
   * showed up as a bump of energy that was not in the music.
   *
   * In the worker none of that is needed: the whole range is asked for at once,
   * the smoothing is genuinely continuous — not an approximation with pre-roll —
   * and the main thread never notices. The chunking disappears, and its seams
   * with it.
   */
  private spectrogramFor(
    url: string,
    seconds: number,
    rate: number,
  ): Promise<{ rows: Uint8Array[]; sampleRate: number }> {
    // The loudness correction is part of the key: the rows are computed with
    // the decibel window already shifted, so when the switch is turned off the
    // stored ones stop being valid. Without this, the setting had no effect on
    // the video's speed until the track changed.
    const key = `${url}|${Math.round(seconds)}|${rate}|${audioEngine.autoGainDb.toFixed(2)}`
    if (this.specCache?.key === key) return this.specCache.promise

    const promise = (async () => {
      // `decode()` is cached; the buffer is only needed for its sample rate,
      // which is what turns bins into hertz. It has to be the file's (the same
      // one the worker analysed with) and not the AudioContext's, which may not
      // match.
      const buffer = await audioEngine.decode()
      const rows = await spectrogramClient.rows(0, seconds, rate)
      return { rows, sampleRate: buffer.sampleRate }
    })()

    this.specCache = { key, promise }
    return promise
  }

  /**
   * Waits for every time map to be built.
   *
   * The exporter calls it BEFORE drawing the first frame: otherwise the first
   * ones would come out with the old table (or with none) and the rest with the
   * new one, and the cut would be baked into the file.
   */
  async timeMapsReady(): Promise<void> {
    // An edit may still be waiting for the debounce.
    this.syncTimeMaps(useStore.getState().layers)
    for (let ronda = 0; ronda < 10; ronda++) {
      const pendientes = [...this.timeMaps.values()]
        .map((s) => s.promise)
        .filter((p): p is Promise<void> => p !== null)
      if (pendientes.length === 0) return
      await Promise.all(pendientes)
    }
  }

  /**
   * Song time → "consumed" time according to the node's map.
   *
   * With no map (or one still being built for the first time) it returns the
   * identity, which is natural speed. Both the instant AND the loop's origin are
   * converted: the stretch repeats over consumed time, so both ends have to be
   * on the same scale.
   */
  private mappedTimes(nodeId: string, time: number, base: number): { t: number; b: number } {
    const st = this.timeMaps.get(nodeId)
    if (!st?.table) return { t: time, b: base }
    return {
      t: mapLookup(st.table, time, st.rate),
      b: mapLookup(st.table, base, st.rate),
    }
  }

  /**
   * A layer's video duration, or 0 if it is not known yet.
   *
   * The stretch panel asks the question. It lives here because the `<video>`
   * element belongs to the engine: the document does not store the duration — it
   * is a property of the file, not of the project — and until the browser reads
   * the metadata it does not exist.
   */
  videoDuration(nodeId: string): number {
    const d = this.views.get(nodeId)?.video?.duration
    return typeof d === 'number' && Number.isFinite(d) ? d : 0
  }

  /** The scale the canvas is seen at on screen: the fit × the user's zoom. */
  viewScale() {
    return this.fitScale * this.viewZoom
  }

  /**
   * Translates a mouse gesture into ONE node's movement, as a % of the stage.
   *
   * Two conversions, and neither is optional:
   *
   * 1. **Screen → stage.** The canvas is shown scaled by CSS (what fits in the
   *    viewport, times the pinch zoom). Without dividing by that scale, a drag
   *    at 200% zoom would move the layer twice as far as you see.
   * 2. **Stage → the parent's space.** A node's position is written in ITS
   *    group's coordinates, not the stage's. If that group is rotated 45°,
   *    dragging horizontally has to be split between its X and its Y or the
   *    layer goes off diagonally. The groups are undone from the outermost to
   *    the innermost, which is the exact inverse of the order `animate` composed
   *    them in.
   *
   * The rotation and the scale being undone are the ALREADY MODULATED ones from
   * the last frame (`view.placed`), not the document's: if a group is spinning
   * with the music, the mouse has to follow the group you see.
   */
  dragDelta(nodeId: string, dxScreen: number, dyScreen: number): { dx: number; dy: number } {
    const escala = this.viewScale() || 1
    return this.toParentSpace(nodeId, dxScreen / escala, dyScreen / escala)
  }

  /**
   * The same for a keyboard nudge, which already arrives as a % of the stage.
   *
   * It goes through the same inversion and is not written straight into the
   * channel because the arrows are read ON SCREEN: «left» has to take the layer
   * to the left of the stage even if its group is rotated 90°.
   */
  nudgeDelta(nodeId: string, dxPct: number, dyPct: number): { dx: number; dy: number } {
    const { format } = useStore.getState()
    return this.toParentSpace(
      nodeId,
      (dxPct / 100) * format.width,
      (dyPct / 100) * format.height,
    )
  }

  /** From stage pixels to a % in the space of the group the node hangs from. */
  private toParentSpace(nodeId: string, px: number, py: number): { dx: number; dy: number } {
    const { format, layers } = useStore.getState()
    let x = px
    let y = py

    for (const grupo of ancestorsOf(layers, nodeId)) {
      // With no frame drawn yet there is nothing to undo: the gesture is let
      // through as it is instead of being discarded.
      const p = this.views.get(grupo.id)?.placed
      if (!p) continue
      const rad = (-p.rotation * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const rx = x * cos - y * sin
      const ry = x * sin + y * cos
      // The per-axis stretch multiplies the uniform scale, just as when painting.
      const sx = p.scale * p.stretchX
      const sy = p.scale * p.stretchY
      // A group squashed to zero has no inverse; the gesture is left unscaled
      // instead of returning infinity and sending the layer nowhere.
      x = Math.abs(sx) > 1e-6 ? rx / sx : rx
      y = Math.abs(sy) > 1e-6 ? ry / sy : ry
    }

    return { dx: (x / format.width) * 100, dy: (y / format.height) * 100 }
  }

  /**
   * Each requested node's box, in SCREEN pixels relative to the canvas's
   * viewport, ready to draw a frame over it.
   *
   * It is four corners and not a rectangle because a rotated node has no
   * horizontal sides: returning `{x,y,width,height}` would force whoever draws
   * to reconstruct the rotation, and the frame of a group rotated 30° would come
   * out straight.
   *
   * It is measured against what was really painted (`worldTransform`), so the
   * box picks up the ALREADY MODULATED placement and that of all its parents
   * too. A node whose group pulses with the kick has a frame that pulses with
   * it.
   */
  /**
   * From a screen point to a SHAPE's units (% of the stage's short side, with
   * its centre at the origin). It is what the pen uses to drop a point where you
   * click even if the layer is moved, rotated or scaled, or inside a group that
   * is.
   */
  shapePointFromClient(id: string, clientX: number, clientY: number): { x: number; y: number } | null {
    const g = this.views.get(id)?.graphics
    if (!g) return null
    const escala = this.viewScale()
    const caja = (this.app.canvas as HTMLCanvasElement).getBoundingClientRect()
    const local = g.worldTransform.applyInverse(
      new Point((clientX - caja.left) / escala, (clientY - caja.top) / escala),
    )
    const { format } = useStore.getState()
    const u = Math.min(format.width, format.height) / 100
    return { x: local.x / u, y: local.y / u }
  }

  /** The opposite: from a shape's units to the canvas viewport's coordinates. */
  shapePointToHost(id: string, p: { x: number; y: number }): { x: number; y: number } | null {
    const g = this.views.get(id)?.graphics
    const lienzo = this.app.canvas as HTMLCanvasElement
    const host = lienzo.parentElement
    if (!g || !host) return null
    const escala = this.viewScale()
    const cajaLienzo = lienzo.getBoundingClientRect()
    const cajaHost = host.getBoundingClientRect()
    const { format } = useStore.getState()
    const u = Math.min(format.width, format.height) / 100
    const m = g.worldTransform
    const x = p.x * u
    const y = p.y * u
    return {
      x: (m.a * x + m.c * y + m.tx) * escala + cajaLienzo.left - cajaHost.left,
      y: (m.b * x + m.d * y + m.ty) * escala + cajaLienzo.top - cajaHost.top,
    }
  }

  selectionQuads(ids: readonly string[]): { id: string; points: { x: number; y: number }[] }[] {
    const escala = this.viewScale()
    const lienzo = this.app.canvas as HTMLCanvasElement
    const host = lienzo.parentElement
    if (!host) return []
    // The canvas is centred within its viewport: without this offset, the frame
    // would come out stuck to the panel's top-left corner.
    const cajaLienzo = lienzo.getBoundingClientRect()
    const cajaHost = host.getBoundingClientRect()
    const offX = cajaLienzo.left - cajaHost.left
    const offY = cajaLienzo.top - cajaHost.top

    const out: { id: string; points: { x: number; y: number }[] }[] = []
    for (const id of ids) {
      const view = this.views.get(id)
      if (!view) continue
      /*
        Which object the box is measured on: on a group, its container (which
        wraps the children); on a layer, its content — image, shape or text —
        which is what carries the placement. Measuring a layer's container would
        give the whole stage's box when the layer has a trail, because its
        accumulator takes up everything.
      */
      const nodo = findNodeIn(useStore.getState().layers, id)
      const obj = nodo && isGroup(nodo) ? view.container : (view.sprite ?? view.graphics ?? view.text ?? view.gradient?.sprite ?? null)
      if (!obj) continue
      const b = obj.getLocalBounds()
      // A node with nothing inside (a freshly created, empty group) has no box
      // to show; returning a zero-sized one would put four handles together.
      if (!(b.maxX > b.minX) || !(b.maxY > b.minY)) continue
      const m = obj.worldTransform
      const esquinas: [number, number][] = [
        [b.minX, b.minY],
        [b.maxX, b.minY],
        [b.maxX, b.maxY],
        [b.minX, b.maxY],
      ]
      out.push({
        id,
        points: esquinas.map(([x, y]) => ({
          x: (m.a * x + m.c * y + m.tx) * escala + offX,
          y: (m.b * x + m.d * y + m.ty) * escala + offY,
        })),
      })
    }
    return out
  }

  /** The view, in the shape `viewport.ts`'s arithmetic uses. */
  private get vista(): ViewState {
    return { zoom: this.viewZoom, panX: this.viewPanX, panY: this.viewPanY }
  }

  private aplicarVista(v: ViewState) {
    this.viewZoom = v.zoom
    this.viewPanX = v.panX
    this.viewPanY = v.panY
    this.applyCanvasSize()
  }

  /**
   * Zoom around a window point — the cursor —: whatever is underneath stays
   * underneath. It is what the pinch and ⌘ + wheel do.
   */
  zoomAt(factor: number, clientX: number, clientY: number) {
    const host = this.app.canvas.parentElement
    if (!host) return this.zoomBy(factor)
    const caja = host.getBoundingClientRect()
    this.aplicarVista(
      zoomAtPoint(this.vista, factor, {
        x: clientX - (caja.left + caja.width / 2),
        y: clientY - (caja.top + caja.height / 2),
      }),
    )
  }

  /** Zoom around the viewport's centre: the keyboard shortcuts use it. */
  zoomBy(factor: number) {
    this.aplicarVista(zoomAtPoint(this.vista, factor, { x: 0, y: 0 }))
  }

  /** Pans the view, in screen pixels. */
  panBy(dx: number, dy: number) {
    this.aplicarVista({ zoom: this.viewZoom, panX: this.viewPanX + dx, panY: this.viewPanY + dy })
  }

  /** The whole stage, centred in the viewport. */
  fitView() {
    this.aplicarVista({ zoom: 1, panX: 0, panY: 0 })
  }

  /** The old name for `fitView`; the playwright-lab scripts still use it. */
  resetZoom() {
    this.fitView()
  }

  /** One stage pixel per screen pixel, around the viewport's centre. */
  zoomToActualPixels() {
    this.zoomBy(clampZoom(1 / this.fitScale) / this.viewZoom)
  }

  /** The view's zoom as a %: 100 is one stage pixel per screen pixel. */
  zoomPercent() {
    return Math.round(this.viewScale() * 100)
  }

  destroy() {
    // Without this the camera would stay on after the canvas is unmounted.
    cameraPool.stopAll()
    this.stopTimeWatch()
    for (const type of ACTIVITY) window.removeEventListener(type, this.wake, { capture: true })
    clearTimeout(this.timeMapTimer)
    this.app.destroy(true)
  }
}

/**
 * The placeholder that takes the place of a camera that is not there, with the
 * reason.
 *
 * 16:9 like a normal camera, so the layer takes up roughly the same room when it
 * finally connects and does not have to be repositioned.
 */
function cameraPlaceholder(status: CameraStatus): Texture {
  const lienzo = document.createElement('canvas')
  lienzo.width = 1280
  lienzo.height = 720
  const ctx = lienzo.getContext('2d')!
  ctx.fillStyle = '#16161f'
  ctx.fillRect(0, 0, 1280, 720)
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 6
  ctx.setLineDash([24, 18])
  ctx.strokeRect(24, 24, 1232, 672)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.textAlign = 'center'
  ctx.font = '600 64px sans-serif'
  ctx.fillText('Cámara desconectada', 640, 340)
  ctx.font = '40px sans-serif'
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  const motivo: Record<CameraStatus, string> = {
    connecting: 'Conectando…',
    on: '',
    'needs-permission': 'Pulsa «Activar» en el panel de la capa',
    denied: 'El permiso de la cámara está bloqueado',
    missing: 'No encuentro esta cámara: elige otra',
    'in-use': 'La está usando otra aplicación',
    error: 'No se ha podido abrir',
  }
  ctx.fillText(motivo[status], 640, 420)
  return Texture.from(lienzo)
}

/**
 * Scales the supersampled canvas down to its final size.
 *
 * The browser interpolates while drawing, which is exactly the averaging that
 * makes the edges come out smooth instead of jagged.
 */
export function downscale(
  source: HTMLCanvasElement,
  size: { width: number; height: number },
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = size.width
  out.height = size.height
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, size.width, size.height)
  return out
}

/** The same difference, but measured by the loop's short way round. */
function wrapDiff(diff: number, size: number): number {
  const d = positiveMod(diff, size)
  return d > size / 2 ? d - size : d
}

/**
 * Prepares a layer's video element.
 *
 * It is ALWAYS muted: the piece's sound is the transport bar's MP3, and the
 * video's audio would only get in the way (and would also keep it from playing
 * without the user interacting).
 */
function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.src = url
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'
    video.onloadeddata = () => resolve(video)
    video.onerror = () => reject(new Error('No se pudo cargar el vídeo'))
  })
}

/** The video's live texture. `updateFPS: 0` refreshes it on every render. */
function videoTexture(video: HTMLVideoElement): Texture {
  return new Texture({
    source: new VideoSource({
      resource: video,
      autoPlay: false,
      loop: true,
      muted: true,
      updateFPS: 0,
    }),
  })
}

/** Loads a local image as a PixiJS Texture through the browser's decoder. */
function loadTextureFromUrl(url: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(Texture.from(img))
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'))
    img.src = url
  })
}
