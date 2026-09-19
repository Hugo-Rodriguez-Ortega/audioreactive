import { create } from 'zustand'
import { EFFECT_MAP } from '../effects/registry'
import { defaultParamState } from '../effects/types'
import { SHAPE_MAP } from '../shapes'
import { randomChain, type EffectSpec } from '../effects/random'
import {
  DEFAULT_LFO,
  DEFAULT_MODULATION,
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
import { BUNDLED_MAP, bundledProjectFont, DEFAULT_BUNDLED_ID } from '../fonts'
import { DEFAULT_DEPTH_ADJUST, normalizeDepthAdjust, type DepthAdjust } from './depthAdjust'
import {
  INITIAL_LIVE,
  liveReducer,
  type LiveEvent,
  type LiveKind,
  type LiveState,
} from '../ui/liveAudioState'

// El modelo de datos del documento (nodos y efectos) vive entero en `tree.ts`,
// que no depende de nadie: así el módulo de migraciones puede leerlo sin
// arrastrar el store. Aquí solo se reexporta para no tocar los imports de la UI.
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
 * Copia profunda de un nodo con ids NUEVOS para él y sus efectos (el motor
 * indexa filtros y envolventes por id: dos nodos no pueden compartirlos).
 *
 * Apunta en `pairs` cada CAPA copiada como [idViejo, idNuevo]: la imagen vive
 * en IndexedDB con la clave de su capa, y quien pega/duplica tiene que
 * duplicar también el fichero o la copia perdería su imagen al recargar.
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
 * Estado inicial de todos los mandos de un efecto, según el registro.
 *
 * Un efecto recién añadido arranca con el valor neutro de cada parámetro y su
 * sensibilidad recomendada.
 */
const defaultParams = (
  type: string,
  /**
   * `true` deja los mandos ESTÁTICOS (sensibilidad 0) en vez de con la reacción
   * recomendada. Es lo que hay que usar al completar un efecto que ya existía
   * en un proyecto guardado: si un mando nuevo naciera reaccionando al audio,
   * abrir un proyecto viejo lo cambiaría solo, sin que nadie lo haya tocado.
   */
  inert = false,
): Record<string, ParamState> => {
  const def = EFFECT_MAP[type]
  if (!def) return {}
  return Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, inert)]))
}

/**
 * Da de alta las fuentes DE FÁBRICA a las que apunta el mando de fuente de algún
 * efecto y que el documento todavía no tiene.
 *
 * Una capa de texto da de alta su fuente al crearse (`addText`); un efecto no
 * tiene ese momento propio, y le llegan mandos de fuente por muchos caminos:
 * añadirlo, aplicar un preset, pegar una cadena, duplicar una capa o completar
 * un proyecto guardado antes de que el mando existiera. Sin esto, las Bolas
 * nacerían apuntando a Inter sin que Inter se cargara nunca, y las letras
 * saldrían con la de repuesto — que cambia de un ordenador a otro.
 *
 * Solo las de fábrica: una fuente embebida necesita sus bytes, y esos entran al
 * elegirla en el selector, que ya la da de alta. Devuelve la MISMA lista si no
 * falta ninguna, para no despertar a quien vigila `fonts` por identidad.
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
 * Completa los mandos que un efecto guardado todavía no tenía.
 *
 * Cuando una versión nueva añade un parámetro a un efecto que ya existía (los
 * cortes del glitch, la dirección del RGB…), los proyectos guardados no lo
 * traen. Esto NO es una migración — es el código de hoy completando el esquema
 * de hoy — y por eso vive aquí y no en `migrations.ts`, que no puede mirar el
 * registro. El valor por defecto de cada parámetro nuevo se eligió para que sea
 * exactamente lo que hacía la versión anterior, así que el proyecto se ve igual.
 */
const withRegistryDefaults = (nodes: LayerNode[]): LayerNode[] =>
  nodes.map((node) => {
    const effects = node.effects.map((e) => {
      const def = EFFECT_MAP[e.type]
      // Tipo desconocido: se deja intacto, con lo que trajera. Ni se completa
      // ni se borra.
      if (!def) return e
      // Los mandos que faltan entran ESTÁTICOS, en su valor neutro: abrir un
      // proyecto guardado no puede cambiar cómo se ve.
      return { ...e, params: { ...defaultParams(e.type, true), ...e.params } }
    })
    if (isGroup(node)) {
      return { ...node, effects, children: withRegistryDefaults(node.children) }
    }
    // Lo mismo con el texto: los mandos que una versión nueva añada entran
    // ESTÁTICOS y en su valor neutro, para que el proyecto se vea igual.
    if (node.text) {
      const base = Object.fromEntries(
        TEXT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      return { ...node, effects, text: { ...node.text, params: { ...base, ...node.text.params } } }
    }
    // Lo mismo con la forma: si una versión nueva le añade un mando, el
    // proyecto guardado no lo trae y entra ESTÁTICO en su valor neutro.
    const shape = node.shape
    if (!shape) return { ...node, effects }
    const def = SHAPE_MAP[shape.kind]
    if (!def) return { ...node, effects }
    const base = Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, true)]))
    return { ...node, effects, shape: { ...shape, params: { ...base, ...shape.params } } }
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

/**
 * Cuántos pasos atrás guarda el historial.
 *
 * Cada entrada es una instantánea COMPLETA del documento (el árbol de capas con
 * sus efectos), así que el coste crece con el tamaño del montaje: sin tope, una
 * tarde de trabajo deja cientos de copias del árbol vivas en memoria.
 */
export const MAX_HISTORY = 80

/**
 * Calidad de la previsualización. NO forma parte del proyecto: es una
 * preferencia de esta máquina y esta pantalla, como el zoom.
 */
