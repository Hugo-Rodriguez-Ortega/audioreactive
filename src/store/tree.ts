/**
 * Árbol de capas y grupos.
 *
 * Un grupo es una capa que en vez de imagen tiene hijos: se compone aparte y
 * sus efectos se aplican al resultado ya mezclado, no a cada hijo por separado.
 * El orden del array es el de la pila: el índice 0 se dibuja ARRIBA del todo.
 *
 * Aquí solo viven los tipos y las operaciones PURAS sobre el árbol; el store
 * las usa para construir cada nuevo estado sin mutar el anterior.
 */

import type { DepthAdjust } from './depthAdjust'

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

/**
 * De dónde sale la modulación de un parámetro.
 *
 * Unión discriminada: el mando no sabe de dónde le llega la señal, solo cuánto
 * le afecta. Aguas abajo el camino es el mismo para todas — `modulate(base,
 * señal, amount, min, max)` —, así que añadir una fuente no toca ni los efectos
 * ni el exportador. La Fase 3 mete aquí `{ kind: 'keyframes' }` por el mismo
 * hueco, sin volver a migrar el documento.
 *
 * Se guarda SOLO la fuente activa: cambiar de sonido a LFO se lleva por delante
 * la banda y la respuesta. Es a propósito, y es la misma regla que con la
 * opacidad — dos sitios donde vive lo mismo acaban discrepando, y el día que se
 * editara uno sin el otro el proyecto se vería distinto según por dónde se
 * mirase. El panel recuerda lo anterior mientras dura la sesión.
 */
export type Modulation = AudioModulation | LfoModulation

export interface AudioModulation {
  kind: 'audio'
  /** Sensibilidad en % del recorrido del parámetro (0 = estático). */
  amount: number
  /** Rango del ecualizador propio de ESTE parámetro. */
  band: Band
  /** Moldeado de la señal antes de aplicarla. */
  shape: Shape
}

/**
 * El mando va enganchado a uno de los LFOs del proyecto.
 *
 * Guarda una REFERENCIA, no una copia de los ajustes: es lo que hace que dos
 * capas enganchadas al mismo LFO respiren en fase y que cambiar la división en
 * un sitio las mueva a las dos. Con un LFO dentro de cada mando habría que
 * repetir los mismos números en cada uno y aun así derivarían por su cuenta.
 */
export interface LfoModulation {
  kind: 'lfo'
  /** Sensibilidad en % del recorrido, exactamente igual que con el sonido. */
  amount: number
  /** A qué LFO de `doc.lfos` se engancha. Si no existe, la señal es 0. */
  lfoId: string
}

export const DEFAULT_MODULATION = (amount: number): AudioModulation => ({
  kind: 'audio',
  amount,
  band: { low: 20, high: 20000 },
  shape: { ...DEFAULT_SHAPE },
})

/**
 * Formas de onda del LFO.
 *
 * `random` es un *sample & hold*: un valor al azar por ciclo, sostenido hasta
 * el siguiente. No se sortea con `Math.random()` sino a partir del id del LFO y
 * del número de ciclo, como la semilla del granulado: si no, el mismo proyecto
 * se vería distinto en cada carga y no habría test visual que valiera.
 *
 * `drift` es ESE MISMO ruido interpolado en vez de sostenido: la diferencia
 * entre un mando que pega tirones al compás y uno que deambula. Comparten
 * semilla a propósito, así que cambiar de una a otra conserva por dónde va el
 * movimiento y solo cambia cómo llega.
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
 * Un oscilador del proyecto: mueve mandos sin que suene nada.
 *
 * La velocidad se dice en COMPASES por ciclo (`division`), no en segundos: 1 es
 * un compás entero, 0.25 un cuarto de compás. Así el movimiento va al ritmo de
 * la canción y duplicarlo es moverse un escalón en la lista, que es la forma en
 * que se piensa esto cuando se está montando algo con música.
 *
 * `sync: false` lo suelta del tempo y pasa a mandar `hz` — para derivas muy
 * lentas o para temas sin pulso, donde cuantizar no significa nada.
 */
