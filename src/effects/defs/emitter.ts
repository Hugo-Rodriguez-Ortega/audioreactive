import { t } from '../../i18n'
import {
  decodeWeights,
  linksParam,
  optionParam,
  param,
  weightsParam,
  type EffectDef,
  type GroupContext,
  type GroupCopy,
  type ParamDef,
  type ParamValues,
} from '../types'

/**
 * Emitter: a group's children come out over and over as particles.
 *
 * Nothing is simulated. A particle is its birth index, and where it is at T
 * comes out of the controls' history (`GroupPast`), so any instant can be drawn
 * without going through the previous ones.
 *
 * Each control reacts to the sound in the way that does not make the particles
 * jump:
 *  - the number, through its integral: a hit is a burst;
 *  - speed and spin, through theirs: a hit pushes everything in flight;
 *  - life, direction, spread, origin, gravity and size variation, as they were
 *    when the particle was BORN;
 *  - size and opacity, as they are at T: the whole cloud pulses.
 */

export const FORMA = { punto: 0, bajar: 1, subir: 2, confeti: 3 } as const

const MAX_LIFE = 12

/** A fixed random number (0..1) per particle and per use. */
export function azar(seed: number, index: number, use: number): number {
  let h = (Math.floor(seed * 1e5) + 1) * 0x9e3779b1
  h = Math.imul(h ^ index, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13) ^ (use * 0x27d4eb2f), 0xc2b2ae35)
  h ^= h >>> 16
  h = Math.imul(h, 0x45d9f3b)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/** Which child a random number falls on, by weight. −1 if none has any. */
export function elegirHijo(weights: readonly number[], r: number): number {
  const total = weights.reduce((a, b) => a + b, 0)
  let left = r * total
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > 0 && left < weights[i]) return i
    left -= weights[i]
  }
  return -1
}

function place(
  values: ParamValues,
  ctx: GroupContext,
  pesos: Record<string, number>,
): GroupCopy[] {
  const { past, songTime: now, seed, width, height, children } = ctx
  const out: GroupCopy[] = []
  const weights = children.map((c) => pesos[c.id] ?? 1)
  if (!weights.some((w) => w > 0)) return out

  const forma = Math.round(values.shape)
  const vertical = forma === FORMA.bajar || forma === FORMA.subir
  const confeti = forma === FORMA.confeti
  const corto = Math.min(width, height)
  // «100» crosses the short side in a second, or the height if they travel it.
  const unidad = (vertical ? height : corto) / 100
  const recorrido = past.integral('speed', now)
  const giro = past.integral('spin', now)
  // From the history too: the live value depends on how this instant was reached.
  const tamano = past.at('size', now) / 100
  const opacidad = past.at('opacity', now) / 100

  // Newest first: births are sorted, so it stops at the first one too old.
  for (let i = past.events.length - 1; i >= 0; i--) {
    const born = past.events[i]
    if (born > now) continue
    const age = now - born
    if (age >= MAX_LIFE) break
    const life = past.at('life', born)
    if (age >= life) continue

    const r = (use: number) => azar(seed, i, use)
    const child = elegirHijo(weights, r(0))
    const scale = tamano * (1 - (past.at('sizeVar', born) / 100) * r(1))
    const fin = age / life
    const alpha =
      opacidad * Math.min(1, age / 0.1) * Math.min(1, (1 - fin) / 0.2)
    if (scale <= 0 || alpha <= 0) continue

    const spread = past.at('spread', born) / 100
    let x = (past.at('x', born) / 100) * width
    let y = (past.at('y', born) / 100) * height
    // 0° is up, clockwise, like the stage's rotation.
    let angle = past.at('direction', born)
    if (vertical) {
      const signo = forma === FORMA.bajar ? 1 : -1
      if (signo > 0) angle += 180
      x += (r(2) - 0.5) * spread * width
      // Born just outside the edge, with the size it had then.
      y -= signo * (height / 2 + (children[child].radius * past.at('size', born)) / 100)
    } else {
      angle += (r(2) - 0.5) * spread * (confeti ? 120 : 360)
    }
    const rad = (angle * Math.PI) / 180
    // Each one at its own pace, or a hit would come out as a perfect ring.
    const ritmo = (0.7 + 0.6 * r(3)) * (confeti ? 3 : 1)
    const d = (recorrido - past.integral('speed', born)) * ritmo * unidad
    x += Math.sin(rad) * d
    y -= Math.cos(rad) * d

    const vuelta = (((giro - past.integral('spin', born)) * Math.PI) / 180) * (r(4) * 2 - 1)
    let rotation = vuelta
    let vuelco = 1
    if (confeti) {
      y += (past.at('gravity', born) / 2) * age * age * unidad
      x += Math.sin(age * 3 + r(5) * 6.283) * Math.min(1, age) * 2 * unidad
      rotation += r(6) * 6.283
      // Paper turning over: it narrows to its edge and opens again.
      vuelco = Math.cos(vuelta * 6)
    }
    out.push({ child, x, y, scaleX: scale * vuelco, scaleY: scale, rotation, alpha })
  }
  return out.reverse()
}