export const PREVIEW_QUALITIES = [
  { value: 1, label: 'Nativa' },
  { value: 0.5, label: 'Media (rápida)' },
  { value: 0.25, label: 'Baja (muy rápida)' },
]
const QUALITY_KEY = 'audioreactive:previewQuality:v1'
/** La latencia del equipo de salida: de la máquina, no del proyecto. */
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
 * Qué entrada en directo se usó por última vez EN ESTA MÁQUINA.
 *
 * En `localStorage` y no en el proyecto, por tres motivos: el `deviceId` es
 * propio de cada navegador y cambia al borrar los datos del sitio; el mismo
 * proyecto se abre en dos ordenadores con interfaces distintas; y la pestaña
 * compartida no se puede recordar de ninguna manera. El proyecto describe la
 * pieza; esto describe el estudio.
 *
 * Al recargar NO se reabre sola: queda preseleccionada y hace falta pulsar
 * Activar (decisión de Hugo, 2026-09-12). Encender un micrófono sin avisar
 * sorprende, y la pestaña exige un clic de todas formas.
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
    // Sin localStorage se pierde la preferencia, no la sesión.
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
  // 4K (2026-09-19, punto 13 del plan). A mano ya se podía escribir cualquier
  // tamaño; faltaba ofrecerlo. H.264, VP9 y AV1 lo codifican (mediabunny elige
  // el nivel de H.264 según el tamaño), y el export escribe a disco según sale.
  { id: '16:9-4k', label: '16:9 · 4K', width: 3840, height: 2160 },
  { id: '9:16-4k', label: '9:16 · 4K', width: 2160, height: 3840 },
]

/**
 * "Documento": la parte del estado que forma parte del historial de
 * deshacer/rehacer. El audio (reproducción) queda fuera a propósito.
 */
interface Doc {
  format: Format
  canvasColor: string
  /**
   * Igualar cuánto reaccionan los efectos entre temas de volumen distinto.
   *
   * Va en el DOCUMENTO y no en las preferencias de la aplicación a propósito:
   * cambia el resultado del render, así que si dependiera de la máquina el mismo
   * `.arproj` exportaría vídeos distintos en dos ordenadores.
   */
  autoGain: boolean
  layers: LayerNode[]
  /** Nodo ACTIVO: el que edita el panel derecho. Siempre está en la selección. */
  selectedLayerId: string | null
  /** Selección múltiple (⇧ rango, ⌘ suelto): mover/copiar/borrar en bloque. */
  selectedLayerIds: string[]
  /**
   * Pulso de la canción: lo propone el detector y se puede escribir a mano.
   *
   * Va en el DOCUMENTO y no en el estado de audio a propósito, aunque hable de
   * la canción: es lo que hace que el montaje se vea igual al reabrirlo y que
   * el vídeo exportado coincida con la vista previa. Si se recalculara al
   * cargar, un detector distinto mañana movería los LFOs de un proyecto viejo.
   */
  tempo: Tempo
  /**
   * Osciladores del proyecto. Los mandos se ENGANCHAN a ellos por id, así que
   * dos capas apuntando al mismo LFO respiran en fase y cambiar su división las
   * mueve a las dos.
   */
  lfos: Lfo[]
  /**
   * Las fuentes que usa el proyecto.
   *
   * Van en el documento, con el montaje, y no en una lista global de la
   * aplicación: es lo que hace que mandar el proyecto a otro sitio se vea igual.
   * Los BYTES de las embebidas no están aquí sino en el almacén de ficheros
   * (`fontKey`), igual que la imagen de una capa.
   */
  fonts: ProjectFont[]
}

/**
 * Portapapeles único de la sesión (no se guarda). ⌘C copia lo del panel donde
 * estés trabajando: efectos si hay efectos seleccionados, capas si no.
 */
export type Clipboard =
  | { kind: 'effects'; effects: EffectInstance[]; sourceId: string | null }
  | { kind: 'nodes'; nodes: LayerNode[] }

interface AppState extends Doc {
  // --- Historial ---
  past: Doc[]
  future: Doc[]

  // --- Estado de audio (no forma parte del historial) ---
  audioName: string | null
  isPlaying: boolean
  /**
   * Qué ha ido mal con el sonido, ya redactado para leerlo en pantalla.
   *
   * Sin esto, todo fallo de audio —un formato que el navegador no decodifica,
   * un `play()` bloqueado— se manifestaba como que no pasaba nada al pulsar el
   * botón. La primera persona ajena que usó la aplicación se quedó ahí.
   */
  audioError: string | null

  // Región de bucle en la línea de tiempo. `loopEnd: null` = hasta el final
  // (la duración no se conoce hasta que el navegador lee los metadatos).
  loopEnabled: boolean
  loopStart: number
  loopEnd: number | null

  // Duración del audio (la publica la barra de transporte al leer los metadatos).
  duration: number

  // --- Entrada en directo (ni documento ni historial: es del estudio, no de la pieza) ---
  /** De dónde sale lo que mueve la escena: el fichero cargado o una entrada en directo. */
  audioSource: 'file' | 'live'
  live: LiveState
  /** «Sensibilidad» del directo en dB (ver `audio.setLiveTrimDb`). */
  liveTrimDb: number
  /** Nombre del último dispositivo usado, para reencontrarlo si cambia su id. */
  liveDeviceLabel: string | null
  /** Grabación en tiempo real en curso (botón ⏺ Grabar). */
  recording: { startedAt: number; fileName: string } | null

  // --- Export de vídeo (no forma parte del historial) ---
  isExporting: boolean
  exportProgress: number
  /**
   * La tarjeta gráfica ha perdido el contexto de WebGL.
   *
   * No se persiste: describe el estado de ESTA pestaña, no el proyecto. Recargar
   * es justamente lo que lo arregla.
   */
  glLost: boolean
  trackLufs: number | null

  // Último efecto añadido (para abrirlo en el acordeón; fuera del historial).
  lastAddedId: string | null

  /** Resolución a la que se dibuja la previsualización (no va en el proyecto). */
  previewQuality: number
  setPreviewQuality: (quality: number) => void
  /** Latencia del equipo de salida (auriculares Bluetooth…), en ms. Preferencia de la máquina. */
  deviceLatencyMs: number
  setDeviceLatencyMs: (ms: number) => void

