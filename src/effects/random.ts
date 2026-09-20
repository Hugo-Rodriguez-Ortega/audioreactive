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
 * Random chain generator (the "dice").
 *
 * It does not draw from every effect equally: that gives rubbish most of the
 * time. It draws to a recipe — something that moves, something that dirties the
 * image and, sometimes, a trail — and with equaliser bands that match real
 * parts of a mix, not arbitrary ranges.
 */

/** The chain the dice returns; the store assigns the ids. */
export interface EffectSpec {
  type: string
  params: Record<string, ParamState>
  /** The effect's randomizer, if the preset saved it switched on. */
  random?: EffectRandom | null
}

/**
 * Placement channels the movement is drawn from.
 *
 * They are no longer effects: the dice returns the transform SEPARATELY,
 * because moving a layer stopped being something you add to the chain.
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

/** Ranges that match real parts of a mix. */
const BANDAS: Band[] = [
  { low: 20, high: 160 }, // kick
  { low: 60, high: 250 }, // low end
  { low: 250, high: 900 }, // body
  { low: 800, high: 4000 }, // vocals
  { low: 4000, high: 12000 }, // air, hats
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

  // Each control is drawn separately, and each with ITS OWN band: that is what
  // produces chains that did not exist before — a glitch's displacement
  // following the kick while its slices follow the hats.
  for (const [i, p] of def.params.entries()) {
    // Anything that is not a number is not drawn: a random colour ramp is mud,
    // and a random character means nothing. They come in with whatever the
    // registry declares, which is what the effect considers its starting point.
    // A DISCRETE choice is not drawn either: giving it an audio reaction would
    // make it jump from one case to another on the kick, which is a bug and not
    // a control.
    if (
      p.control === 'ramp' ||
      p.control === 'text' ||
      p.control === 'font' ||
      p.control === 'options'
    ) {
      params[p.key] = defaultParamState(p)
      continue
    }
    // The static value stays near the effect's neutral: what has to draw the
    // eye is the reaction to the audio, not the starting point.
    const recorrido = p.max - p.min
    const base = Math.min(
      p.max,
      Math.max(p.min, p.default + (Math.random() - 0.5) * recorrido * 0.12),
    )
    // The first control is the "main" one and takes the strong reaction; the
    // secondary ones move less, or the result is shapeless noise.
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

/** What the dice produces: a chain of effects AND a placement. */
export interface RandomRoll {
  effects: EffectSpec[]
  transform: LayerTransform
}

/**
 * A full roll: the layer moves along one channel and gets dirtied with 1–3
 * effects, looking as if they had been picked by hand.
 */
export function randomChain(): RandomRoll {
  const tipos: string[] = [alAzar(TEXTURA)]

  if (aVeces(0.45)) {
    // The trail ALWAYS comes with its transform: on its own it is a smudge.
    tipos.push('trail')
    if (aVeces(0.7)) tipos.push(aVeces(0.5) ? 'trailZoom' : 'trailSpin')
  } else if (aVeces(0.5)) {
    tipos.push(alAzar(TEXTURA.filter((t) => t !== tipos[0])))
  }

  // The movement goes through the node's placement, not the chain. ONE channel
  // moves: moving them all at once comes out dizzying, not interesting.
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
