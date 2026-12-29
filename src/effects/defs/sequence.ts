import { t } from '../../i18n'
import { countAt } from '../../engine/groupHistory'
import { childIndex } from '../../engine/sequence'
import { optionParam, param, type EffectDef, type ParamDef } from '../types'

/**
 * Sequence: a group shows ONE of its children at a time, and each trigger
 * crossing moves to the next. Like a gallery whose photos change on the beat.
 *
 * The trigger is an ordinary numeric knob born in «hit» mode on a band (see
 * `initialMod`). The changes come from the song's history, so any instant shows
 * the same child however it is reached. Two entries share the same code and differ only in that band,
 * so the band is visible in the picker and in the effect's name, not hidden in
 * a slider.
 */
function sequenceDef(
  type: string,
  label: string,
  band: { low: number; high: number },
): EffectDef {
  const disparo: ParamDef = {
    ...param('trigger', t('Disparo'), { min: 0, max: 1, step: 0.01, default: 0, amount: 100 }),
    initialMod: { band, shape: { mode: 'trigger' } },
  }
  return {
    type,
    label,
    category: 'Grupo',
    kind: 'group',
    events: { param: 'trigger', rule: 'rise' },
    past: [],
    single: true,
    params: [
      disparo,
      param('every', t('Cambia cada (golpes)'), { min: 1, max: 16, step: 1, default: 1, amount: 0 }),
      optionParam('order', t('Orden'), [t('En orden'), t('Aleatorio')]),
    ],
    place({ every, order }, { past, songTime, children, seed }) {
      const child = childIndex(countAt(past.events, songTime), every, children.length, order === 1, seed)
      if (child < 0) return []
      const { x, y } = children[child]
      return [{ child, x, y, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1 }]
    },
  }
}

export const SEQUENCE_EFFECTS: EffectDef[] = [
  // Bass: the kick. 20-150 Hz.
  sequenceDef('sequence', t('Secuencia · graves'), { low: 20, high: 150 }),
  // Treble: hats and cymbals. 4-20 kHz.
  sequenceDef('sequence-agudos', t('Secuencia · agudos'), { low: 4000, high: 20000 }),
]
