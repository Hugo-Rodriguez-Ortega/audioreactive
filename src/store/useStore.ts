import { create } from 'zustand'
import { EFFECT_MAP } from '../effects/meta'
import { randomChain, type EffectSpec } from '../effects/random'
import {
  allNodes,
  extractNode,
  findNode as findNodeIn,
  insertNode,
  isDescendant,
  isGroup,
  mapNode,
  replaceNode,
  type BlendMode,
  type DropPosition,
  type Group,
  type Layer,
  type LayerNode,
  type MaskMode,
} from './tree'

/** Rango de frecuencias (Hz) que se usa como fuente de modulación. */
export interface Band {
  low: number
  high: number
}

/**
 * Cómo responde el efecto a la señal cruda de su banda.
 *
 * La energía del analizador es un valor nervioso y sin forma: seguirla tal cual
 * hace que todo tiemble igual y que nada "golpee". Esto la moldea antes de
 * aplicarla al parámetro.
 */
export type ShapeMode = 'follow' | 'trigger'

export interface Shape {
  /**
   * 'follow' sigue la amplitud (ondula); 'trigger' dispara en los golpes y
   * cae. Es la diferencia entre que algo respire y que algo pegue.
   */
  mode: ShapeMode
  gain: number // multiplica la energía cruda antes de nada (satura en 1)
  attack: number // ms en subir hacia un valor mayor (bajo = golpe seco)
  release: number // ms en caer (alto = estela)
  curve: number // exponente: >1 apaga lo flojo y deja pegar a los picos
  threshold: number // 0..1; por debajo, señal = 0 (y se reescala el resto)
}

export const DEFAULT_SHAPE: Shape = {
  mode: 'follow',
  gain: 1,
  attack: 20,
  release: 180,
  curve: 1.6,
  threshold: 0,
}

/** Un efecto de la cadena (datos; el filtro de PixiJS vive en el motor). */
export interface EffectInstance {
  id: string
  type: string
  enabled: boolean
  base: number // valor estático del parámetro
  amount: number // sensibilidad al audio en % del recorrido (0 = estático)
  band: Band // rango del ecualizador propio de este efecto
  shape: Shape // moldeado de la señal antes de aplicarla
}

export type { Layer, Group, LayerNode, BlendMode, DropPosition, MaskMode } from './tree'
export { BLEND_MODES, MASK_MODES, isGroup, findNode, flatten, allLayers } from './tree'

let effectUid = 0
const nextEffectId = () => `fx${++effectUid}`
let layerUid = 0
const nextLayerId = () => `ly${++layerUid}`

/**
 * Al restaurar una sesión hay que adelantar los contadores por encima de los
 * ids ya usados; si no, el siguiente elemento nacería con un id repetido y
 * React mezclaría dos tarjetas distintas.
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
 * Completa lo que falte en una sesión guardada con una versión anterior: el
 * `shape` del moldeador (sin él el motor calcularía NaN) y el `kind`, que no
 * existía cuando todo eran capas sueltas sin grupos.
 */
const normalizeNodes = (nodes: LayerNode[]): LayerNode[] =>
  nodes.map((node): LayerNode => {
    const effects = node.effects.map((e) => ({
      ...e,
      shape: { ...DEFAULT_SHAPE, ...e.shape },
    }))
    const maskMode = node.maskMode ?? null
    const maskInvert = node.maskInvert ?? false
    if (node.kind === 'group') {
      return { ...node, effects, maskMode, maskInvert, children: normalizeNodes(node.children) }
    }
    return {
      ...node,
      kind: 'layer',
      effects,
      maskMode,
      maskInvert,
      // Las sesiones anteriores al vídeo no traen `mediaType`.
      mediaType: node.mediaType ?? 'image',
    }
  })

/**
 * Formatos de mesa de trabajo.
 * La resolución es la del render/export; en pantalla se escala para caber.
 */
export interface Format {
  id: string
  label: string
  width: number
  height: number
}