export interface Lfo {
  id: string
  name: string
  wave: LfoWave
  sync: boolean
  /** Compases por ciclo. Solo con `sync: true`. */
  division: number
  /** Ciclos por segundo. Solo con `sync: false`. */
  hz: number
  /** Desfase dentro del ciclo, en % (0..100): dos LFOs iguales, desplazados. */
  phase: number
  /**
   * La curva DIBUJADA A MANO (onda `custom`, 2026-09-19): puntos (fase, valor)
   * de 0 a 1, ordenados por fase. Es periódica: tras el último punto se vuelve
   * al primero del ciclo siguiente. Sin la onda `custom`, se ignora (y se
   * conserva, por si se vuelve a ella).
   */
  points?: LfoPoint[]
  /**
   * Bipolar: la señal va de −1 a 1 y el valor del mando oscila A LOS DOS LADOS
   * de su base. Unipolar (por defecto) va de 0 a 1 y solo empuja hacia un lado,
   * igual que la señal del sonido.
   *
   * No es un adorno: un balanceo de −5° a +5° es imposible de expresar con una
   * señal unipolar, y es de los movimientos más habituales.
   */
  bipolar: boolean
}

/** Un punto de la curva dibujada: en la fase `x` del ciclo, vale `y` (los dos de 0 a 1). */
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
 * El pulso de la canción. Lo propone el detector al cargar el audio y se puede
 * escribir a mano encima: ningún detector acierta siempre, y un LFO colgado de
 * un número que no puedes corregir es peor que no tenerlo.
 *
 * Se guarda en el documento (y no se recalcula al vuelo) por dos razones: el
 * render offline tiene que dar EXACTAMENTE lo mismo que la vista previa, y un
 * proyecto guardado no puede verse distinto mañana porque el detector haya
 * cambiado de opinión.
 */
export interface Tempo {
  bpm: number
  /** Segundos hasta el primer pulso: dónde cae "el 1". */
  offset: number
  /** Pulsos por compás. 4 = 4/4. */
  beatsPerBar: number
  /** Lo puso el detector y nadie lo ha tocado (para poder volver a proponerlo). */
  detected: boolean
}

export const DEFAULT_TEMPO = (): Tempo => ({
  bpm: 120,
  offset: 0,
  beatsPerBar: 4,
  detected: false,
})

/**
 * Estado de UN mando NUMÉRICO: su valor estático y cómo lo modula el audio.
 *
 * Cada parámetro lleva su propia modulación, no una por efecto: eso es lo que
 * permite que el desplazamiento de un glitch siga al bombo mientras su número
 * de cortes sigue a los charles.
 */
export interface NumberParam {
  kind: 'number'
  base: number
  mod: Modulation
  /**
   * Keyframes de la base (punto 9 del plan). Si hay, mandan sobre `base`, que
   * se queda como el valor de cuando no estaba animado. Ver `store/keyframes`.
   */
  keys?: Keyframe[]
}

/** Un keyframe: en el segundo `t` de la canción, el mando vale `v`. */
export interface Keyframe {
  t: number
  v: number
  /** Cómo va hacia el SIGUIENTE: recta, suave o se queda hasta él. */
  ease: 'linear' | 'smooth' | 'hold'
}

/** Una parada de una rampa de color: dónde cae (0..1) y de qué color es. */
export interface RampStop {
  at: number
  /** Empaquetado `0xRRGGBB`, igual que un mando de color. */
  color: number
}

/**
 * Estado de un mando de RAMPA: una lista de paradas ordenada, con dos como
 * mínimo. Es el primer parámetro que no es un número.
 *
 * **No tiene modulación, y es una decisión, no un olvido.** Qué significa que
 * un COLOR siga al bombo no tiene una respuesta buena: interpolar hacia dónde,
 * desde cuál. Lo que sí se modula es todo lo que rodea a la rampa —la mezcla,
 * el desplazamiento, el contraste— y eso son mandos numéricos normales, que ya
 * sabemos modular desde la Fase 1. Así que "modular un degradado" no necesitó
 * nada nuevo en el modelo: se hace con números, como siempre.
 */
export interface RampParam {
  kind: 'ramp'
  stops: RampStop[]
}

/**
 * Estado de un mando de TEXTO. Tampoco se modula: es lo que hace falta para
 * que las Bolas puedan sellar un carácter en vez de una esfera.
 */
export interface TextParam {
  kind: 'text'
  value: string
}

