import { t } from '../../i18n'
import { buildGradientLut, LUT_STEPS } from '../../gradient'
import {
  optionParam,
  param,
  rampParam,
  type EffectDef,
  type GroupContext,
  type GroupCopy,
  type ParamDef,
  type ParamValues,
  type StaticParams,
} from '../types'

/**
 * Cloner: the group's children repeated over a grid, a circle or a line, taking
 * turns.
 *
 * What makes it a visualiser is «Retraso por copia»: each copy reads the
 * controls as they were a little earlier than the previous one, so a hit runs
 * through them like a wave. It reads them from the song's history (`GroupPast`),
 * so a scrub or an export finds the wave where playback had it.
 */

export const REPARTO = { rejilla: 0, radial: 1, linea: 2 } as const

/** Where a copy goes (−0.5..0.5 of the layout) and how far down the wave it is. */
interface Slot {
  x: number
  y: number
  /** Which way «Desplazamiento» pushes it. */
  dx: number
  dy: number
  /** Delays it has accumulated. */
  turn: number
}

export function slots(layout: number, count: number): Slot[] {
  return Array.from({ length: count }, (_, i): Slot => {
    if (layout === REPARTO.radial) {
      const a = (i / count) * Math.PI * 2
      const x = Math.sin(a)
      const y = -Math.cos(a)
      return { x: x / 2, y: y / 2, dx: x, dy: y, turn: i }
    }
    if (layout === REPARTO.linea) {
      return { x: count > 1 ? i / (count - 1) - 0.5 : 0, y: 0, dx: 0, dy: -1, turn: i }
    }
    const cols = Math.ceil(Math.sqrt(count))
    const rows = Math.ceil(count / cols)
    const row = Math.floor(i / cols)
    // The last row may be short: it is centred.
    const inRow = row === rows - 1 ? count - row * cols : cols
    const c = (i % cols) - (inRow - 1) / 2
    const r = row - (rows - 1) / 2
    const span = Math.max(1, cols - 1)
    // From the centre outwards, so the wave opens in rings.
    return { x: c / span, y: r / span, dx: 0, dy: -1, turn: Math.hypot(c, r) }
  })
}

function place(values: ParamValues, ctx: GroupContext, statics: StaticParams): GroupCopy[] {
  const { past, songTime, children } = ctx
  if (children.length === 0) return []
  const corto = Math.min(ctx.width, ctx.height)
  const list = slots(Math.round(values.layout), Math.round(values.count))
  const ultimo = Math.max(1, ...list.map((s) => s.turn))
  const lut = buildGradientLut(statics.ramp('ramp'), 100)

  return list.map((s, i) => {
    const at = (key: string) => past.at(key, songTime - (s.turn * values.delay) / 1000)
    const scale = at('size') / 100
    const spread = (at('spread') / 100) * corto
    const offset = (at('offset') / 100) * corto
    const mix = at('mix') / 100
    const c = Math.round((s.turn / ultimo) * (LUT_STEPS - 1)) * 4
    // Towards white there is no tint: the layer keeps its own colours.
    const canal = (k: number) => Math.round(255 + (lut[c + k] - 255) * mix)
    return {
      child: i % children.length,
      x: s.x * spread + s.dx * offset,
      y: s.y * spread + s.dy * offset,
      scaleX: scale,
      scaleY: scale,
      rotation: (at('rotation') * Math.PI) / 180,
      alpha: 1,
      tint: (canal(0) << 16) | (canal(1) << 8) | canal(2),
    }
  })
}

/** Born on the kick, so the wave shows as soon as the effect is added. */
const kick = (p: ParamDef): ParamDef => ({
  ...p,
  initialMod: { band: { low: 20, high: 150 }, shape: { mode: 'trigger', release: 400 } },
})

export const CLONER_EFFECTS: EffectDef[] = [
  {
    type: 'cloner',
    label: t('Clonador'),
    category: 'Grupo',
    kind: 'group',
    past: ['size', 'spread', 'offset', 'rotation', 'mix'],
    params: [
      optionParam('layout', t('Colocación de las copias'), [t('Rejilla'), t('Radial'), t('Línea')]),
      param('count', t('Copias'), { min: 1, max: 200, step: 1, default: 25, amount: 0 }),
      param('delay', t('Retraso por copia (ms)'), { min: 0, max: 500, step: 5, default: 40, amount: 0 }),
      kick(param('size', t('Tamaño (%)'), { min: 0, max: 200, step: 1, default: 12, amount: 6 })),
      param('spread', t('Extensión (%)'), { min: 0, max: 200, step: 1, default: 70, amount: 0 }),
      param('offset', t('Desplazamiento (%)'), { min: -50, max: 50, step: 0.5, default: 0, amount: 0 }),
      param('rotation', t('Giro (°)'), { min: -180, max: 180, step: 1, default: 0, amount: 0 }),
      param('mix', t('Teñir (%)'), { min: 0, max: 100, step: 1, default: 0, amount: 0 }),
      rampParam('ramp', t('Colores del tinte'), [
        { at: 0, color: 0x7a5cff },
        { at: 0.5, color: 0xff5ce0 },
        { at: 1, color: 0xff7a5c },
      ]),
    ],
    place,
  },
]
