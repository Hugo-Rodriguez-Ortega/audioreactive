/**
 * Migraciones del documento guardado.
 *
 * Un proyecto guardado sobrevive a los cambios del código, así que el documento
 * lleva un número de versión y aquí vive la cadena que lo sube desde CUALQUIER
 * versión anterior hasta la actual.
 *
 * La regla: **una entrada en `MIGRATIONS` por cada salto de versión**, que
 * recibe el documento tal cual estaba y devuelve el de la versión siguiente.
 * Nunca se edita una migración ya publicada — se añade la siguiente.
 *
 * REGLA IMPORTANTE: una migración NO puede leer el registro de efectos ni
 * ninguna constante del código actual. Es un documento HISTÓRICO: describe cómo
 * era el mundo entonces. Si mirase el registro de hoy, cambiar un efecto
 * mañana rompería la migración de ayer. Por eso las tablas de abajo están
 * escritas a mano y se quedan congeladas para siempre.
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
  type VideoClip,
} from './tree'

/** Versión que escribe esta build. Subir SIEMPRE que cambie la forma del doc. */
export const DOC_VERSION = 20

/** Documento a medio migrar: aún no cumple el contrato de `SavedDoc`. */
type AnyDoc = Record<string, unknown>

/**
 * Clave del parámetro que tenía cada efecto en la versión 1, cuando un efecto
 * era exactamente UN mando.
 *
 * CONGELADA: describe el mundo tal como era en la v1. Aunque mañana se renombre
 * un parámetro en el registro, este mapa no se toca — se añade una migración
 * v2 → v3 que haga el renombrado.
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
 * Efecto tal como se guardaba en la v1: un solo mando por efecto, con la
 * modulación colgando directamente del efecto y no del parámetro.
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
 * Rellena los campos que las versiones antiguas no traían.
 *
 * Sigue siendo la red del store al hidratar (un `.arproj` de otra máquina puede
 * llegar con cualquier cosa), además de ser el cuerpo de la migración 0 → 1.
 *
 * OJO: los efectos de tipo desconocido NO se tiran. Si el fichero viene de una
 * versión más nueva, borrarlos destruiría el trabajo del usuario en silencio;
 * el motor ya los ignora y el panel los muestra como "no reconocido".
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
      // Las sesiones anteriores al vídeo no traen `mediaType`.
      mediaType: node.mediaType ?? 'image',
      shape: normalizeShape(node.shape, node.mediaType),
      text: normalizeText(node.text, node.mediaType),
      camera: normalizeCamera(node.camera, node.mediaType),
      clip: normalizeClip(node.clip),
      pingPong: node.pingPong === true,
      depth: normalizeDepthAdjust(node.depth),
    }
  })
}

/**
 * Completa una modulación venga como venga.
 *
 * Respeta la FUENTE: un mando enganchado a un LFO no se puede aplastar a
 * `kind: 'audio'` al cargar, porque entonces abrir un proyecto guardado lo
 * dejaría quieto y el usuario vería su montaje roto sin ningún aviso. Lo que sí
 * se hace es sanear cada fuente con sus propios campos.
 */