/**
 * Estado de un mando, sea del tipo que sea.
 *
 * Es una unión DISCRIMINADA, igual que `Modulation`, y por el mismo motivo: el
 * día que haga falta un cuarto tipo (una curva dibujada para el editor visual
 * de LFO) entra por aquí sin volver a migrar el documento. Hasta la v9 esto era
 * `{ base, mod }` a secas y todo lo que no fuera un número —una rampa de
 * colores, un carácter— no tenía dónde vivir.
 *
 * El truco de la Fase 1 (un color como `0xRRGGBB`, o sea un número disfrazado)
 * llegaba hasta donde llegaba: sirve para UN color, no para una lista de ellos
 * ni para un texto.
 */
export type ParamState = NumberParam | RampParam | TextParam

/** Estrecha a los mandos que el motor sabe modular. */
export const isNumberParam = (p: ParamState): p is NumberParam => p.kind === 'number'

/** Blanco y negro: la rampa que reproduce la imagen en escala de grises. */
export const DEFAULT_RAMP = (): RampStop[] => [
  { at: 0, color: 0x000000 },
  { at: 1, color: 0xffffff },
]

/**
 * Deja una lista de paradas utilizable: ordenada, recortada a 0..1 y con dos
 * como mínimo.
 *
 * Lo hace el modelo y no cada consumidor porque una rampa con una sola parada
 * (o desordenada) no es un caso raro que haya que tolerar: es una división por
 * cero esperando en el interpolador, y aparecería en cuanto alguien borrara la
 * penúltima o arrastrara una parada por encima de otra.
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
  // Con menos de dos no hay entre qué interpolar. Se completa con los extremos
  // que falten, conservando lo que hubiera.
  if (limpio.length === 1) {
    return limpio[0].at < 0.5
      ? [limpio[0], { at: 1, color: 0xffffff }]
      : [{ at: 0, color: 0x000000 }, limpio[0]]
  }
  return DEFAULT_RAMP()
}

/** Un efecto de la cadena (datos; el filtro de PixiJS vive en el motor). */
export interface EffectInstance {
  id: string
  type: string
  enabled: boolean
  /** Estado por clave de parámetro (ver `ParamDef.key` en el registro). */
  params: Record<string, ParamState>
  /** El randomizer del efecto, o `null` si está apagado. */
  random: EffectRandom | null
}

/**
 * Randomizer de un efecto (pedido por Hugo el 2026-09-18).
 *
 * Cada mando numérico del efecto recibe su PROPIO valor al azar en cada ciclo,
 * sumado encima de lo que ya haga con el sonido o con su LFO. Va en el efecto
 * y no en cada mando porque la intención es «que este efecto no se repita»,
 * no configurar el azar mando a mando.
 *
 * No hay nada sorteado guardado: el azar sale de un hash del id del efecto, la
 * clave del mando y el número de ciclo (el mismo que el LFO `random`), así que
 * cada vez que pasas por el mismo compás sale lo mismo, y el export coincide
 * con la vista previa.
 */
export interface EffectRandom {
  /** Cada cuántos compases cambia. */
  division: number
  /** Cuánto se aparta, en % del recorrido de cada mando, a los dos lados. */
  amount: number
  /** Desliza de un valor al siguiente en vez de saltar. */
  smooth: boolean
}

export const DEFAULT_EFFECT_RANDOM = (): EffectRandom => ({ division: 1, amount: 25, smooth: false })

/** Un canal de transformación quieto en su valor neutro. */
const still = (base: number): NumberParam => ({
  kind: 'number',
  base,
  mod: DEFAULT_MODULATION(0),
})

/**
 * Transformación neutra: el nodo centrado, a tamaño natural, sin girar y sin
 * reaccionar al audio. Es con lo que nace una capa.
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

/** Copia profunda de una transformación (para duplicar o pegar nodos). */
export const cloneTransform = (t: LayerTransform): LayerTransform => {
  const copy = cloneParams(t as unknown as Record<string, ParamState>)
  return copy as unknown as LayerTransform
}

/** Copia profunda de UN mando, del tipo que sea. */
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
 * Copia profunda de una modulación. Cada fuente tiene lo suyo dentro: la del
 * sonido lleva objetos anidados (banda y respuesta) que hay que clonar aparte,
 * la del LFO es plana porque solo guarda a quién apunta.
 */
export const cloneModulation = (mod: Modulation): Modulation =>
  mod.kind === 'lfo'
    ? { ...mod }
    : { ...mod, band: { ...mod.band }, shape: { ...mod.shape } }