/**
 * Límites del tamaño de mesa.
 *
 * El máximo real lo pone la GPU (`MAX_TEXTURE_SIZE`, típicamente 4096–16384) y
 * lo consulta el motor; esto es solo el tope duro por si no se puede preguntar.
 * Y ancho y alto van SIEMPRE a par: H.264 no admite dimensiones impares y el
 * export de vídeo fallaría al configurar el codificador.
 */
export const MIN_CANVAS = 64
export const MAX_CANVAS = 8192

export const FORMATS: Format[] = [
  { id: '16:9', label: '16:9 · Horizontal', width: 1920, height: 1080 },
  { id: '9:16', label: '9:16 · Reel / Story', width: 1080, height: 1920 },
  { id: '1:1', label: '1:1 · Cuadrado', width: 1080, height: 1080 },
  { id: '4:5', label: '4:5 · Post vertical', width: 1080, height: 1350 },
]

/**
 * "Documento": la parte del estado que forma parte del historial de
 * deshacer/rehacer. El audio (reproducción) queda fuera a propósito.
 */
interface Doc {
  format: Format
  canvasColor: string
  layers: LayerNode[]
  selectedLayerId: string | null
}

interface AppState extends Doc {
  // --- Historial ---
  past: Doc[]
  future: Doc[]

  // --- Estado de audio (no forma parte del historial) ---
  audioName: string | null
  isPlaying: boolean

  // Región de bucle en la línea de tiempo. `loopEnd: null` = hasta el final
  // (la duración no se conoce hasta que el navegador lee los metadatos).
  loopEnabled: boolean
  loopStart: number
  loopEnd: number | null

  // Duración del audio (la publica la barra de transporte al leer los metadatos).
  duration: number

  // --- Export de vídeo (no forma parte del historial) ---
  isExporting: boolean
  exportProgress: number

  // Último efecto añadido (para abrirlo en el acordeón; fuera del historial).
  lastAddedId: string | null

  // Portapapeles de cadenas de efectos. No es parte del documento ni se guarda:
  // vive solo mientras dure la sesión.
  clipboardEffects: EffectInstance[] | null
  clipboardSourceId: string | null

  // --- Acciones sobre el documento (se registran en el historial) ---
  setFormat: (format: Format) => void
  /** Tamaño de mesa a mano (se redondea a par y se acota). */
  setFormatSize: (width: number, height: number) => void
  setCanvasColor: (color: string, coalesce?: boolean) => void

  // --- Capas y grupos ---
  addLayer: (imageUrl: string, imageName: string, mediaType?: 'image' | 'video') => string
  addGroup: () => string
  groupSelected: () => void
  removeNode: (id: string) => void
  selectLayer: (id: string) => void
  toggleLayerVisible: (id: string) => void
  toggleGroupCollapsed: (id: string) => void
  setLayerOpacity: (id: string, opacity: number, coalesce?: boolean) => void
  setLayerBlend: (id: string, blend: BlendMode) => void
  renameLayer: (id: string, name: string) => void
  /** Convierte el nodo en máscara del de abajo, o lo devuelve a capa normal. */
  setNodeMask: (id: string, mode: MaskMode | null) => void
  toggleMaskInvert: (id: string) => void
  moveNode: (dragId: string, targetId: string, position: DropPosition) => void

  // --- Cadena de efectos (siempre la de la capa seleccionada) ---
  addEffect: (type: string) => void
  removeEffect: (id: string) => void
  toggleEffect: (id: string) => void
  setEffectBase: (id: string, value: number) => void
  setEffectAmount: (id: string, value: number) => void
  setEffectBand: (id: string, band: Band, coalesce?: boolean) => void
  setEffectShape: (id: string, patch: Partial<Shape>, coalesce?: boolean) => void
  reorderEffect: (from: number, to: number) => void

  /** SUSTITUYE la cadena del nodo seleccionado (preset o dado). */
  applyChain: (specs: EffectSpec[]) => void
  /** Cadena al azar sobre el nodo seleccionado. */
  rollChain: () => void

