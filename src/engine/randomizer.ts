import { lfoSignal } from './lfo'
import type { ParamDef } from '../effects/types'
import type { EffectRandom, Lfo, Tempo } from '../store/tree'

/**
 * El randomizer de un efecto: un valor al azar por mando y por ciclo.
 *
 * No es otra máquina de azar: por debajo cada mando lleva un LFO `random` (o
 * `drift`, si desliza) que no se guarda en ningún sitio. Así hereda lo que ya
 * funciona del LFO —sin estado, al compás de la canción, reproducible— y el
 * export sale igual que la vista previa sin hacer nada más.
 */

/** Cada cuánto cambia, de lento a rápido (compases por ciclo). */
export const RANDOM_DIVISIONS: { value: number; label: string }[] = [
  { value: 4, label: '4 compases' },
  { value: 2, label: '2 compases' },
  { value: 1, label: '1 compás' },
  { value: 0.5, label: '1/2 compás' },
  { value: 0.25, label: '1/4 de compás' },
  { value: 0.125, label: '1/8 de compás' },
]

/**
 * ¿Lo toca el randomizer? Solo los deslizadores numéricos de siempre: un color,
 * una rampa, un texto, una fuente o una lista de opciones al azar dejarían de
 * ser una variación del efecto para ser otro efecto.
 */
export const isRandomizable = (p: ParamDef): boolean => p.control === undefined

/**
 * La señal al azar de un mando, de −1 a 1.
 *
 * La semilla es el id del efecto MÁS la clave del mando: dos mandos del mismo
 * efecto no se mueven a la vez (cada uno sortea lo suyo), y dos efectos iguales
 * en capas distintas tampoco.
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
 * Suma el azar al valor que ya traía el mando, a los dos lados.
 *
 * Va DESPUÉS de la modulación por sonido o LFO: el azar varía el efecto sin
 * quitarle la reacción al golpe. `amount` es un % del recorrido, igual que la
 * sensibilidad, para que el 20 % signifique lo mismo en todos los mandos.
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