  // Portapapeles único (capas O efectos). No es parte del documento ni se
  // guarda: vive solo mientras dure la sesión.
  clipboard: Clipboard | null

  // Efectos seleccionados de la capa activa (⇧/⌘ en el panel derecho). Se
  // vacía al cambiar de capa; fuera del historial, como el portapapeles.
  selectedEffectIds: string[]

  // --- Acciones sobre el documento (se registran en el historial) ---
  setFormat: (format: Format) => void
  /** Tamaño de mesa a mano (se redondea a par y se acota). */
  setFormatSize: (width: number, height: number) => void
  setCanvasColor: (color: string, coalesce?: boolean) => void

  // --- Capas y grupos ---
  addLayer: (imageUrl: string, imageName: string, mediaType?: 'image' | 'video') => string
  /** Crea una capa DIBUJADA (rectángulo, elipse…). Devuelve su id. */
  addShape: (kind: ShapeKind) => string
  // Los mandos de la FORMA del nodo seleccionado. Mismos controles que los de
  // un efecto o un canal de colocación: valor, sensibilidad, banda y respuesta.
  setShapeBase: (key: string, value: number) => void
  setShapeAmount: (key: string, value: number) => void
  setShapeBand: (key: string, band: Band, coalesce?: boolean) => void
  setShapeShape: (key: string, patch: Partial<Shape>, coalesce?: boolean) => void
  setShapeSource: (key: string, source: ModSource) => void
  /**
   * Crea una capa de TEXTO con la fuente indicada (o la primera de fábrica).
   * Devuelve su id.
   */
  addText: (fontId?: string) => string
  // Los mandos del TEXTO del nodo seleccionado. Mismos controles que los de una
  // forma: tamaño, grosor, interletraje… todos modulables.
  setTextBase: (key: string, value: number) => void
  setTextAmount: (key: string, value: number) => void
  setTextBand: (key: string, band: Band, coalesce?: boolean) => void
  setTextShape: (key: string, patch: Partial<Shape>, coalesce?: boolean) => void
  setTextSource: (key: string, source: ModSource) => void
  /** El contenido escrito (mando de texto: no se modula). */
  setTextContent: (value: string) => void
  /** Los puntos de un trazado. Con `coalesceKey`, un arrastre es una entrada del historial. */
  setPathPoints: (id: string, points: PathPoint[], coalesceKey?: string | null) => void
  /**
   * El trazado que se está dibujando o editando en el lienzo. Es estado de la
   * INTERFAZ, no del documento: no entra en el historial ni se guarda.
   */
  pathEditing: { id: string; mode: 'draw' | 'edit' } | null
  setPathEditing: (editing: { id: string; mode: 'draw' | 'edit' } | null) => void
  /** Cambia a qué fuente del proyecto apunta la capa seleccionada. */
  setTextFont: (fontId: string) => void
  /**
   * Crea una capa de CÁMARA con la cámara ya abierta (su id y su nombre, que
   * da la pista del navegador). Devuelve su id.
   */
  addCamera: (device: { deviceId: string; label: string }) => string
  /** Cambia la cámara de una capa. */
  setCameraDevice: (id: string, device: { deviceId: string; label: string }) => void
  setCameraMirror: (id: string, mirror: boolean) => void
  /**
   * Da de alta una fuente en el proyecto. Idempotente por id: dos capas que
   * elijan la misma fuente comparten una sola entrada (y un solo fichero).
   */
  addProjectFont: (font: ProjectFont) => void
  addGroup: () => string
  /** Agrupa TODA la selección en un grupo nuevo, donde estaba la más alta. */
  groupSelected: () => void
  /** Borra un nodo. Devuelve los ids de CAPA borrados (incluidos los de dentro
   * de un grupo) para que quien llama olvide sus ficheros guardados. */
  removeNode: (id: string) => string[]
  /** Borra la selección entera. Devuelve los ids de capa borrados (para
   * olvidar sus ficheros guardados). */
  removeSelectedNodes: () => string[]
  /** Duplica la selección (encima de la capa más alta). Devuelve los pares
   * [idViejo, idNuevo] de capa para duplicar sus ficheros guardados. */
  duplicateSelected: () => [string, string][]
  selectLayer: (id: string) => void
  /** Selección múltiple explícita (la calcula el panel: ⇧ rango, ⌘ suelto). */
  selectLayers: (ids: string[], activeId: string) => void
  /** Sin nada seleccionado: un clic en vacío en el lienzo. */
  clearSelection: () => void
  toggleLayerVisible: (id: string) => void
  toggleGroupCollapsed: (id: string) => void
  // La opacidad NO tiene acción propia: es el canal `opacity` de la colocación
  // y se edita con `setTransformBase` como la escala o la posición.
  setLayerBlend: (id: string, blend: BlendMode) => void
  renameLayer: (id: string, name: string) => void
  /** Convierte el nodo en máscara del de abajo, o lo devuelve a capa normal. */
  setNodeMask: (id: string, mode: MaskMode | null) => void
  /**
   * Tramo del vídeo que se repite. `null` devuelve el clip entero.
   *
   * Va por capa y no por efecto porque no transforma nada: dice QUÉ trozo del
   * material se está usando, igual que la imagen que tiene cargada.
   */
  setClip: (id: string, clip: VideoClip | null) => void
  /** Bucle de ida y vuelta (A→B→A) del vídeo de la capa. */
  /** Cuándo existe el nodo en la canción; `null` = toda ella. */
  setNodeSpan: (id: string, span: NodeSpan | null) => void
  setPingPong: (id: string, on: boolean) => void
  toggleMaskInvert: (id: string) => void
  moveNode: (dragId: string, targetId: string, position: DropPosition) => void

