import { EFFECTS, EFFECT_MAP } from './registry'
import { defaultParamState } from './types'
import {
  DEFAULT_SHAPE,
  DEFAULT_TRANSFORM,
  type Band,
  type EffectRandom,
  type LayerTransform,
  type ParamState,
  type Shape,
} from '../store/tree'
import { TRANSFORM_PARAM_MAP } from '../store/transform'

/**
 * Generador de cadenas al azar (el "dado").
 *
 * No sortea entre todos los efectos por igual: eso da churros la mayoría de las
 * veces. Sortea con una receta — algo que se mueva, algo que ensucie la imagen
 * y, a veces, estela — y con bandas del ecualizador que corresponden a partes
 * reales de una mezcla, no rangos arbitrarios.
 */

/** La cadena que devuelve el dado; el store le pone los ids. */
export interface EffectSpec {
  type: string
  params: Record<string, ParamState>
  /** El randomizer del efecto, si el preset lo guardó encendido. */
  random?: EffectRandom | null
}

/**
 * Canales de colocación entre los que sortea el movimiento.
 *
 * Ya no son efectos: el dado devuelve APARTE la transformación, porque mover
 * una capa dejó de ser algo que se añade a la cadena.
 */
const MOVIMIENTO: (keyof LayerTransform)[] = ['scale', 'rotation', 'x', 'y']
const TEXTURA = [
  'pixelate',
  'blur',
  'glitch',
  'noise',
  'rgbSplit',
  'twist',
  'zoomBlur',
  'dot',
  'edges',
  'threshold',
  'contrast',
  'saturation',
]

/** Rangos que se corresponden con partes reales de una mezcla. */
const BANDAS: Band[] = [
  { low: 20, high: 160 }, // bombo
  { low: 60, high: 250 }, // graves
  { low: 250, high: 900 }, // cuerpo
  { low: 800, high: 4000 }, // voces
  { low: 4000, high: 12000 }, // aire, charles
]

const alAzar = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const entre = (a: number, b: number) => a + Math.random() * (b - a)
const aVeces = (probabilidad: number) => Math.random() < probabilidad

function shapeAlAzar(): Shape {
  const disparo = aVeces(0.4)
  return {
    ...DEFAULT_SHAPE,
    mode: disparo ? 'trigger' : 'follow',
    gain: entre(1, 6),
    attack: disparo ? DEFAULT_SHAPE.attack : Math.round(entre(5, 120)),
    release: Math.round(entre(90, 600)),
    curve: entre(1, 2.6),
    threshold: disparo ? entre(0, 0.35) : entre(0, 0.2),
  }
}

function specDe(type: string): EffectSpec {
  const def = EFFECT_MAP[type]!
  const params: Record<string, ParamState> = {}

  // Cada mando se sortea por separado, y cada uno con SU banda: eso es lo que
  // produce cadenas que antes no existían — el desplazamiento de un glitch
  // siguiendo al bombo mientras sus cortes siguen a los charles.
  for (const [i, p] of def.params.entries()) {
    // Lo que no es un número no se sortea: una rampa de colores al azar es
    // barro, y un carácter al azar no significa nada. Entran con lo que declara
    // el registro, que es lo que el efecto considera su punto de partida.
    // Una elección DISCRETA tampoco: sortearle una reacción al audio la haría
    // saltar de un caso a otro con el bombo, que es un fallo y no un mando.
    if (
      p.control === 'ramp' ||
      p.control === 'text' ||
      p.control === 'font' ||
      p.control === 'options'
    ) {
      params[p.key] = defaultParamState(p)
      continue
    }
    // El valor estático se queda cerca del neutro del efecto: lo que tiene que
    // llamar la atención es la reacción al audio, no el punto de partida.
    const recorrido = p.max - p.min
    const base = Math.min(
      p.max,
      Math.max(p.min, p.default + (Math.random() - 0.5) * recorrido * 0.12),
    )
    // El primer mando es el "principal" y se lleva la reacción fuerte; los
    // secundarios se mueven menos, o el resultado es ruido sin forma.
    const principal = i === 0
    params[p.key] = {
      kind: 'number',
      base: Number(base.toFixed(3)),
      mod: {
        kind: 'audio',
        amount: principal
          ? Math.round(entre(40, 220))
          : aVeces(0.5)
            ? Math.round(entre(15, 80))
            : 0,
        band: alAzar(BANDAS),
        shape: shapeAlAzar(),
      },
    }
  }

  return { type, params }
}

/** Lo que produce el dado: una cadena de efectos Y una colocación. */
export interface RandomRoll {
  effects: EffectSpec[]
  transform: LayerTransform
}

/**
 * Una tirada completa: la capa se mueve por un canal y se ensucia con 1–3
 * efectos, con pinta de haber sido elegidos a mano.
 */
export function randomChain(): RandomRoll {
  const tipos: string[] = [alAzar(TEXTURA)]

  if (aVeces(0.45)) {
    // La estela va SIEMPRE acompañada de su transformación: sola es un borrón.
    tipos.push('trail')
    if (aVeces(0.7)) tipos.push(aVeces(0.5) ? 'trailZoom' : 'trailSpin')
  } else if (aVeces(0.5)) {
    tipos.push(alAzar(TEXTURA.filter((t) => t !== tipos[0])))
  }

  // El movimiento va por la colocación del nodo, no por la cadena. Se mueve UN
  // canal: moverlos todos a la vez sale mareado, no interesante.
  const transform = DEFAULT_TRANSFORM()
  const canal = alAzar(MOVIMIENTO)
  const def = TRANSFORM_PARAM_MAP[canal]
  const recorrido = def.max - def.min
  transform[canal] = {
    kind: 'number',
    base: Number(
      Math.min(
        def.max,
        Math.max(def.min, def.default + (Math.random() - 0.5) * recorrido * 0.12),
      ).toFixed(3),
    ),
    mod: {
      kind: 'audio',
      amount: Math.round(entre(30, 160)),
      band: alAzar(BANDAS),
      shape: shapeAlAzar(),
    },
  }

  return {
    effects: tipos.filter((t) => EFFECTS.some((e) => e.type === t)).map(specDe),
    transform,
  }
}