function normalizeMod(raw: unknown): Modulation {
  const mod = (raw ?? {}) as Record<string, unknown>
  const amount = typeof mod.amount === 'number' ? mod.amount : 0

  if (mod.kind === 'lfo') {
    return {
      kind: 'lfo',
      amount,
      // Un id vacío es un enganche a ningún sitio: el motor lo lee como señal 0
      // y el panel lo enseña para que se pueda reasignar.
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
    // Sin un `shape` completo el moldeado de la señal daría NaN.
    shape: { ...DEFAULT_SHAPE, ...(mod.shape as object) },
  }
}

/**
 * Completa la colocación del nodo. Un `.arproj` de otra máquina puede llegar
 * sin ella o con canales sueltos; el motor no puede calcular con `undefined`.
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
 * Completa UN mando para que el motor nunca calcule con `undefined`.
 *
 * El tipo se decide MIRANDO EL DATO, no el registro de efectos: una migración
 * que consultara el registro de hoy se rompería el día que un efecto cambiara
 * el tipo de un mando, y esa es la regla que ya sostiene `V1_PARAM_KEY`. Sin
 * discriminante —todo lo guardado hasta la v9— es un número, que es lo único
 * que existía.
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
 * Completa la forma de una capa dibujada.
 *
 * Los dos campos tienen que cuadrar entre sí: una capa que dice ser de forma
 * pero llega sin `shape` no se podría dibujar, y una que trae `shape` sin
 * decirlo no se dibujaría nunca. Se resuelve mirando `mediaType`, que es el
 * campo que manda, y se descarta lo que sobre en vez de intentar adivinar.
 *
 * NO se consulta el registro de formas: una migración no puede leer el código
 * de hoy (la misma regla que `V1_PARAM_KEY`). Los mandos que le falten los
 * completa `withRegistryDefaults` al hidratar, que sí puede.
 */
function normalizeShape(raw: unknown, mediaType: unknown): ShapeState | null {
  if (mediaType !== 'shape') return null
  const s = (raw ?? {}) as Record<string, unknown>
  const kind = typeof s.kind === 'string' ? s.kind : 'rect'
  const params: Record<string, ParamState> = {}
  for (const [key, p] of Object.entries((s.params ?? {}) as Record<string, unknown>)) {
    params[key] = normalizeParam(p)
  }
  // Los puntos solo los tiene un trazado; limpios, sin nada que no sea un número.
  const points = Array.isArray(s.points)
    ? (s.points as Record<string, unknown>[])
        .filter((p) => p && Number.isFinite(p.x as number) && Number.isFinite(p.y as number))
        .map((p) => ({ x: p.x as number, y: p.y as number }))
    : undefined
  return {
    kind: kind as ShapeState['kind'],
    params,
    ...(kind === 'path' ? { points: points ?? [] } : {}),
  }
}

/**
 * Completa el texto de una capa escrita. Mismo trato que `normalizeShape`: los
 * dos campos tienen que cuadrar, manda `mediaType` y lo que sobre se descarta.
 */
function normalizeText(raw: unknown, mediaType: unknown): TextState | null {
  if (mediaType !== 'text') return null
  const t = (raw ?? {}) as Record<string, unknown>
  const params: Record<string, ParamState> = {}
  for (const [key, p] of Object.entries((t.params ?? {}) as Record<string, unknown>)) {
    params[key] = normalizeParam(p)
  }
  // Un `fontId` vacío es una capa que apunta a ninguna fuente: se dibuja con la
  // de repuesto y el panel deja elegir. Inventarle una aquí sería escribir en el
  // documento algo que el usuario no eligió.
  return { fontId: typeof t.fontId === 'string' ? t.fontId : '', params }
}

/**
 * Completa la cámara de una capa de cámara. Mismo trato que `normalizeShape`:
 * manda `mediaType` y lo que no cuadre se descarta.
 *
 * Una cámara sin id ni nombre no es un error: el motor enseña el marcador y el
 * panel deja elegir otra. Inventarle una aquí sería escribir en el documento una
 * cámara que nadie eligió.
 */
function normalizeCamera(raw: unknown, mediaType: unknown): CameraState | null {
  if (mediaType !== 'camera') return null
  const c = (raw ?? {}) as Record<string, unknown>
  return {
    deviceId: typeof c.deviceId === 'string' ? c.deviceId : '',
    label: typeof c.label === 'string' ? c.label : '',
    // Sin dato, espejo: es con lo que nace toda cámara nueva.
    mirror: typeof c.mirror === 'boolean' ? c.mirror : true,
  }
}

/**
 * Completa la lista de fuentes del proyecto.
 *
 * Se filtra en vez de rellenar: una entrada sin id o sin saber si está embebida
 * no es una fuente incompleta, es una entrada que ninguna capa puede usar y que
 * al intentar cargarse daría un error por fotograma. Las capas que apuntaran a
 * ella caen a la de repuesto, que es visible y se arregla eligiendo otra.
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

/** Completa cada parámetro para que el motor nunca calcule con `undefined`. */
function normalizeParams(
  params: LayerNode['effects'][number]['params'] | undefined,
): LayerNode['effects'][number]['params'] {
  const out: LayerNode['effects'][number]['params'] = {}
  for (const [key, p] of Object.entries(params ?? {})) out[key] = normalizeParam(p)
  return out
}

/**
 * Completa el tramo de vídeo guardado.
 *
 * `null` (el clip entero) es la respuesta a cualquier cosa que no cuadre: un
 * tramo con números imposibles dejaría el vídeo en negro, y quedarse con el
 * comportamiento de siempre es mejor que eso. Los recortes contra la duración
 * real del clip NO se hacen aquí — la duración no se conoce hasta que el
 * navegador lee los metadatos, así que eso es cosa de `clipRange`.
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
 * Completa el pulso de la canción guardado.
 *
 * Los límites no son decorativos: un BPM en 0 o negativo haría que el periodo
 * del LFO fuera infinito o negativo y toda la modulación saldría NaN, que en
 * PixiJS se traduce en una capa que desaparece sin decir por qué.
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
 * Completa la lista de LFOs del proyecto.
 *
 * Siempre devuelve al menos uno: la lista vacía obligaría a la interfaz a tener
 * un estado más ("no hay ningún LFO todavía") y al usuario a crear uno antes de
 * poder probar nada. Un LFO que no usa nadie no hace nada ni cuesta nada.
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
 * Cadena de migraciones. El índice es la versión de PARTIDA: `MIGRATIONS[0]`
 * convierte un documento de la versión 0 en uno de la 1.
 */
const MIGRATIONS: Array<(doc: AnyDoc) => AnyDoc> = [
  // 0 → 1: antes de esto el documento no se versionaba y los nodos podían venir
  // sin `kind`, sin `shape`, sin `maskMode`/`maskInvert` o sin `mediaType`
  // (todo ello se rellenaba al vuelo en cada carga). Aquí se deja escrito.
  (doc) => ({ ...doc, layers: fillV0Nodes((doc.layers ?? []) as AnyDoc[]) }),

  // 1 → 2: un efecto pasa de tener UN mando a tener varios, cada uno con su
  // propia modulación. Lo que era `{ base, amount, band, shape }` colgando del
  // efecto pasa a `params: { <clave>: { base, mod: { ... } } }`.
  (doc) => ({ ...doc, layers: mapEffectsDeep((doc.layers ?? []) as AnyDoc[], v1EffectToV2) }),

  // 2 → 3: escala, rotación y posición dejan de ser EFECTOS y pasan a ser una
  // propiedad del nodo. Los efectos de transformación que hubiera se pliegan
  // dentro de `transform` y desaparecen de la cadena.
  (doc) => ({ ...doc, layers: foldTransformEffects((doc.layers ?? []) as AnyDoc[]) }),

  // 3 → 4: se invierte el SIGNIFICADO del orden de la cadena. Hasta la v3, el
  // primero de la lista era el primero en aplicarse; desde la v4 es el ÚLTIMO,
  // igual que en el panel de capas (lo de arriba va encima).
  //
  // Para que un proyecto guardado se siga viendo EXACTAMENTE igual, hay que dar
  // la vuelta a la cadena: lo que estaba arriba y se aplicaba primero pasa a
  // estar abajo, donde ahora se aplica primero. Cambia lo que ves en el panel,
  // no lo que ves en la mesa.
  (doc) => ({ ...doc, layers: reverseChains((doc.layers ?? []) as AnyDoc[]) }),

  // 4 → 5: la colocación gana `stretchX`/`stretchY` (aplastar/estirar por eje).
  // No hay nada que convertir: `normalizeTransform` los rellena en su valor
  // neutro (1 = no tocar) y estáticos, así que el proyecto se ve igual. La
  // entrada existe para dejar constancia del salto de versión.
  (doc) => doc,

  // 5 → 6: la opacidad deja de ser una propiedad suelta del nodo y pasa a ser
  // un canal más de la colocación, con su banda y su respuesta. Cambia también
  // de unidad: se guardaba de 0 a 1 y ahora va en % (ver `tree.ts`).
  (doc) => ({ ...doc, layers: foldOpacity((doc.layers ?? []) as AnyDoc[]) }),

  // 6 → 7: el documento gana el pulso de la canción (`tempo`) y la lista de
  // osciladores (`lfos`), que es la segunda fuente de modulación.
  //
  // No hay nada que convertir: ningún mando de un proyecto de la v6 apunta a un
  // LFO —no existían—, así que todos siguen enganchados al sonido y el proyecto
  // se ve exactamente igual. `normalizeTempo` y `normalizeLfos` rellenan los dos
  // campos nuevos. La entrada existe para dejar constancia del salto.
  (doc) => doc,

  // 7 → 8: una capa de vídeo puede repetir un TRAMO en vez del clip entero
  // (`clip`). Nada que convertir: `clip: null` es el comportamiento de siempre
  // (el vídeo entero en bucle) y es lo que rellena `normalizeNodes`, así que los
  // proyectos guardados se ven igual.
  (doc) => doc,

  // 8 → 9: el documento gana `autoGain`, que iguala cuánto reaccionan los
  // efectos entre temas de volumen distinto.
  //
  // Entra ACTIVADO también en los proyectos viejos, y eso sí cambia cómo se ven:
  // es una excepción consciente a la regla de que abrir un proyecto guardado no
  // puede cambiar nada. El motivo es que la corrección ya venía aplicándose a
  // todo desde que se añadió; dejarla apagada aquí no restauraría el aspecto
  // original, solo crearía un tercer comportamiento distinto de los dos que ha
  // habido. Se prefiere que todos los proyectos se comporten igual y que el
  // ajuste esté a la vista para apagarlo.
  (doc) => ({ ...doc, autoGain: true }),

  // 9 → 10: el estado de un mando pasa a ser una unión DISCRIMINADA. Hasta la
  // v9 era `{ base, mod }` a secas, o sea siempre un número, y todo lo que no
  // lo fuera —una rampa de colores, un carácter— no tenía dónde vivir. Desde la
  // v10 lleva `kind: 'number' | 'ramp' | 'text'`.
  //
  // No hay nada que convertir aquí, y no por pereza: el discriminante lo pone
  // `normalizeParam`, que corre en CADA carga y no solo al migrar. Tiene que
  // ser así porque un `.arproj` traído de otra máquina puede llegar sin él
  // aunque diga ser de la v10, y entonces el motor leería `base` de algo que
  // no sabe si es un número. Ponerlo en los dos sitios sería escribir la misma
  // regla dos veces, y la copia de aquí es la que se quedaría vieja.
  //
  // Todo lo guardado hasta la v9 es, por construcción, numérico: es lo único
  // que el modelo permitía. La entrada existe para dejar constancia del salto.
  (doc) => doc,

  // 10 → 11: una capa puede DIBUJARSE en vez de venir de un fichero
  // (`mediaType: 'shape'` + `shape`). Nada que convertir: ninguna capa de la
  // v10 podía ser una forma —no existían—, así que todas siguen siendo imagen
  // o vídeo y `normalizeShape` les pone `shape: null`. La entrada existe para
  // dejar constancia del salto.
  (doc) => doc,

  // 11 → 12: una capa puede ser un TEXTO (`mediaType: 'text'` + `text`), y el
  // documento gana la lista de fuentes que usa (`fonts`).
  //
  // Nada que convertir, por el mismo motivo de siempre: ninguna capa de la v11
  // podía ser un texto y ningún proyecto de la v11 usaba una fuente, así que
  // `normalizeText` deja `text: null` y `normalizeFonts` una lista vacía. La
  // entrada existe para dejar constancia del salto.
  (doc) => doc,

  // 12 → 13: una capa puede ser una CÁMARA en directo (`mediaType: 'camera'` +
  // `camera`). Nada que convertir: ninguna capa de la v12 podía serlo, así que
  // `normalizeCamera` les pone `camera: null`. La entrada existe para dejar
  // constancia del salto.
  (doc) => doc,

  // 13 → 14: bucle de ida y vuelta en los vídeos (`pingPong`). Nada que
  // convertir: todo vídeo de la v13 hacía el bucle de siempre, que es lo que
  // deja la normalización (`pingPong: false`).
  (doc) => doc,

  // 14 → 15: randomizer por efecto (`random`). Nada que convertir: ningún
  // efecto de la v14 lo tenía, y la normalización les pone `random: null`.
  (doc) => doc,

  // 15 → 16: tramo de cada nodo en la canción (`span`). Nada que convertir:
  // todo nodo de la v15 existía la canción entera, que es `span: null`.
  (doc) => doc,

  // 16 → 17: keyframes en los mandos numéricos (`keys`). Nada que convertir:
  // ningún mando de la v16 estaba animado, y sin `keys` la base manda igual.
  (doc) => doc,

  // 17 → 18: LFO dibujado a mano (onda `custom` y `points`). Nada que
  // convertir: ningún LFO de la v17 lo era.
  (doc) => doc,

  // 18 → 19: capas de TRAZADO (forma `path` con `points`). Nada que convertir:
  // ninguna forma de la v18 lo era.
  (doc) => doc,

  // 19 → 20: ajustes del mapa de profundidad por capa (`depth`). Nada que
  // convertir: ninguna capa de la v19 los tenía, y `null` es el mapa tal cual.
  (doc) => doc,
]

/**
 * Completa la curva de un LFO dibujado: puntos dentro de 0..1, ordenados, sin
 * dos en la misma fase. Con menos de dos no hay curva que dibujar.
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
 * Completa el randomizer de un efecto, venga como venga.
 *
 * Cualquier cosa que no sea un objeto con sentido se queda en `null` (apagado)
 * en vez de inventarse un azar que el usuario no pidió. Los números se acotan:
 * una división de 0 dejaría el ciclo en `Infinity` y el mando en `NaN`.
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
 * Migración 5 → 6: `node.opacity` (0..1) → `node.transform.opacity` (0..100).
 *
 * El campo viejo se BORRA. Dejarlo habría sido más suave, pero entonces habría
 * dos sitios donde vive la opacidad y el día que uno de los dos se editara sin
 * el otro, el proyecto se vería distinto según por dónde se mirara.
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

/** Da la vuelta a la cadena de efectos de cada nodo, a cualquier profundidad. */
function reverseChains(nodes: AnyDoc[]): AnyDoc[] {
  return nodes.map((node) => {
    const next: AnyDoc = { ...node, effects: [...((node.effects ?? []) as AnyDoc[])].reverse() }
    if (node.kind === 'group') {
      next.children = reverseChains((node.children ?? []) as AnyDoc[])
    }
    return next
  })
}

/** Canal de `transform` al que va cada efecto de transformación de la v2. */
const V2_TRANSFORM_CHANNEL: Record<string, { channel: string; param: string }> = {
  scale: { channel: 'scale', param: 'scale' },
  rotate: { channel: 'rotation', param: 'angle' },
  posX: { channel: 'x', param: 'offset' },
  posY: { channel: 'y', param: 'offset' },
}

/** Valor neutro de cada canal, congelado en el momento de esta migración. */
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
 * Migración 2 → 3: saca los efectos de transformación de la cadena y los deja
 * como la colocación del nodo.
 *
 * Un detalle que importa: en la v2 se podían apilar VARIOS efectos del mismo
 * canal (dos escalas, cada una siguiendo una banda distinta), y se acumulaban
 * multiplicando o sumando. La v3 tiene un solo canal, así que:
 *
 *  - los valores estáticos se componen igual que antes (escala multiplica,
 *    rotación y posición suman), de modo que el encuadre queda IDÉNTICO;
 *  - de las modulaciones solo puede sobrevivir una, y se queda la del efecto
 *    con más sensibilidad, que es el que de verdad se notaba.
 *
 * Es la única pérdida de información de toda la cadena de migraciones y solo
 * afecta a un montaje raro (dos escalas audio-reactivas en la misma capa); se
 * avisa por consola en vez de hacerlo en silencio.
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
    // Sensibilidad de la modulación que ya se quedó en cada canal, para saber
    // si la siguiente la supera.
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
      // Escala multiplica; rotación y posición suman. Es exactamente lo que
      // hacía el motor al acumularlos, así que el resultado no se mueve.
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

/** Migración 0 → 1: rellenar los campos que no existían. */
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

/** Aplica `fn` a todos los efectos del árbol, a cualquier profundidad. */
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
 * Un efecto de la v1 al esquema multi-parámetro de la v2.
 *
 * Los mandos que la v2 añadió (los cortes del glitch, la dirección del RGB, el
 * radio del retorcer…) NO se escriben aquí: el store los completa al cargar con
 * el valor por defecto del registro, que se eligió a propósito para que sea
 * exactamente lo que hacía la v1. Así un proyecto antiguo se ve igual.
 */
function v1EffectToV2(effect: AnyDoc): AnyDoc {
  // Ya migrado (o escrito por una build nueva): no tocar.
  if (effect.params && typeof effect.params === 'object') return effect

  const v1 = effect as unknown as V1Effect
  // Un tipo desconocido no tiene clave conocida. Se guarda bajo 'value' para no
  // perder el ajuste: el efecto es inerte igualmente, pero si algún día vuelve
  // a existir, el dato sigue ahí.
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

/** ¿Tiene esto pinta de documento de proyecto? */
function looksLikeDoc(raw: unknown): raw is AnyDoc {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    Array.isArray((raw as AnyDoc).layers)
  )
}

/**
 * Sube un documento guardado a la versión actual.
 *
 * Devuelve `null` si no es un documento reconocible (fichero corrupto, JSON de
 * otra aplicación) — mejor abrir un proyecto vacío que reventar al arrancar.
 *
 * Un documento de una versión MÁS NUEVA que esta build se devuelve tal cual: no
 * se sabe migrar hacia atrás, pero tirarlo sería peor. Los campos que sobren se
 * ignoran solos y los que falten los rellena `normalizeNodes`.
 */
export function migrateDoc<T>(raw: unknown): T | null {
  if (!looksLikeDoc(raw)) return null

  const version = typeof raw.version === 'number' ? raw.version : 0
  let doc: AnyDoc = raw

  for (let v = version; v < DOC_VERSION; v++) {
    const step = MIGRATIONS[v]
    // Hueco en la cadena: no debería pasar nunca, pero abortar a medias dejaría
    // un documento en un estado que nadie sabe leer.
    if (!step) return null
    doc = step(doc)
  }

  return {
    ...doc,
    layers: normalizeNodes((doc.layers ?? []) as LayerNode[]),
    tempo: normalizeTempo(doc.tempo),
    lfos: normalizeLfos(doc.lfos),
    fonts: normalizeFonts(doc.fonts),
    // Un proyecto anterior a la v9 no lo trae: activado, como los nuevos.
    autoGain: doc.autoGain !== false,
    version: Math.max(version, DOC_VERSION),
  } as T
}

/**
 * Sube una CADENA de efectos suelta (un preset guardado, la salida del dado)
 * desde la v1. Los presets viven en localStorage aparte del documento, así que
 * necesitan el mismo tratamiento o dejarían de aplicarse al actualizar.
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