  // --- Cadena de efectos (siempre la de la capa seleccionada) ---
  addEffect: (type: string) => void
  removeEffect: (id: string) => void
  toggleEffect: (id: string) => void
  // Cada MANDO de cada efecto se ajusta por separado: valor estático, cuánto le
  // afecta el audio, con qué banda y con qué respuesta.
  setParamBase: (id: string, key: string, value: number) => void
  /** Pone o quita un keyframe en la cabeza (el rombo). Igual en los cuatro tipos de mando. */
  toggleParamKey: (id: string, key: string) => void
  toggleTransformKey: (channel: keyof LayerTransform) => void
  toggleShapeKey: (key: string) => void
  toggleTextKey: (key: string) => void
  /**
   * Mueve TODOS los keyframes de un nodo que caen en `from` a `to` (arrastrar
   * un rombo en la línea de tiempo). Agrupado por gesto con `coalesceKey`.
   */
  moveNodeKeys: (id: string, from: number, to: number, coalesceKey?: string | null) => void
  /** Cambia la curva del keyframe que cae en la cabeza (hacia el siguiente). */
  setKeyEase: (target: ParamTarget, ease: Keyframe['ease']) => void
  /**
   * Mueve (o, con `copy`, duplica) el keyframe de UN mando de `from` a `to`: los
   * carriles de la animación. Agrupado por gesto con `coalesceKey`.
   */
  moveParamKey: (
    target: ParamTarget,
    from: number,
    to: number,
    copy?: boolean,
    coalesceKey?: string | null,
  ) => void
  /** Como `moveNodeKeys`, pero dejando los originales (⌘ al arrastrar un rombo). */
  copyNodeKeys: (id: string, from: number, to: number, coalesceKey?: string | null) => void
  /**
   * Pega en un mando de la capa seleccionada los keyframes copiados de otro,
   * SUSTITUYENDO los que tuviera. Los instantes se conservan tal cual: la
   * animación está pegada a la canción, no a la capa.
   */
  setParamKeys: (target: ParamTarget, keys: Keyframe[]) => void
  /**
   * Ajusta el MAPA de profundidad de una capa (`null` = el mapa tal cual). Lo
   * ven todos sus efectos de profundidad a la vez: es del mapa, no del efecto.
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
  /** De qué fuente cuelga este mando: del sonido o de uno de los LFOs. */
  setParamSource: (id: string, key: string, source: ModSource) => void
  /**
   * Los mandos que no son números y por tanto no se modulan: la rampa de un
   * degradado y el texto de un sello. Escriben el valor y ya — no hay
   * sensibilidad, banda ni respuesta que tocar.
   */
  setParamRamp: (id: string, key: string, stops: RampStop[]) => void
  setParamText: (id: string, key: string, value: string) => void

  // --- Colocación del nodo (escala, rotación, posición) ---
  // Van sobre el NODO seleccionado, no sobre un efecto: no hay que añadir nada
  // para mover una capa. Cada canal se modula igual que un mando de efecto.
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
   * Mueve LO SELECCIONADO por el lienzo: un delta por nodo, en % de mesa.
   *
   * Recibe un delta por nodo y no uno solo para todos porque cada uno puede
   * colgar de un grupo distinto —girado o escalado— y entonces el mismo gesto
   * del ratón significa un número distinto para cada uno. Quién hace esa cuenta
   * es el motor, que es el único que sabe cómo se dibujó el fotograma; aquí solo
   * se escribe.
   */
  moveNodes: (
    deltas: ReadonlyArray<{ id: string; dx: number; dy: number }>,
    coalesceKey?: string | null,
  ) => void
  /** Devuelve el nodo seleccionado a su sitio de fábrica. */
  resetTransform: () => void

  // --- Pulso de la canción y osciladores ---
  setTempo: (patch: Partial<Tempo>, coalesce?: boolean) => void
  /** Crea un LFO y devuelve su id (para engancharle algo acto seguido). */
  addLfo: () => string
  /**
   * Borra un LFO. Los mandos que colgaban de él se quedan APUNTANDO a un id que
   * ya no existe (señal 0) en vez de volver al sonido: devolverlos ahí les
   * inventaría una banda y una respuesta que nadie eligió, y el panel puede
   * enseñar el enganche roto para reasignarlo.
   */
  removeLfo: (id: string) => void
  /** `coalesce`: `true` agrupa por LFO; una cadena agrupa por ESE gesto. */
  setLfo: (id: string, patch: Partial<Lfo>, coalesce?: boolean | string) => void
  /**
   * Engancha DE GOLPE todos los mandos de un efecto (o de la colocación) a una
   * fuente. Es el atajo para "que esta tarjeta entera vaya al LFO": el dato
   * sigue viviendo mando a mando, esto solo escribe en todos a la vez.
   */
  setEffectSource: (id: string, source: ModSource) => void
  /** Enciende, ajusta o apaga (`null`) el randomizer de un efecto. */
  setEffectRandom: (id: string, random: EffectRandom | null) => void
  setNodeSource: (source: ModSource) => void
  /** Selección de efectos de la capa activa (el panel calcula rango/suelto). */
  selectEffects: (ids: string[]) => void
  /** Mueve un bloque de efectos junto a `targetId` conservando su orden. */
  moveEffects: (ids: string[], targetId: string, before: boolean) => void
  removeSelectedEffects: () => void

  /** SUSTITUYE la cadena del nodo seleccionado (preset o dado). */
  applyChain: (specs: EffectSpec[]) => void
  /** Cadena al azar sobre el nodo seleccionado. */
  rollChain: () => void

  /** Copia la cadena ENTERA de un nodo al portapapeles (botón ⧉ de la capa). */
  copyEffects: (id: string) => void
  /** ⌘C: efectos seleccionados si los hay; si no, las capas seleccionadas. */
  copySelection: () => void
  /**
   * ⌘V: pega lo que haya en el portapapeles. Efectos → encima de la cadena de
   * TODAS las capas seleccionadas; capas → arriba de la pila. Devuelve los
   * pares [idViejo, idNuevo] de capa para duplicar sus ficheros guardados.
   */
  pasteClipboard: () => [string, string][]