/** Copia profunda de los parámetros: nada compartido entre dos efectos. */
export const cloneParams = (
  params: Record<string, ParamState> | undefined | null,
): Record<string, ParamState> =>
  Object.fromEntries(
    Object.entries(params ?? {}).map(([key, p]) => [key, cloneParam(p)]),
  )

export const BLEND_MODES = ['normal', 'add', 'screen', 'multiply', 'overlay'] as const
export type BlendMode = (typeof BLEND_MODES)[number]

/** Qué del nodo-máscara decide lo que se ve: su transparencia o su brillo. */
export const MASK_MODES = ['alpha', 'luma'] as const
export type MaskMode = (typeof MASK_MODES)[number]

/**
 * Colocación del nodo en la mesa: SU sitio, no un efecto.
 *
 * Antes esto vivía como cuatro efectos ('scale', 'rotate', 'posX', 'posY'), lo
 * que obligaba a añadir un efecto solo para mover una capa — y encima mentía,
 * porque en la lista de efectos el orden importa y estos cuatro se acumulaban
 * de forma conmutativa: daba igual dónde los pusieras.
 *
 * Cada canal es un `NumberParam`, así que sigue siendo audio-reactivo con toda
 * la potencia de antes (banda propia y respuesta propia por canal); lo que
 * cambia es que ahora existe SIEMPRE, con su valor estático, sin añadir nada.
 *
 * Se tipan como `NumberParam` y no como `ParamState` a propósito: una posición
 * o una opacidad no van a ser nunca una rampa de colores ni un texto, y
 * declararlo aquí evita que todo el motor tenga que comprobar el tipo de algo
 * que solo puede ser un número.
 */
export interface LayerTransform {
  scale: NumberParam // multiplicador uniforme; 1 = tamaño natural
  rotation: NumberParam // grados
  x: NumberParam // % del ancho de la mesa
  y: NumberParam // % del alto
  /**
   * Estirar/aplastar por eje, MULTIPLICANDO a la escala uniforme.
   *
   * Se guardan aparte de `scale` en vez de partirla en dos a propósito: el
   * gesto más común con diferencia es "que la capa palpite con el bombo", y
   * con dos canales eso obligaría a configurar la misma reacción dos veces.
   * Así lo común sigue siendo un solo mando y el aplastado queda disponible.
   */
  stretchX: NumberParam
  stretchY: NumberParam
  /**
   * Opacidad, en PORCENTAJE (0..100), no en 0..1.
   *
   * Era una propiedad suelta del nodo con su deslizador en el panel de capas, y
   * ahí era lo ÚNICO de la colocación que no podía reaccionar al audio: no se
   * podía hacer que una capa parpadeara con el bombo sin inventarse un efecto.
   * Al bajarla aquí gana banda y respuesta propias como cualquier otro canal.
   *
   * Va en % —y no en 0..1 como se guardaba antes— porque los controles de un
   * canal son los mismos que los de un mando de efecto y no saben de unidades:
   * un recorrido 0..100 se lee solo, uno 0..1 obligaría a explicar el número.
   */
  opacity: NumberParam
}

interface NodeBase {
  id: string
  name: string
  visible: boolean
  blend: BlendMode
  /** Dónde y cómo se coloca. Nunca es `undefined` tras migrar. */
  transform: LayerTransform
  effects: EffectInstance[]
  /**
   * Si no es `null`, este nodo NO se dibuja: recorta al que tiene justo debajo
   * en su mismo nivel (que puede ser un grupo entero).
   */
  maskMode: MaskMode | null
  maskInvert: boolean
  /**
   * Cuándo existe en la canción, o `null` para toda ella (punto 8 del plan,
   * 2026-09-19). Fuera de su tramo el nodo no se dibuja: así una capa aparece o
   * desaparece en un punto concreto del tema y los cortes secos son solo eso.
   * En un grupo corta a todo lo que tiene dentro.
   */
  span: NodeSpan | null
}

/**
 * Tramo de la canción en que existe un nodo, en SEGUNDOS de canción.
 *
 * En segundos y no en compases, a diferencia del sub-bucle del vídeo: un corte
 * se coloca donde pasa algo en el tema, que no tiene por qué caer en el
 * compás, y si se cambia el BPM el corte no debe moverse de ese sitio. Al
 * arrastrarlo en la línea de tiempo se ajusta al pulso (con ⌥, libre).
 */
