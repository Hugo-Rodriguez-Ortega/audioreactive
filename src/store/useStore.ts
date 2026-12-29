import { t } from '../i18n'
import { create } from 'zustand'
import { EFFECT_MAP, isGroupEffect } from '../effects/registry'
import { fitGroupEffects, isIdsControl } from '../effects/types'
import { defaultParamState } from '../effects/types'
import { SHAPE_MAP } from '../shapes'
import { randomChain, } from '../effects/random'
import { DEFAULT_LFO, DEFAULT_TEMPO, DEFAULT_TRANSFORM, cloneParams, allNodes, extractNode, extractNodes, findNode as findNodeIn, groupNodes, insertNodes, isDescendant, isGroup, mapNode, topLevelIds, type EffectInstance, type Group, type Layer, type LayerNode, type LayerTransform, type NumberParam, } from './tree'
import { siguienteNombre } from './tree'
import { TRANSFORM_PARAM_MAP } from './transform'
import {
  baseAt,
  playhead,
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
import { bundledProjectFont, DEFAULT_BUNDLED_ID } from '../fonts'
import { INITIAL_LIVE, liveReducer, } from '../ui/liveAudioState'

import { DEFAULT_GUIDES, normalizeGuides } from './guides'
import type { AppState, Doc } from './appState'
import { controlActions } from './controlActions'
import type { NodePatch } from './appState'
export type { Clipboard } from './appState'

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
import { nextEffectId, nextLayerId, cloneNodes, bumpUids, defaultParams, withEffectFonts, withRegistryDefaults } from './nodeFactory'
import { MIN_CANVAS, MAX_CANVAS, MAX_HISTORY, QUALITY_KEY, DEVICE_LATENCY_KEY, loadDeviceLatency, saveAudioInputPrefs, audioInputPrefs, loadPreviewQuality, FORMATS } from './preferences'
export { MIN_CANVAS, MAX_CANVAS, MAX_HISTORY, PREVIEW_QUALITIES, FORMATS } from './preferences'
export type { Format } from './preferences'
import { withSourceNum, withSource } from './modSource'
export type { ModSource, ParamTarget } from './modSource'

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
    const { format, canvasColor, autoGain, layers, selectedLayerId, selectedLayerIds, tempo, lfos, fonts, guides } =
      get()
    // The beat and the LFOs enter the history like everything else: changing an
    // LFO's division moves the whole piece, and not being able to undo it would
    // make it the only edit to the document with no way back.
    return { format, canvasColor, autoGain, layers, selectedLayerId, selectedLayerIds, tempo, lfos, fonts, guides }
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
    const effects = fitGroupEffects(fn(node.effects), isGroup(node), isGroupEffect)
    commit({ layers: patchNode(id, { effects }) }, coalesceKey)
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
    guides: DEFAULT_GUIDES(),
    soloId: null,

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
        { format: conocido ?? { id: 'custom', label: t('Personalizado'), width: w, height: h } },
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
        name: siguienteNombre(get().layers, kind === 'path' ? t('Trazado') : t('Forma')),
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
        name: siguienteNombre(get().layers, t('Texto')),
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
        name: siguienteNombre(get().layers, t('Capa')),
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
        name: siguienteNombre(get().layers, t('Grupo')),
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
        name: children.length === 1 ? t('Grupo de {0}', children[0].name) : t('Grupo'),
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
      const clones = cloneNodes(picked.map((id) => findNodeIn(get().layers, id)!), pairs)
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
    toggleLayerLocked: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      const locked = !node.locked
      // Like the eye: on a multiple selection it acts on all of it.
      const ids = get().selectedLayerIds
      let layers = get().layers
      for (const target of ids.includes(id) && ids.length > 1 ? ids : [id]) {
        layers = mapNode(layers, target, (n) => ({ ...n, locked }) as LayerNode)
      }
      commit({ layers })
    },
    toggleSolo: (id) => set({ soloId: get().soloId === id ? null : id }),
    // A number field typed in a row is one history entry.
    setGuides: (patch) => {
      const [key, value] = Object.entries(patch)[0] ?? []
      commit(
        { guides: normalizeGuides({ ...get().guides, ...patch }) },
        typeof value === 'number' ? `guides:${key}` : null,
      )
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

    ...controlActions(set, get, { commit, patchNode, patchSelectedEffects }),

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
          params: {
            ...defaultParams(spec.type, true),
            ...cloneParams(spec.params ?? {}),
            // These name layers of the project the preset was saved from.
            ...Object.fromEntries(
              EFFECT_MAP[spec.type]!.params
                .filter(isIdsControl)
                .map((p) => [p.key, defaultParamState(p)]),
            ),
          },
          // The randomizer travels with the preset, put through the same sieve
          // as when opening a project: an old or foreign preset cannot slip
          // rubbish in.
          random: normalizeEffectRandom(spec.random),
        }))
      // The group's effect is not part of the chain being replaced, unless the
      // preset brings its own.
      patchSelectedEffects((current) => [
        ...effects,
        ...current.filter((e) => isGroupEffect(e.type)),
      ])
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
            const effects = [...clones, ...walked.effects]
            return { ...walked, effects: fitGroupEffects(effects, isGroup(node), isGroupEffect) }
          })
        commit({ layers: pasteInto(get().layers) })
        return []
      }

      // Layers/groups: the clones enter at the TOP of the stack and end up
      // selected (ready to be dragged into place).
      const pairs: [string, string][] = []
      const clones = cloneNodes(clip.nodes, pairs)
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
        guides: normalizeGuides(doc.guides),
        soloId: null,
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
