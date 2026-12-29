import { t } from '../i18n'
/**
 * What the LFO's parts are called in the interface.
 *
 * It lives apart from `engine/lfo.ts` because they are two different things:
 * the maths is there (and is tested with no browser), the vocabulary is here.
 * And two panels use it — the effects one, to summarise what a control is
 * hooked to, and the tempo one, to edit it — so keeping it inside either would
 * force the other to import from it.
 */

import type { LfoWave } from '../store/useStore'

export { DIVISIONS } from '../engine/lfo'

export const WAVE_LABELS: Record<LfoWave, string> = {
  sine: t('Onda suave'),
  triangle: t('Sube y baja'),
  ramp: t('Sube y corta'),
  saw: t('Baja y salta'),
  square: t('Encendido / apagado'),
  random: t('Al azar'),
  drift: t('Deriva al azar'),
  custom: t('Dibujada a mano'),
}

/**
 * What each wave does, in one sentence. The technical name (sine, saw) means
 * nothing to someone coming from design; what they need to know is how whatever
 * they hook up is going to MOVE.
 */
export const WAVE_HELP: Record<LfoWave, string> = {
  sine: t('Va y vuelve sin tirones. Para respirar, flotar, palpitar despacio.'),
  triangle: t('Sube y baja a velocidad constante, con un pico marcado.'),
  ramp: t('Sube poco a poco y vuelve al principio de golpe.'),
  saw: t('Cae poco a poco y salta arriba de golpe. Es la anterior del revés.'),
  square: t('Solo dos valores: arriba media onda, abajo la otra media. Corta.'),
  random: t('Un valor nuevo al azar en cada ciclo, sostenido hasta el siguiente.'),
  drift: t('Como la anterior pero SIN saltos: deambula entre valor y valor. Para lo orgánico.'),
  custom: t('La que tú dibujes: arrastra en el recuadro para trazarla, mueve los puntos, doble clic quita uno. Se repite en cada ciclo.'),
}
