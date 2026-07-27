import { EFFECT_MAP, EFFECTS } from './meta'
import { DEFAULT_SHAPE, type Band, type Shape } from '../store/useStore'

/**
 * Generador de cadenas al azar (el "dado").
 *
 * No sortea entre los 22 efectos por igual: eso da churros la mayoría de las
 * veces. Sortea con una receta — algo que se mueva, algo que ensucie la imagen
 * y, a veces, estela — y con bandas del ecualizador que corresponden a partes
 * reales de una mezcla, no rangos arbitrarios.
 */

/** La cadena que devuelve el dado; el store le pone los ids. */
export interface EffectSpec {
  type: string
  base: number
  amount: number
  band: Band
  shape: Shape
}

const MOVIMIENTO = ['scale', 'rotate', 'posX', 'posY']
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

function specDe(type: string): EffectSpec {
  const meta = EFFECT_MAP[type]
  // El valor estático se queda cerca del neutro del efecto: lo que tiene que
  // llamar la atención es la reacción al audio, no el punto de partida.
  const recorrido = meta.max - meta.min
  const base = Math.min(
    meta.max,
    Math.max(meta.min, meta.base + (Math.random() - 0.5) * recorrido * 0.12),
  )
  const disparo = aVeces(0.4)
  const shape: Shape = {
    ...DEFAULT_SHAPE,
    mode: disparo ? 'trigger' : 'follow',
    gain: entre(1, 6),
    attack: disparo ? DEFAULT_SHAPE.attack : Math.round(entre(5, 120)),
    release: Math.round(entre(90, 600)),
    curve: entre(1, 2.6),
    threshold: disparo ? entre(0, 0.35) : entre(0, 0.2),
  }
  return {
    type,
    base: Number(base.toFixed(3)),
    amount: Math.round(entre(40, 220)),
    band: alAzar(BANDAS),
    shape,
  }
}

/** Una cadena completa: 2–4 efectos con pinta de haber sido elegidos a mano. */
export function randomChain(): EffectSpec[] {
  const tipos: string[] = [alAzar(MOVIMIENTO), alAzar(TEXTURA)]

  if (aVeces(0.45)) {
    // La estela va SIEMPRE acompañada de su transformación: sola es un borrón.
    tipos.push('trail')
    if (aVeces(0.7)) tipos.push(aVeces(0.5) ? 'trailZoom' : 'trailSpin')
  } else if (aVeces(0.5)) {
    tipos.push(alAzar(TEXTURA.filter((t) => t !== tipos[1])))
  }

  return tipos.filter((t) => EFFECTS.some((e) => e.type === t)).map(specDe)
}