/**
 * Born on the kick. With the number alone, a whole song reads as a steady cloud:
 * what shows a hit is everything already in flight growing and being pushed.
 */
const kick = (p: ParamDef, release: number): ParamDef => ({
  ...p,
  initialMod: { band: { low: 20, high: 150 }, shape: { mode: 'trigger', release } },
})

export const EMITTER_EFFECTS: EffectDef[] = [
  {
    type: 'emitter',
    label: t('Emisor de partículas'),
    category: 'Grupo',
    kind: 'group',
    events: { param: 'rate', rule: 'integral' },
    past: ['life', 'size', 'sizeVar', 'opacity', 'speed', 'spread', 'direction', 'gravity', 'spin', 'x', 'y'],
    lead: MAX_LIFE,
    params: [
      optionParam('shape', t('Forma'), [
        t('Punto'),
        t('De arriba a abajo'),
        t('De abajo a arriba'),
        t('Confeti'),
      ]),
      linksParam('links', t('Capas de fuera')),
      weightsParam('weights', t('Reparto')),
      kick(param('rate', t('Partículas por segundo'), { min: 0, max: 200, step: 1, default: 4, amount: 100 }), 250),
      param('life', t('Duración (s)'), { min: 0.2, max: MAX_LIFE, step: 0.1, default: 2.5, amount: 0 }),
      kick(param('size', t('Tamaño (%)'), { min: 0, max: 200, step: 1, default: 14, amount: 16 }), 300),
      param('sizeVar', t('Variación de tamaño (%)'), { min: 0, max: 100, step: 1, default: 50, amount: 0 }),
      param('opacity', t('Opacidad (%)'), { min: 0, max: 100, step: 1, default: 100, amount: 0 }),
      kick(param('speed', t('Velocidad'), { min: 0, max: 300, step: 1, default: 15, amount: 130 }), 300),
      param('direction', t('Dirección (°)'), { min: -180, max: 180, step: 1, default: 0, amount: 0 }),
      param('spread', t('Dispersión (%)'), { min: 0, max: 100, step: 1, default: 100, amount: 0 }),
      param('gravity', t('Gravedad del confeti (%/s²)'), { min: 0, max: 400, step: 1, default: 100, amount: 0 }),
      kick(param('spin', t('Giro (°/s)'), { min: 0, max: 720, step: 1, default: 20, amount: 300 }), 300),
      param('x', t('Origen X (%)'), { min: -50, max: 50, step: 0.5, default: 0, amount: 0 }),
      param('y', t('Origen Y (%)'), { min: -50, max: 50, step: 0.5, default: 0, amount: 0 }),
    ],
    place: (values, ctx, statics) => place(values, ctx, decodeWeights(statics.text('weights'))),
  },
]