  /** Copia la cadena de un nodo al portapapeles. */
  copyEffects: (id: string) => void
  /** Pega la cadena copiada ENCIMA de la del nodo seleccionado. */
  pasteEffects: () => void

  // --- Acciones de audio ---
  setAudioName: (name: string) => void
  setPlaying: (playing: boolean) => void
  setLoopEnabled: (enabled: boolean) => void
  setLoopRange: (start: number, end: number | null) => void
  setDuration: (duration: number) => void

  // --- Export ---
  setExporting: (exporting: boolean) => void
  setExportProgress: (progress: number) => void

  // --- Deshacer / rehacer ---
  undo: () => void
  redo: () => void

  /** Restaura una sesión guardada. No entra en el historial (arranca limpio). */
  hydrate: (doc: Partial<Doc>) => void
}

/** Campos que se pueden parchear de un nodo, sea capa o grupo. */
type NodePatch = Partial<Omit<Layer, 'kind'> & Omit<Group, 'kind'>>

/** El nodo seleccionado (capa o grupo), o `null` si no hay ninguno. */
export const selectedLayer = (s: AppState): LayerNode | null =>
  s.selectedLayerId ? findNodeIn(s.layers, s.selectedLayerId) : null

export const useStore = create<AppState>((set, get) => {
  const snapshot = (): Doc => {
    const { format, canvasColor, layers, selectedLayerId } = get()
    return { format, canvasColor, layers, selectedLayerId }
  }

  // Aplica un cambio al documento registrando el estado anterior en el historial.
  // `coalesceKey` agrupa cambios seguidos del mismo tipo (p. ej. arrastrar el
  // deslizador) en una sola entrada de historial.
  let lastCoalesce: string | null = null
  const commit = (partial: Partial<Doc>, coalesceKey: string | null = null) => {
    if (coalesceKey && coalesceKey === lastCoalesce) {
      set(partial)
      return
    }
    lastCoalesce = coalesceKey
    set({ past: [...get().past, snapshot()], future: [], ...partial })
  }

  // Actualiza un nodo por id en cualquier nivel del árbol, sin mutar nada.
  // El parche excluye `kind`: es el discriminante de la unión (su intersección
  // sería `never`) y además un nodo nunca cambia de naturaleza.
  const patchNode = (id: string, patch: NodePatch): LayerNode[] =>
    mapNode(get().layers, id, (node) => ({ ...node, ...patch }) as LayerNode)

  /**
   * Cambia la cadena de efectos del NODO seleccionado, sea capa o grupo. Todas
   * las acciones de efectos pasan por aquí: el panel derecho muestra ese nodo.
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

  return {
    format: FORMATS[0],
    canvasColor: '#111118',
    layers: [],
    selectedLayerId: null,

    past: [],
    future: [],

    audioName: null,
    isPlaying: false,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: null,
    duration: 0,
    isExporting: false,
    exportProgress: 0,
    lastAddedId: null,
    clipboardEffects: null,
    clipboardSourceId: null,

    setFormat: (format) => commit({ format }),
    setFormatSize: (width, height) => {
      const ajusta = (v: number) => {
        const n = Math.round(Number.isFinite(v) ? v : MIN_CANVAS)
        return Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, n - (n % 2)))
      }
      const w = ajusta(width)
      const h = ajusta(height)
      // Si coincide con un formato de la lista, se queda con su nombre.
      const conocido = FORMATS.find((f) => f.width === w && f.height === h)
      commit(
        { format: conocido ?? { id: 'custom', label: 'Personalizado', width: w, height: h } },
        'formatSize',
      )
    },
    setCanvasColor: (canvasColor, coalesce = false) =>
      commit({ canvasColor }, coalesce ? 'canvasColor' : null),

    // --- Capas y grupos ---
    addLayer: (imageUrl, imageName, mediaType = 'image') => {
      const layer: Layer = {
        kind: 'layer',
        mediaType,
        id: nextLayerId(),
        name: imageName.replace(/\.[^.]+$/, ''),
        imageUrl,
        imageName,
        visible: true,
        opacity: 1,
        blend: 'normal',
        effects: [],
        maskMode: null,
        maskInvert: false,
      }
      // Las capas nuevas entran ARRIBA de la pila y quedan seleccionadas.
      commit({ layers: [layer, ...get().layers], selectedLayerId: layer.id })
      return layer.id
    },
    addGroup: () => {
      const group: Group = {
        kind: 'group',
        id: nextLayerId(),
        name: 'Grupo',
        visible: true,
        opacity: 1,
        blend: 'normal',
        effects: [],
        maskMode: null,
        maskInvert: false,
        children: [],
        collapsed: false,
      }
      commit({ layers: [group, ...get().layers], selectedLayerId: group.id })
      return group.id
    },
    // Envuelve el nodo seleccionado en un grupo nuevo, en su mismo sitio.
    groupSelected: () => {
      const id = get().selectedLayerId
      if (!id) return
      const node = findNodeIn(get().layers, id)
      if (!node) return
      const group: Group = {
        kind: 'group',
        id: nextLayerId(),
        name: `Grupo de ${node.name}`,
        visible: true,
        opacity: 1,
        blend: 'normal',
        effects: [],
        maskMode: null,
        maskInvert: false,
        children: [node],
        collapsed: false,
      }
      // Sustitución en el sitio: el nodo pasa a ser hijo del grupo sin moverse
      // de posición en la pila.
      commit({ layers: replaceNode(get().layers, id, group), selectedLayerId: group.id })
    },
    removeNode: (id) => {
      const { nodes } = extractNode(get().layers, id)
      const selectedLayerId =
        get().selectedLayerId === id || findNodeIn(nodes, get().selectedLayerId ?? '') === null
          ? (nodes[0]?.id ?? null)
          : get().selectedLayerId
      commit({ layers: nodes, selectedLayerId })
    },
    selectLayer: (selectedLayerId) => commit({ selectedLayerId }),
    toggleLayerVisible: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      commit({ layers: patchNode(id, { visible: !node.visible }) })
    },
    toggleGroupCollapsed: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node || !isGroup(node)) return
      // Plegar es cosa de la vista: no ensucia el historial.
      set({ layers: patchNode(id, { collapsed: !node.collapsed }) })
    },
    setLayerOpacity: (id, opacity, coalesce = false) =>
      commit({ layers: patchNode(id, { opacity }) }, coalesce ? `ly:${id}:opacity` : null),
    setLayerBlend: (id, blend) => commit({ layers: patchNode(id, { blend }) }),
    renameLayer: (id, name) => commit({ layers: patchNode(id, { name }) }, `ly:${id}:name`),
    setNodeMask: (id, maskMode) => commit({ layers: patchNode(id, { maskMode }) }),
    toggleMaskInvert: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      commit({ layers: patchNode(id, { maskInvert: !node.maskInvert }) })
    },
    moveNode: (dragId, targetId, position) => {
      if (dragId === targetId) return
      // Meter un grupo dentro de sí mismo desgajaría esa rama del árbol.
      if (isDescendant(get().layers, dragId, targetId)) return
      const { nodes, removed } = extractNode(get().layers, dragId)
      if (!removed) return
      commit({ layers: insertNode(nodes, removed, targetId, position) })
    },

    // --- Efectos del nodo seleccionado (capa o grupo) ---
    addEffect: (type) => {
      const meta = EFFECT_MAP[type]
      if (!meta) return
      const fx: EffectInstance = {
        id: nextEffectId(),
        type,
        enabled: true,
        base: meta.base,
        amount: meta.amount,
        band: { low: 20, high: 20000 },
        shape: { ...DEFAULT_SHAPE },
      }
      // Los efectos nuevos aparecen ARRIBA (primeros en la lista y en la cadena).
      set({ lastAddedId: fx.id })
      patchSelectedEffects((effects) => [fx, ...effects])
    },
    removeEffect: (id) => patchSelectedEffects((fx) => fx.filter((e) => e.id !== id)),
    toggleEffect: (id) =>
      patchSelectedEffects((fx) =>
        fx.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e)),
      ),
    setEffectBase: (id, base) =>
      patchSelectedEffects(
        (fx) => fx.map((e) => (e.id === id ? { ...e, base } : e)),
        `fx:${id}:base`,
      ),
    setEffectAmount: (id, amount) =>
      patchSelectedEffects(
        (fx) => fx.map((e) => (e.id === id ? { ...e, amount } : e)),
        `fx:${id}:amount`,
      ),
    setEffectBand: (id, band, coalesce = false) =>
      patchSelectedEffects(
        (fx) => fx.map((e) => (e.id === id ? { ...e, band } : e)),
        coalesce ? `fx:${id}:band` : null,
      ),
    setEffectShape: (id, patch, coalesce = false) =>
      patchSelectedEffects(
        (fx) => fx.map((e) => (e.id === id ? { ...e, shape: { ...e.shape, ...patch } } : e)),
        coalesce ? `fx:${id}:shape` : null,
      ),
    reorderEffect: (from, to) =>
      patchSelectedEffects((effects) => {
        const next = [...effects]
        if (from === to || from < 0 || from >= next.length) return effects
        const [moved] = next.splice(from, 1)
        next.splice(Math.max(0, Math.min(to, next.length)), 0, moved)
        return next
      }),

    applyChain: (specs) => {
      // Ids nuevos siempre: el motor indexa envolventes y filtros por id, así
      // que dos capas no pueden compartir los del mismo preset.
      const effects: EffectInstance[] = specs
        .filter((spec) => EFFECT_MAP[spec.type])
        .map((spec) => ({
          id: nextEffectId(),
          type: spec.type,
          enabled: true,
          base: spec.base,
          amount: spec.amount,
          band: { ...spec.band },
          shape: { ...DEFAULT_SHAPE, ...spec.shape },
        }))
      patchSelectedEffects(() => effects)
    },
    rollChain: () => get().applyChain(randomChain()),

    copyEffects: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      set({ clipboardEffects: node.effects, clipboardSourceId: id })
    },
    pasteEffects: () => {
      const copied = get().clipboardEffects
      if (!copied?.length) return
      // Ids NUEVOS y copia profunda de banda y moldeado: el motor indexa las
      // envolventes por id de efecto, así que dos capas no pueden compartirlos
      // (y si compartieran el objeto `shape`, tocar uno movería el otro).
      const clones = copied.map((e) => ({
        ...e,
        id: nextEffectId(),
        band: { ...e.band },
        shape: { ...e.shape },
      }))
      patchSelectedEffects((effects) => [...clones, ...effects])
    },

    // Un audio nuevo invalida la región de bucle del anterior.
    setAudioName: (audioName) =>
      set({ audioName, loopEnabled: false, loopStart: 0, loopEnd: null, duration: 0 }),
    setPlaying: (isPlaying) => set({ isPlaying }),
    setLoopEnabled: (loopEnabled) => set({ loopEnabled }),
    setLoopRange: (loopStart, loopEnd) => set({ loopStart, loopEnd }),
    setDuration: (duration) => set({ duration }),

    setExporting: (isExporting) => set({ isExporting }),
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
      const layers = doc.layers ? normalizeNodes(doc.layers) : undefined
      if (layers) bumpUids(layers)
      lastCoalesce = null
      set({ ...doc, ...(layers ? { layers } : {}), past: [], future: [] })
    },

    redo: () => {
      const { future } = get()
      if (future.length === 0) return
      lastCoalesce = null
      const next = future[0]
      set({
        past: [...get().past, snapshot()],
        future: future.slice(1),
        ...next,
      })
    },
  }
})