  // --- Acciones de audio ---
  // `null` al quitar la pista: un audio que el navegador no ha podido leer no
  // debe dejar su nombre puesto, o la interfaz dice que hay pista cargada.
  setAudioName: (name: string | null) => void
  setPlaying: (playing: boolean) => void
  setLoopEnabled: (enabled: boolean) => void
  setLoopRange: (start: number, end: number | null) => void
  setDuration: (duration: number) => void

  // --- Entrada en directo (la orquesta `ui/liveAudio.ts`) ---
  setAudioSource: (source: 'file' | 'live') => void
  dispatchLive: (event: LiveEvent) => void
  setLiveTrimDb: (db: number) => void
  setLiveDeviceLabel: (label: string | null) => void
  setRecording: (recording: { startedAt: number; fileName: string } | null) => void

  // --- Export ---
  setAutoGain: (on: boolean) => void
  /**
   * Sonoridad medida de la pista (LUFS), o `null` si no hay medida.
   *
   * Transitorio: se recalcula al cargar el audio y no forma parte del documento
   * — es una propiedad del fichero, no del montaje.
   */
  setTrackLufs: (lufs: number | null) => void
  setExporting: (exporting: boolean) => void
  setGlLost: (lost: boolean) => void
  setAudioError: (mensaje: string | null) => void
  setExportProgress: (progress: number) => void

  // --- Deshacer / rehacer ---
  undo: () => void
  redo: () => void

  /** Restaura una sesión guardada. No entra en el historial (arranca limpio). */
  hydrate: (doc: Partial<Doc>) => void
}

/**
 * A qué se engancha un mando. Es lo que elige el selector de fuente del panel:
 * el sonido (con su banda y su respuesta) o uno de los LFOs del proyecto.
 */
export type ModSource = { kind: 'audio' } | { kind: 'lfo'; lfoId: string }

/**
 * Envuelve un retoque que solo tiene sentido sobre un mando NUMÉRICO.
 *
 * Sobre una rampa o un texto no se hace nada y se devuelve el mando intacto, en
 * vez de dar error o dejar a medias una escritura en bloque. No es tolerancia
 * porque sí: el atajo «todos los mandos de esta tarjeta» y los presets escriben
 * sobre la tarjeta entera sin mirar el tipo de cada mando, y con la unión
 * discriminada esa es exactamente la llamada que empezaría a llegar.
 */
/** A qué mando se refiere una acción que vale para los cuatro tipos. */
export type ParamTarget =
  | { kind: 'fx'; id: string; key: string }
  | { kind: 'tr'; channel: keyof LayerTransform }
  | { kind: 'sh'; key: string }
  | { kind: 'tx'; key: string }

const soloNumero =
  (fn: (p: NumberParam) => ParamState) =>
  (p: ParamState): ParamState =>
    isNumberParam(p) ? fn(p) : p

/**
 * Cambia la fuente de un mando conservando la SENSIBILIDAD.
 *
 * Que el `amount` sobreviva al cambio no es un detalle: es lo que hace que
 * probar "¿y si esto fuera al compás en vez de al bombo?" sea un clic y no
 * volver a ajustar el recorrido a ojo. Lo que no sobrevive es la configuración
 * de la fuente que se abandona (ver `Modulation` en `tree.ts`).
 */
const withSourceNum = (p: NumberParam, source: ModSource): NumberParam => {
  const ya =
    p.mod.kind === source.kind &&
    (source.kind === 'audio' || (p.mod.kind === 'lfo' && p.mod.lfoId === source.lfoId))
  if (ya) return p
  const amount = p.mod.amount
  return {
    ...p,
    mod:
      source.kind === 'lfo'
        ? { kind: 'lfo', amount, lfoId: source.lfoId }
        : DEFAULT_MODULATION(amount),
  }
}

/**
 * Lo mismo sobre un mando cualquiera. Uno que no es un número no tiene fuente
 * que cambiar y se devuelve intacto, en vez de dar error: el atajo «todos los
 * mandos de esta tarjeta» escribe en todos a la vez y no tiene por qué saber de
 * qué tipo es cada uno.
 */
const withSource = (p: ParamState, source: ModSource): ParamState =>
  isNumberParam(p) ? withSourceNum(p, source) : p

/** Campos que se pueden parchear de un nodo, sea capa o grupo. */
type NodePatch = Partial<Omit<Layer, 'kind'> & Omit<Group, 'kind'>>

/** El nodo seleccionado (capa o grupo), o `null` si no hay ninguno. */
export const selectedLayer = (s: AppState): LayerNode | null =>
  s.selectedLayerId ? findNodeIn(s.layers, s.selectedLayerId) : null