export interface NodeSpan {
  start: number
  end: number
}

/**
 * Tramo del vídeo que se repite: un bucle DENTRO del bucle del audio.
 *
 * El vídeo nunca ha tenido reloj propio: su posición es una función del tiempo
 * de la canción (`positiveMod(tiempo − inicio, duración)`), y eso es lo que hace
 * que caiga igual en cada pasada y que el export coincida con la preview. Esto
 * no cambia la idea, solo el rango: en vez del clip entero, se repite el tramo.
 *
 * Como el origen sigue siendo el arranque del bucle del audio, cuando el bucle
 * padre vuelve al principio el tramo también — que es justo el anidamiento que
 * se busca.
 */
export interface VideoClip {
  /** Segundo del vídeo donde empieza el tramo. */
  start: number
  /**
   * Longitud del tramo, en la unidad de `unit`.
   *
   * En COMPASES es donde esto se vuelve útil de verdad: «repite estos 2
   * compases» queda clavado al beat sin ajustar milésimas, y sigue cuadrando si
   * después se corrige el BPM. En segundos, para material que no va a tempo.
   */
  length: number
  unit: 'seconds' | 'bars'
}

export const DEFAULT_CLIP = (): VideoClip => ({ start: 0, length: 2, unit: 'bars' })

/** Las primitivas que sabe dibujar una capa de forma. */
export const SHAPE_KINDS = ['rect', 'ellipse', 'polygon', 'star', 'path'] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

/**
 * Una capa que se DIBUJA en vez de venir de un fichero.
 *
 * Es la primera de su clase, y la diferencia con un efecto conviene tenerla
 * clara: un efecto transforma píxeles que ya existen, esto los CREA. Por eso no
 * es una entrada más del registro de efectos sino un tipo de capa.
 *
 * Sus mandos son `ParamState` como cualquier otro, así que heredan gratis todo
 * lo montado desde la Fase 1: sensibilidad, banda, respuesta, LFO y compás. Un
 * círculo que late con el bombo no cuesta nada nuevo una vez que la capa existe.
 */
export interface ShapeState {
  kind: ShapeKind
  /** Por clave de `ParamDef` del registro de formas (`src/shapes/`). */
  params: Record<string, ParamState>
  /**
   * Los puntos de un TRAZADO (`kind: 'path'`), marcados con la pluma. En % del
   * lado corto de la mesa, con el centro de la capa en el origen: la colocación
   * del nodo los mueve, gira y escala como a cualquier forma.
   */
  points?: PathPoint[]
}

/** Un punto de un trazado. */
export interface PathPoint {
  x: number
  y: number
}

/**
 * Una fuente que el proyecto usa.
 *
 * Vive en el DOCUMENTO y no en una lista global de la aplicación, y esa es la
 * decisión que hace que un proyecto sea portátil: la capa apunta a un id de esta
 * lista, y la lista dice si la fuente viaja dentro del proyecto o la trae el
 * programa. Con una lista global, mandarle el proyecto a otro se vería con otra
 * letra —o con ninguna— según lo que esa máquina tuviera instalado.
 */
export interface ProjectFont {
  /** Id dentro del proyecto. Es lo que apunta la capa. */
  id: string
  /** Cómo se llama para quien la usa: «Inter», «Helvetica Neue». */
  label: string
  /** Rango del eje de peso, tal como lo quiere `FontFace`: '100 900'. */
  weight: string
  /**
   * Sus bytes están guardados en el proyecto (IndexedDB, y dentro del
   * `.arproj`). Es lo que se hace con cualquier fuente que venga de fuera —del
   * sistema o de un fichero—, y lo que garantiza que el proyecto se vea igual en
   * otra máquina y que el export sea reproducible.
   *
   * Las de fábrica van a `false`: no hay que copiarlas a ningún sitio porque
   * viajan dentro de la propia aplicación.
   */
  embedded: boolean
  /** Cuál de las de fábrica es. Solo cuando `embedded` es `false`. */
  bundledId?: string
}

