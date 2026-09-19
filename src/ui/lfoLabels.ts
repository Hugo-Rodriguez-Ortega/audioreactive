/**
 * Cómo se llaman las cosas del LFO en la interfaz.
 *
 * Vive aparte de `engine/lfo.ts` porque son dos cosas distintas: allí está la
 * matemática (y se testea sin navegador), aquí el vocabulario. Y lo usan dos
 * paneles —el de efectos, para resumir a qué está enganchado un mando, y el de
 * ritmo, para editarlo—, así que tenerlo en uno de los dos obligaría al otro a
 * importar de él.
 */

import type { LfoWave } from '../store/useStore'

export { DIVISIONS } from '../engine/lfo'

export const WAVE_LABELS: Record<LfoWave, string> = {
  sine: 'Onda suave',
  triangle: 'Sube y baja',
  ramp: 'Sube y corta',
  saw: 'Baja y salta',
  square: 'Encendido / apagado',
  random: 'Al azar',
  drift: 'Deriva al azar',
  custom: 'Dibujada a mano',
}

/**
 * Qué hace cada onda, en una frase. El nombre técnico (seno, sierra) no le dice
 * nada a quien viene del diseño; lo que necesita saber es cómo se va a MOVER lo
 * que enganche.
 */
export const WAVE_HELP: Record<LfoWave, string> = {
  sine: 'Va y vuelve sin tirones. Para respirar, flotar, palpitar despacio.',
  triangle: 'Sube y baja a velocidad constante, con un pico marcado.',
  ramp: 'Sube poco a poco y vuelve al principio de golpe.',
  saw: 'Cae poco a poco y salta arriba de golpe. Es la anterior del revés.',
  square: 'Solo dos valores: arriba media onda, abajo la otra media. Corta.',
  random: 'Un valor nuevo al azar en cada ciclo, sostenido hasta el siguiente.',
  drift: 'Como la anterior pero SIN saltos: deambula entre valor y valor. Para lo orgánico.',
  custom: 'La que tú dibujes: arrastra en el recuadro para trazarla, mueve los puntos, doble clic quita uno. Se repite en cada ciclo.',
}
