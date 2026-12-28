import { t } from '../i18n'
import { EFFECT_MAP } from '../effects/registry'
import { defaultParamState } from '../effects/types'
import { DEFAULT_TRANSFORM, isNumberParam, normalizeStops, findNode as findNodeIn, isGroup, mapNode, type EffectInstance, type Layer, type LayerNode, type LayerTransform, type NumberParam, type ParamState } from './tree'
import { siguienteNombre } from './tree'
import {
  copyKeyTime,
  keyIndexAt,
  moveKeyTime,
  normalizeKeys,
  playhead,
  toggleKey,
  writeValue,
} from './keyframes'
import { GRADIENT_PARAMS, GRADIENT_PRESETS } from '../gradient'
import { DEFAULT_DEPTH_ADJUST, normalizeDepthAdjust } from './depthAdjust'
import type { ParamTarget } from './modSource'
import type { AppState, NodePatch } from './appState'
import { nextEffectId, nextLayerId, defaultParams } from './nodeFactory'
import { soloNumero, withSource, withSourceNum } from './modSource'

let pegadas = 0

type Set = (partial: Partial<AppState>) => void
type Get = () => AppState

/** The pieces of the store these actions write through. */
export interface StoreHelpers {
  commit: (partial: Partial<AppState>, coalesceKey?: string | null) => void
  patchNode: (id: string, patch: NodePatch) => LayerNode[]
  patchSelectedEffects: (
    fn: (effects: EffectInstance[]) => EffectInstance[],
    coalesceKey?: string | null,
  ) => void
}

/** Every control of the selected node: effects, shape, text, gradient, camera and placement. */
export function controlActions(set: Set, get: Get, helpers: StoreHelpers) {
  const { commit, patchNode, patchSelectedEffects } = helpers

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
    setShapeText: (key, value) => {
      const id = get().selectedLayerId
      const node = id ? findNodeIn(get().layers, id) : null
      if (!id || !node || isGroup(node) || !node.shape) return
      const params = { ...node.shape.params, [key]: { kind: 'text' as const, value } }
      commit({ layers: patchNode(id, { shape: { ...node.shape, params } }) })
    },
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
        name: siguienteNombre(get().layers, t('Degradado')),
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
        name: siguienteNombre(get().layers, t('Cámara')),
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
  } satisfies Partial<AppState>
}
