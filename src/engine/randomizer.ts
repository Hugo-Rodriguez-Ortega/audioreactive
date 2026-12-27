import { t } from '../i18n'
import { lfoSignal } from './lfo'
import type { ParamDef } from '../effects/types'
import type { EffectRandom, Lfo, Tempo } from '../store/tree'

/**
 * An effect's randomizer: one random value per control and per cycle.
 *
 * It is not another random engine: underneath, each control carries a `random`
 * LFO (or `drift`, if it glides) that is not stored anywhere. That way it
 * inherits what already works about the LFO — stateless, in time with the song,
 * reproducible — and the export comes out like the preview with nothing else to
 * do.
 */

/** How often it changes, from slow to fast (bars per cycle). */
export const RANDOM_DIVISIONS: { value: number; label: string }[] = [
  { value: 4, label: t('4 compases') },
  { value: 2, label: t('2 compases') },
  { value: 1, label: t('1 compás') },
  { value: 0.5, label: t('1/2 compás') },
  { value: 0.25, label: t('1/4 de compás') },
  { value: 0.125, label: t('1/8 de compás') },
]

/**
 * Does the randomizer touch it? Only the plain numeric sliders: a colour, a
 * ramp, a text, a font or a list of options picked at random would stop being a
 * variation of the effect and become a different effect.
 */
export const isRandomizable = (p: ParamDef): boolean => p.control === undefined

/**
 * A control's random signal, from −1 to 1.
 *
 * The seed is the effect id PLUS the control's key: two controls of the same
 * effect do not move together (each draws its own value), and neither do two
 * identical effects on different layers.
 */
export function randomSignal(
  effectId: string,
  key: string,
  random: EffectRandom,
  tempo: Tempo,
  songTime: number,
): number {
  const lfo: Lfo = {
    id: `${effectId}:${key}`,
    name: '',
    wave: random.smooth ? 'drift' : 'random',
    sync: true,
    division: random.division,
    hz: 0.5,
    phase: 0,
    bipolar: true,
  }
  return lfoSignal(lfo, tempo, songTime)
}

/**
 * Adds the randomness to the value the control already had, on both sides.
 *
 * It comes AFTER modulation by sound or LFO: randomness varies the effect
 * without taking away its reaction to the beat. `amount` is a % of the range,
 * like sensitivity, so that 20 % means the same thing on every control.
 */
export function withRandom(
  value: number,
  signal: number,
  amount: number,
  min: number,
  max: number,
): number {
  const swing = ((signal * amount) / 100) * (max - min)
  return Math.max(min, Math.min(max, value + swing))
}