/**
 * Una capa de TEXTO: se dibuja, como una forma, pero con una tipografía.
 *
 * Sus mandos son `ParamState` como los de todo lo demás, así que el tamaño, el
 * grosor, el interletraje o el grosor del contorno reaccionan al sonido y a los
 * LFOs sin escribir nada específico. El contenido es un mando de texto
 * (`TextParam`), que ya existía desde la v10.
 *
 * La fuente NO es un mando, es una referencia a un recurso del proyecto — como
 * la imagen de una capa de foto. Por eso vive aquí y no en `params`: un mando se
 * modula y se copia con la capa, y una fuente ni se modula ni se duplica, se
 * comparte.
 */
export interface TextState {
  /** A qué entrada de `doc.fonts` apunta. */
  fontId: string
  /** Por clave de `ParamDef` del registro de texto (`src/text/`). */
  params: Record<string, ParamState>
}

/**
 * Una capa de CÁMARA: qué cámara y si se ve en espejo.
 *
 * Va en su propio campo, y no en `imageUrl`/`imageName`, porque no hay fichero:
 * al abrir un proyecto, las capas sin fichero guardado se quedan con esos dos
 * campos a `null`, y la cámara perdería su nombre.
 */
export interface CameraState {
  /** Id del navegador con el que se eligió. Cambia entre ordenadores. */
  deviceId: string
  /** Nombre de la cámara («Cámara del MacBook Pro»): con él se reencuentra si el id cambió. */
  label: string
  /** Verse como en un espejo, igual que en FaceTime. */
  mirror: boolean
}