export const useStore = create<AppState>((set, get) => {
  /** Deja apuntada la entrada en directo elegida (ver `AUDIO_INPUT_KEY`). */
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
    // El pulso y los LFOs entran en el historial como todo lo demás: cambiar la
    // división de un LFO mueve la pieza entera, y no poder deshacerlo sería la
    // única edición del documento sin marcha atrás.
    return { format, canvasColor, autoGain, layers, selectedLayerId, selectedLayerIds, tempo, lfos, fonts }
  }

  /**
   * Selección saneada tras cambiar la estructura del árbol: fuera los ids que
   * ya no existen; si la activa cayó, pasa a serlo la primera superviviente
   * (o la primera capa de la pila, como hasta ahora).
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
   * Apila un estado en el historial descartando los más viejos por encima del
   * tope. Cada entrada es una instantánea del árbol entero: sin tope, una
   * sesión larga de trabajo lo hace crecer sin límite hasta comerse la memoria.
   */
  const pushPast = (past: Doc[]): Doc[] => {
    const next = [...past, snapshot()]
    return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next
  }

  // Aplica un cambio al documento registrando el estado anterior en el historial.
  // `coalesceKey` agrupa cambios seguidos del mismo tipo (p. ej. arrastrar el
  // deslizador) en una sola entrada de historial. Admite también campos fuera
  // del documento (como la selección de efectos) que viajan en el mismo set.
  let lastCoalesce: string | null = null
  const commit = (partial: Partial<AppState>, coalesceKey: string | null = null) => {
    // Todo cambio del árbol pasa por aquí, así que es el único sitio donde no se
    // puede escapar un mando de fuente sin su fuente (ver `withEffectFonts`).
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

  /** Cambia UN canal de la colocación del nodo seleccionado. */
  /**
   * Retoca UN mando de la forma del nodo seleccionado.
   *
   * Hermano de `patchTransform`: mismo trato, distinto sitio del nodo. No se
   * pudo reutilizar `patchParam` porque ese busca dentro de la CADENA de
   * efectos, y una forma no es un efecto.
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
   * Toca UN mando del texto del nodo seleccionado.
   *
   * A diferencia de `patchShape`, este acepta mandos de cualquier tipo: el
   * contenido es un `TextParam` y todo lo demás son números. Estrechar aquí a
   * `NumberParam` —como hace la forma, cuyos mandos son todos numéricos—
   * dejaría el contenido sin forma de editarse.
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

  /** Lo mismo, pero solo para los mandos numéricos (que son casi todos). */
  const patchTextNum = (
    key: string,
    fn: (param: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => patchText(key, (p) => (isNumberParam(p) ? fn(p) : p), coalesceKey)

  const patchTransform = (
    channel: keyof LayerTransform,
    // Un canal de colocación es siempre numérico (ver `LayerTransform`), así
    // que aquí no hay ningún tipo que estrechar.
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

  /** Cambia UN mando de UN efecto de la capa activa, sin tocar los demás. */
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
          // El mando puede no existir si el efecto vino de un proyecto guardado
          // por una versión que no lo tenía; se ignora en vez de crear basura.
          if (!current) return e
          return { ...e, params: { ...e.params, [key]: fn(current) } }
        }),
      coalesceKey,
    )

  /**
   * Cambia UN mando numérico del nodo seleccionado, sea de un efecto, de la
   * colocación, de la forma o del texto. Lo usan las acciones que valen igual
   * para los cuatro (la curva de un keyframe, los carriles de la animación).
   */
  const patchTarget = (
    target: ParamTarget,
    fn: (p: NumberParam) => NumberParam,
    coalesceKey: string | null,
  ) => {
    if (target.kind === 'fx') patchParam(target.id, target.key, soloNumero(fn), coalesceKey)
    else if (target.kind === 'tr') patchTransform(target.channel, fn, coalesceKey)
    else if (target.kind === 'sh') patchShape(target.key, fn, coalesceKey)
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
    // Se arranca con UN oscilador ya creado. Un proyecto sin ninguno obligaría
    // a la interfaz a tener un estado más ("todavía no hay LFOs") y al usuario a
    // crear uno antes de poder probar nada; uno que no usa nadie no hace nada.
    lfos: [DEFAULT_LFO('lfo1', 'LFO 1')],
    // Vacía: un proyecto sin texto no arrastra ninguna fuente. La primera entra
    // sola al crear la primera capa de texto.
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
      // Si coincide con un formato de la lista, se queda con su nombre.
      const conocido = FORMATS.find((f) => f.width === w && f.height === h)
      commit(
        { format: conocido ?? { id: 'custom', label: 'Personalizado', width: w, height: h } },
        'formatSize',
      )
    },
    setAutoGain: (autoGain) => commit({ autoGain }, null),
    setCanvasColor: (canvasColor, coalesce = false) =>
      commit({ canvasColor }, coalesce ? 'canvasColor' : null),

    // --- Capas y grupos ---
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
        // Serie propia: mezclarlas con «Capa N» haría que los números saltaran
        // y no se entendería de dónde salen.
        name: siguienteNombre(get().layers, kind === 'path' ? 'Trazado' : 'Forma'),
        imageUrl: null,
        imageName: null,
        text: null,
        camera: null,
        shape: {
          kind,
          // Los mandos de una forma nacen ESTÁTICOS, al revés que los de un
          // efecto: un efecto se añade para que reaccione, pero una forma se
          // añade para que esté ahí — y si naciera latiendo, colocarla sería
          // perseguir un blanco móvil.
          params: Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, true)])),
          // Un trazado nace vacío: los puntos los pone la pluma.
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
        // Serie propia, como las formas: mezclar los números de tres clases de
        // capa haría que saltaran sin que se entienda de dónde salen.
        name: siguienteNombre(get().layers, 'Texto'),
        imageUrl: null,
        imageName: null,
        shape: null,
        camera: null,
        text: {
          fontId: font.id,
          // Estáticos, por el mismo motivo que los de una forma: un texto se
          // añade para colocarlo, y si naciera latiendo, colocarlo sería
          // perseguir un blanco móvil.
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
      // Nombre por defecto correlativo, no el del fichero. El del fichero suele
      // ser ruido ("IMG_4471", "export_final_v3") y no dice nada del montaje;
      // además una capa dibujada o un grupo no tienen fichero del que sacarlo.
      // El nombre original se conserva en `imageName`, así que no se pierde.
      const layer: Layer = {
        kind: 'layer',
        mediaType,
        // Sin tramo: el clip entero en bucle, que es el comportamiento de
        // siempre. Se recorta cuando el usuario lo pida.
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        name: siguienteNombre(get().layers, 'Capa'),
        imageUrl,
        imageName,
        shape: null,
        text: null,
        camera: null,
        visible: true,
        blend: 'normal',
        transform: DEFAULT_TRANSFORM(),
        effects: [],
        maskMode: null,
        maskInvert: false,
        span: null,
      }
      // Las capas nuevas entran ARRIBA de la pila y quedan seleccionadas.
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
    // Mete TODA la selección en un grupo nuevo, colocado donde estaba el nodo
    // más alto; los seleccionados conservan su orden relativo de la pila.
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
      // Todas las CAPAS que se van — también las de dentro del grupo borrado,
      // que si no dejarían su imagen huérfana en IndexedDB para siempre.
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
      // Todas las CAPAS que se van (también las de dentro de grupos borrados),
      // para que quien llama olvide sus ficheros guardados.
      return allNodes(removed)
        .filter((n) => !isGroup(n))
        .map((n) => n.id)
    },
    duplicateSelected: () => {
      const picked = topLevelIds(get().layers, new Set(get().selectedLayerIds))
      if (picked.length === 0) return []
      const pairs: [string, string][] = []
      const clones = picked.map((id) => cloneNode(findNodeIn(get().layers, id)!, pairs))
      // Las copias entran justo ENCIMA del nodo más alto de la selección.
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
        // Clicar por las capas no debe llenar el historial de entradas.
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
      // Con el nodo dentro de una selección múltiple, el ojo actúa sobre toda
      // ella (mismo valor final para todas, el que toma el nodo pulsado).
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
      // Plegar es cosa de la vista: no ensucia el historial.
      set({ layers: patchNode(id, { collapsed: !node.collapsed }) })
    },
    setLayerBlend: (id, blend) => commit({ layers: patchNode(id, { blend }) }),
    renameLayer: (id, name) => commit({ layers: patchNode(id, { name }) }, `ly:${id}:name`),
    setNodeMask: (id, maskMode) => commit({ layers: patchNode(id, { maskMode }) }),
    setClip: (id, clip) => commit({ layers: patchNode(id, { clip }) }, `ly:${id}:clip`),
    setPingPong: (id, on) => commit({ layers: patchNode(id, { pingPong: on }) }),
    // Agrupado por nodo: arrastrar un borde del tramo son decenas de cambios.
    setNodeSpan: (id, span) => commit({ layers: patchNode(id, { span }) }, `ly:${id}:span`),
    toggleMaskInvert: (id) => {
      const node = findNodeIn(get().layers, id)
      if (!node) return
      commit({ layers: patchNode(id, { maskInvert: !node.maskInvert }) })
    },
    moveNode: (dragId, targetId, position) => {
      if (dragId === targetId) return
      // Arrastrar un nodo de la selección múltiple mueve el BLOQUE entero;
      // uno de fuera se mueve solo (y no toca la selección).
      const selection = get().selectedLayerIds
      const multi = selection.includes(dragId) && selection.length > 1
      const picked = new Set(
        multi ? topLevelIds(get().layers, new Set(selection)) : [dragId],
      )
      // Soltar sobre algo que se está moviendo (o sobre un hijo suyo) no
      // tiene destino válido: desgajaría esa rama del árbol.
      if (picked.has(targetId)) return
      for (const id of picked) {
        if (isDescendant(get().layers, id, targetId)) return
      }
      const { nodes, removed } = extractNodes(get().layers, picked)
      if (removed.length === 0) return
      commit({ layers: insertNodes(nodes, removed, targetId, position) })
    },

    // --- Efectos del nodo seleccionado (capa o grupo) ---
    addEffect: (type) => {
      if (!EFFECT_MAP[type]) return
      const fx: EffectInstance = {
        id: nextEffectId(),
        type,
        enabled: true,
        params: defaultParams(type),
        random: null,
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
    setParamBase: (id, key, base) =>
      patchParam(id, key, (p) => writeValue(p, playhead(), base), `fx:${id}:${key}:base`),
    toggleParamKey: (id, key) => patchParam(id, key, (p) => toggleKey(p, playhead()), null),
    toggleTransformKey: (channel) =>
      patchTransform(channel, (p) => toggleKey(p, playhead()) as NumberParam, null),
    toggleShapeKey: (key) => patchShape(key, (p) => toggleKey(p, playhead()) as NumberParam, null),
    toggleTextKey: (key) => patchTextNum(key, (p) => toggleKey(p, playhead()) as NumberParam, null),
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
        // Mover un extremo es un gesto continuo: una sola entrada de historial.
        patch === null ? null : `depth:${id}`,
      ),
    setParamKeys: (target, keys) =>
      patchTarget(target, (p) => ({ ...p, keys: normalizeKeys(keys) }), null),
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
    // La banda y la respuesta son cosa del SONIDO. Si el mando cuelga de un LFO
    // no hay nada que ajustar y la acción no hace nada: el panel ni siquiera
    // dibuja esos controles, pero un atajo de teclado o un test podrían llamarla.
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
    // Los mandos que no son números. No llevan modulación, así que su acción es
    // solo escribir el valor; la coalescencia es la misma de siempre para que
    // arrastrar una parada de la rampa no deje 60 entradas en el historial.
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
    // Escribir en el área de texto dispara un cambio por tecla: se coalescen en
    // una sola entrada del historial, como el arrastre de un deslizador. Sin
    // esto, deshacer un titular sería deshacerlo letra a letra.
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
    addCamera: (device) => {
      const layer: Layer = {
        kind: 'layer',
        mediaType: 'camera',
        clip: null,
        pingPong: false,
        depth: null,
        id: nextLayerId(),
        // Serie propia, como las formas y los textos.
        name: siguienteNombre(get().layers, 'Cámara'),
        imageUrl: null,
        imageName: null,
        shape: null,
        text: null,
        // Espejo por defecto (decisión de Hugo): quien se pone delante se ve
        // como en un espejo, que es lo natural para colocarse.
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
      // Ya estaba: no se duplica la ficha ni se pisa la que hay. Dos capas con
      // la misma fuente comparten entrada Y fichero.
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
        Selección EFECTIVA, igual que en agrupar, duplicar o borrar: si están
        marcados un grupo y un hijo suyo, el hijo ya viaja dentro del grupo y
        moverlo además por su cuenta lo desplazaría el doble. Se filtra aquí y no
        en quien llama para que ningún camino futuro pueda saltárselo.
      */
      const permitidos = new Set(topLevelIds(layers, new Set(deltas.map((d) => d.id))))
      const porId = new Map(deltas.filter((d) => permitidos.has(d.id)).map((d) => [d.id, d]))
      if (porId.size === 0) return

      const { x: defX, y: defY } = TRANSFORM_PARAM_MAP
      // El tope es el del propio mando (±100% de la mesa): arrastrar no puede
      // llevar una capa a un sitio al que el deslizador no llega, o el número
      // del panel y lo que se ve dejarían de ser lo mismo.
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
                  // Se mueve la BASE, no el valor pintado: si X o Y cuelgan del
                  // audio, la capa se queda latiendo alrededor del sitio nuevo
                  // en vez de perder su reacción por haberla arrastrado.
                  // Con keyframes, se mueve el valor animado EN LA CABEZA y se
                  // graba ahí (auto-key), igual que con el deslizador.
                  x: writeValue(node.transform.x, ahora, acotar(baseAt(node.transform.x, ahora) + d.dx, defX)) as NumberParam,
                  y: writeValue(node.transform.y, ahora, acotar(baseAt(node.transform.y, ahora) + d.dy, defY)) as NumberParam,
                },
              } as LayerNode)
            : node
          // Un grupo movido arrastra a sus hijos por sí solo (su contenedor los
          // lleva), así que no hay que bajar a tocarlos.
          return isGroup(movido) && !d
            ? { ...movido, children: aplicar(movido.children) }
            : movido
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
      // Id por contador y no por índice: borrar el LFO 2 y crear otro no puede
      // devolver el mismo id, o los mandos que colgaban del borrado se
      // engancharían solos al nuevo.
      const usados = lfos.map((l) => Number(l.id.replace(/^lfo/, '')) || 0)
      const n = Math.max(0, ...usados) + 1
      const lfo = DEFAULT_LFO(`lfo${n}`, `LFO ${lfos.length + 1}`)
      commit({ lfos: [...lfos, lfo] })
      return lfo.id
    },
    removeLfo: (id) => {
      const lfos = get().lfos
      // Nunca se queda la lista vacía: ver el estado inicial.
      if (lfos.length <= 1) return
      commit({ lfos: lfos.filter((l) => l.id !== id) })
    },
    setLfo: (id, patch, coalesce = false) =>
      commit(
        { lfos: get().lfos.map((l) => (l.id === id ? { ...l, ...patch } : l)) },
        typeof coalesce === 'string' ? coalesce : coalesce ? `lfo:${id}` : null,
      ),

    setEffectRandom: (id, random) => {
      // Solo se agrupan los AJUSTES (arrastrar «Cuánto» son decenas de tics).
      // Encender y apagar son una entrada cada uno: con la misma clave, apagar
      // justo después de encender se fundía con el encendido y deshacer se
      // saltaba el apagado.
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
      // Canal a canal y no con `Object.fromEntries`: eso devuelve un índice
      // suelto que solo se puede convertir a `LayerTransform` a la fuerza, y esa
      // conversión dejaría de avisar el día que se añada un canal.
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
        // El bloque conserva su orden relativo dentro de la cadena.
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
      // Ids nuevos siempre: el motor indexa envolventes y filtros por id, así
      // que dos capas no pueden compartir los del mismo preset.
      const effects: EffectInstance[] = specs
        .filter((spec) => EFFECT_MAP[spec.type])
        .map((spec) => ({
          id: nextEffectId(),
          type: spec.type,
          enabled: true,
          // Se parte de los valores del registro y encima van los del preset:
          // así un preset guardado antes de que el efecto ganara un mando nuevo
          // sigue aplicándose, y el mando que le falta toma su valor neutro.
          // Un spec sin `params` (preset corrupto, JSON ajeno) da el efecto con
          // sus valores neutros en vez de tumbar la aplicación. Los mandos que
          // el preset no traiga entran estáticos: el preset debe sonar como se
          // guardó, no estrenar reacciones que su autor nunca puso.
          params: { ...defaultParams(spec.type, true), ...cloneParams(spec.params ?? {}) },
          // El randomizer viaja con el preset, pasado por la misma criba que al
          // abrir un proyecto: un preset viejo o ajeno no puede colar basura.
          random: normalizeEffectRandom(spec.random),
        }))
      patchSelectedEffects(() => effects)
    },
    rollChain: () => {
      const { effects, transform } = randomChain()
      const id = get().selectedLayerId
      if (!id) return
      // Cadena y colocación en UNA sola entrada del historial: el dado es un
      // gesto, y deshacerlo tiene que devolverlo todo de una vez.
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
      // Con efectos seleccionados manda el panel de efectos; si no, las capas.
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
      // Instantáneas inmutables: siguen valiendo aunque el original se borre.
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
        // Se pega ENCIMA de la cadena de TODAS las capas seleccionadas, cada
        // una con sus propios clones: ids nuevos y copia profunda de banda y
        // moldeado (el motor indexa envolventes por id, y compartir el objeto
        // `shape` haría que tocar uno moviera el otro).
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

      // Capas/grupos: los clones entran ARRIBA de la pila y quedan
      // seleccionados (listos para arrastrarlos a su sitio).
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

    // Un audio nuevo invalida la región de bucle del anterior.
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
        // Sin localStorage se pierde la preferencia, no la sesión.
      }
    },

    setDeviceLatencyMs: (ms) => {
      const deviceLatencyMs = Math.max(0, Math.min(800, Math.round(ms)))
      set({ deviceLatencyMs })
      try {
        localStorage.setItem(DEVICE_LATENCY_KEY, String(deviceLatencyMs))
      } catch {
        // Sin localStorage se pierde la preferencia, no la sesión.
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
      // Las sesiones guardadas antes de la selección múltiple no la traen.
      const selectedLayerIds =
        doc.selectedLayerIds ?? (doc.selectedLayerId ? [doc.selectedLayerId] : [])
      set({
        ...doc,
        selectedLayerIds,
        ...(layers ? { layers } : {}),
        // Un proyecto anterior a la v7 no trae ninguna de las dos cosas, y un
        // `.arproj` de otra máquina puede traerlas con cualquier valor.
        tempo: normalizeTempo(doc.tempo),
        lfos: normalizeLfos(doc.lfos),
        // Un proyecto guardado antes de que las Bolas tuvieran fuente la
        // estrena al completarse sus mandos: se da de alta aquí mismo.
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