export interface Layer extends NodeBase {
  kind: 'layer'
  imageUrl: string | null
  imageName: string | null
  /**
   * Una capa puede ser una foto, un vídeo, una forma dibujada, un texto o una
   * cámara en directo; el resto funciona igual — colocación, efectos, máscara y
   * fusión no se enteran.
   */
  mediaType: 'image' | 'video' | 'shape' | 'text' | 'camera'
  /** La cámara de la capa, o `null` si no es de cámara. */
  camera: CameraState | null
  /**
   * Los mandos de la forma, o `null` si la capa viene de un fichero.
   *
   * Va en un campo aparte y no dentro de `imageUrl` porque no hay ningún
   * fichero que apuntar: una forma no se carga, se dibuja en cada fotograma con
   * los valores que le toquen.
   */
  shape: ShapeState | null
  /** Los mandos del texto, o `null` si la capa no es de texto. */
  text: TextState | null
  /**
   * Sub-bucle del vídeo. `null` = se repite el clip entero, como siempre.
   *
   * Es `null` y no un tramo que cubra todo el clip a propósito: la duración del
   * vídeo no se conoce hasta que el navegador lee sus metadatos, así que un
   * tramo "completo" habría que inventárselo al crear la capa y corregirlo
   * después. `null` significa "no te metas", que no necesita saber nada.
   */
  clip: VideoClip | null
  /**
   * Bucle de ida y vuelta (A→B→A) en vez de volver de golpe al principio.
   *
   * Pedido por Hugo el 2026-09-18: el corte del bucle normal se nota. Vale para
   * el vídeo entero o para el tramo de `clip`, así que va aparte y no dentro de
   * él. Solo tiene sentido en un vídeo; en el resto de capas se ignora.
   */
  pingPong: boolean
  /**
   * Ajustes del mapa de profundidad, o `null` para el mapa tal como sale del
   * modelo (ver `store/depthAdjust.ts`). Los comparten todos los efectos de
   * profundidad de la capa: son del MAPA, no de cada efecto.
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
 * ¿Se ve alguna capa de cámara? Una capa oculta, o dentro de un grupo oculto, no
 * cuenta: no sale en lo que se exporta.
 *
 * Lo pregunta el panel de exportar: una cámara en directo no se puede rebobinar,
 * así que con una a la vista solo se puede grabar en tiempo real.
 */
export function hasVisibleCamera(nodes: LayerNode[]): boolean {
  return nodes.some(
    (n) => n.visible && (isGroup(n) ? hasVisibleCamera(n.children) : n.mediaType === 'camera'),
  )
}

/**
 * Dónde cae un nodo al soltarlo sobre otro. Dentro de un grupo hay que
 * distinguir arriba de abajo: con imágenes opacas, entrar siempre por arriba
 * tapa lo que ya había y parece que la capa de debajo ha dejado de funcionar.
 */
export type DropPosition = 'before' | 'after' | 'inside-top' | 'inside-bottom'

/** Busca un nodo en cualquier nivel del árbol. */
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
 * Los grupos de los que cuelga un nodo, del más externo al más cercano.
 *
 * Se necesita para traducir un gesto de pantalla en movimiento del nodo: sus
 * padres pueden estar girados o escalados, y entonces arrastrar «a la derecha»
 * no es sumarle a su X. Vacío si el nodo está en la raíz o no existe.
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

/** Devuelve el árbol con el nodo `id` transformado por `fn` (inmutable). */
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
 * Sustituye un nodo por otro EN SU SITIO.
 *
 * Es lo que hace falta para agrupar: no vale insertar el grupo y luego extraer
 * el nodo, porque el extractor borra todas las apariciones de ese id — incluida
 * la copia recién metida dentro del grupo, que se quedaría vacío.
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

/** Saca un nodo del árbol y lo devuelve aparte. */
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
 * Saca VARIOS nodos del árbol de una vez, en orden de documento.
 *
 * Un nodo que cuelga de otro también extraído no se toca por separado: viaja
 * dentro de su padre (extraerlo aparte lo duplicaría). Es la pieza de mover,
 * duplicar o borrar una selección múltiple en bloque.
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

/** Inserta `node` junto a (o dentro de) `targetId`. Sin objetivo, al principio. */
export function insertNode(
  nodes: LayerNode[],
  node: LayerNode,
  targetId: string | null,
  position: DropPosition,
): LayerNode[] {
  return insertNodes(nodes, [node], targetId, position)
}

/**
 * Inserta un BLOQUE de nodos junto a (o dentro de) `targetId`, conservando su
 * orden relativo. Sin objetivo, al principio de la pila.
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
 * Selección "efectiva": los ids dados menos los que cuelgan de otro id dado.
 * Toda operación en bloque (mover, agrupar, duplicar, borrar) trabaja sobre
 * esto: el hijo de un grupo seleccionado viaja con su grupo, no aparte.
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
  return out // en orden de documento (pila de arriba abajo)
}

/**
 * Mete los nodos seleccionados en un grupo nuevo, colocado donde estaba el
 * PRIMERO de ellos (el más alto de la pila). Los seleccionados conservan su
 * orden relativo de documento aunque vinieran de niveles distintos.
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

  // Recoger los nodos en orden de documento y quitarlos del árbol; el hueco
  // del primero se marca con un centinela que luego se sustituye por el grupo.
  const children: LayerNode[] = []
  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const node of list) {
      if (pickedSet.has(node.id)) {
        children.push(node)
        if (node.id === first) out.push(node) // centinela: se reemplaza abajo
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
 * ¿`maybeDescendantId` cuelga de `nodeId`? Mover un grupo dentro de sí mismo
 * (o de un hijo suyo) desgajaría esa rama del árbol para siempre.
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

/** Todas las capas (hojas) del árbol, en orden de pila. */
export function allLayers(nodes: LayerNode[]): Layer[] {
  return nodes.flatMap((node) => (isGroup(node) ? allLayers(node.children) : [node]))
}

/** Todos los nodos del árbol, sin jerarquía (para barridos rápidos). */
/**
 * Huella de la ESTRUCTURA del árbol: todo menos los valores de los mandos.
 *
 * El motor solo necesita reconciliar —crear y destruir contenedores, cargar
 * medios, rehacer cadenas de filtros, recolocar máscaras— cuando cambia la
 * forma del montaje. Mover un deslizador no cambia la forma: cambia un número
 * que `animate` ya lee del store en cada fotograma. Pero como arrastrar produce
 * un `layers` nuevo ~60 veces por segundo, el reconciliado entero se disparaba
 * a esa velocidad, recorriendo el árbol y alocando `Set`s por el camino.
 *
 * **Se construye QUITANDO, no listando.** Enumerar a mano los campos que miran
 * el reconciliado sería correcto hoy y una trampa mañana: el día que un nodo
 * ganara un campo nuevo y a nadie se le ocurriera añadirlo aquí, el motor
 * dejaría de enterarse de ese cambio y el fallo sería invisible —la capa
 * simplemente no se actualizaría— y dificilísimo de atribuir. Quitando
 * `params` y `transform`, cualquier campo futuro entra solo. Como mucho se
 * reconcilia de más, que es el lado bueno del que equivocarse.
 */
// `points` (los de un trazado) tampoco: el motor los lee cada fotograma al
// dibujar la forma, y arrastrar un punto no debe reconciliar el árbol entero.
const SIN_ESTRUCTURA = new Set(['params', 'transform', 'points'])
export function structuralKey(nodes: LayerNode[]): string {
  return JSON.stringify(nodes, (clave, valor) => (SIN_ESTRUCTURA.has(clave) ? 0 : valor))
}

/**
 * Siguiente nombre libre de la serie: «Capa 1», «Capa 2»…
 *
 * Va por el MÁXIMO ya usado y no por la cantidad de nodos: contando, borrar la
 * «Capa 2» de tres y añadir otra daría una segunda «Capa 3», y dos capas con el
 * mismo nombre en el panel es justo lo que un nombre sirve para evitar.
 *
 * Un nombre puesto a mano deja de contar, así que su número vuelve a quedar
 * libre: renombrar la «Capa 3» y añadir otra da otra vez «Capa 3». No es un
 * descuido — lo que un nombre tiene que garantizar es que no haya DOS iguales en
 * el panel, y eso se cumple. Un contador que no reutilizara nunca exigiría
 * guardarlo en el documento, con su campo y su migración, para evitar algo que
 * no molesta a nadie.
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

/** Una fila del panel de capas: el nodo y a qué profundidad se dibuja. */
export interface FlatRow {
  node: LayerNode
  depth: number
}

/** Lista plana con profundidad, para pintar el panel con sangrado. */
export function flatten(nodes: LayerNode[], depth = 0): FlatRow[] {
  return nodes.flatMap((node) => {
    const row: FlatRow = { node, depth }
    if (isGroup(node) && !node.collapsed) return [row, ...flatten(node.children, depth + 1)]
    return [row]
  })
}

/**
 * A qué nodo apunta de verdad soltar DEBAJO de la fila `index`, sabiendo a qué
 * sangría (`level`) ha llegado el cursor.
 *
 * Existe para resolver la única ambigüedad del arrastre en un árbol: soltar
 * después de la ÚLTIMA fila de un grupo. El hueco entre esa fila y la
 * siguiente es un solo punto de la pantalla, pero son varios sitios distintos
 * del árbol — dentro del grupo, dentro del abuelo, o ya en la raíz — y sin
 * poder elegir entre ellos una capa no puede SALIR de su grupo arrastrándola:
 * cualquier destino de esa lista vuelve a caer dentro.
 *
 * Se resuelve con la posición HORIZONTAL, como cualquier árbol con arrastre:
 * la sangría a la que sueltas elige el nivel, y el objetivo pasa a ser el
 * ANCESTRO que vive en ese nivel. Al devolver el ancestro, el panel pinta la
 * guía en su fila —menos sangrada— y el nivel elegido se ve sin dibujar nada
 * más.
 *
 * `level` se recorta al rango posible: no se puede soltar más adentro que la
 * fila de la que se viene, ni más afuera que la fila de debajo (por debajo de
 * ella ya manda ella, no este hueco).
 *
 * Solo actúa hacia ABAJO: soltar ENCIMA de una fila nunca es ambiguo, porque
 * ese punto de inserción es el mismo hueco que el de debajo de la fila
 * anterior, y ahí ya se decide con esta misma cuenta.
 */
export function resolveDropLevel(rows: FlatRow[], index: number, level: number): string {
  const row = rows[index]
  const dentro = row.depth
  // Sin fila debajo, el hueco llega hasta la raíz.
  const fuera = rows[index + 1]?.depth ?? 0
  if (fuera >= dentro) return row.node.id // no hay nada que elegir

  const objetivo = Math.min(dentro, Math.max(fuera, level))
  if (objetivo === dentro) return row.node.id

  // El ancestro a esa profundidad es la última fila anterior que la tiene:
  // `flatten` emite cada grupo justo antes de sus hijos.
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].depth === objetivo) return rows[i].node.id
  }
  return row.node.id
}

/**
 * La última fila de la RAÍZ, que es a lo que apunta soltar en el hueco vacío
 * del final de la lista. Es la salida de emergencia del grupo único: si lo
 * único que hay en la pila es un grupo, sus hijos no tienen ninguna fila
 * hermana sobre la que soltar y sin esto no podrían salir nunca.
 */
export function lastRootId(nodes: LayerNode[]): string | null {
  return nodes.length ? nodes[nodes.length - 1].id : null
}
