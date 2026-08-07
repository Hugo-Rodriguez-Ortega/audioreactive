/**
 * Moldeado de la señal de audio: de energía cruda a valor 0..1 utilizable.
 *
 * Funciones PURAS a propósito. Vivían dentro de `VisualEngine`, que necesita una
 * `Application` de PixiJS con contexto WebGL para existir: eso hacía imposible
 * comprobar la matemática sin arrancar un navegador. Aquí se pueden probar de
 * verdad, y el motor se queda solo con el estado (envolvente por efecto, media
 * lenta, instante del último golpe).
 *
 * Todas las constantes de tiempo van en SEGUNDOS y todos los pasos reciben el
 * `dt` real del fotograma: el mismo ajuste tiene que sonar igual a 24, 30 o 60
 * fps, y en el render offline el `dt` es fijo aunque el fotograma tarde.
 */

/** Cuánto se considera "apagado": e⁻⁴ ≈ 2 % de lo que había. */
const DECAY_CONSTANTS = 4

/** Constante de tiempo de la media lenta del detector de golpes (segundos). */
export const SLOW_AVERAGE_TAU = 0.35

/**
 * Flujo mínimo, en proporción a su propia media reciente, para que se considere
 * un golpe.
 *
 * Va relativo a la media y no en absoluto porque el flujo depende muchísimo del
 * material: un tema de batería seca da subidas enormes y uno de pads, mínimas.
 * Con un número fijo, el mismo umbral serviría para uno y no para el otro.
 */
export const ONSET_BASE_RATIO = 1.6

/** Flujo por debajo del cual no se dispara nada (silencio o ruido de fondo). */
export const ONSET_FLOOR = 0.004

/** Tiempo muerto tras un golpe, para que un bombo no dispare veinte veces. */
export const ONSET_DEAD_TIME = 0.12

/**
 * Suavizado exponencial con constantes distintas al subir y al bajar.
 *
 * Es lo que separa un golpe seco (ataque corto, caída larga) de un temblor: con
 * una sola constante, todo late igual. `attackMs`/`releaseMs` son el tiempo que
 * tarda en recorrer ~63 % de la distancia hasta el objetivo.
 */
export function envelopeStep(
  raw: number,
  previous: number,
  attackMs: number,
  releaseMs: number,
  dt: number,
): number {
  const tau = (raw > previous ? attackMs : releaseMs) / 1000
  // Con tau 0 el seguimiento es instantáneo; sin este caso saldría 1 - e^(-∞).
  const k = tau > 0 ? 1 - Math.exp(-dt / tau) : 1
  return previous + (raw - previous) * k
}

/**
 * Caída exponencial hacia 0 en `releaseMs`. La usa el modo golpe entre disparo
 * y disparo, y es la misma curva con la que se apagan las estelas.
 */
export function decayStep(previous: number, releaseMs: number, dt: number): number {
  const seconds = Math.max(0.02, releaseMs / 1000)
  return previous * Math.exp((-DECAY_CONSTANTS * dt) / seconds)
}

/** Un paso de la media lenta contra la que se compara para detectar golpes. */
export function slowAverageStep(slow: number, raw: number, dt: number): number {
  const k = 1 - Math.exp(-dt / SLOW_AVERAGE_TAU)
  return slow + (raw - slow) * k
}

/**
 * ¿Hay golpe en este fotograma?
 *
 * Se compara contra la propia media reciente y no contra un valor fijo: así
 * funciona con cualquier tema, suene fuerte o flojo. `threshold` (0..1) sube el
 * salto exigido, y `sinceLast` evita repetir el mismo golpe.
 */
export function isOnset(
  flux: number,
  slow: number,
  threshold: number,
  sinceLast: number,
): boolean {
  // El +0.002 evita que en silencio casi absoluto cualquier ruido parezca un
  // salto gigante al dividir por una media casi cero.
  const jump = flux / (slow + 0.002)
  const needed = ONSET_BASE_RATIO + threshold * 2
  return flux > ONSET_FLOOR && jump > needed && sinceLast > ONSET_DEAD_TIME
}

/**
 * Umbral y curva sobre la envolvente ya calculada.
 *
 * El umbral solo tiene sentido siguiendo la amplitud: en modo golpe ese mismo
 * mando significa "lo bruto que tiene que ser el salto", y lo consume `isOnset`.
 * Por encima del umbral la señal se REESCALA a 0..1, para no perder recorrido.
 */
export function shapeOutput(
  level: number,
  mode: 'follow' | 'trigger',
  threshold: number,
  curve: number,
): number {
  let signal = level
  if (mode === 'follow' && threshold > 0) {
    signal = level <= threshold ? 0 : (level - threshold) / (1 - threshold)
  }
  if (curve !== 1) signal = Math.pow(signal, curve)
  return signal
}

/**
 * Alfa de desvanecimiento de una estela para este fotograma.
 *
 * `seconds` es lo que tarda el rastro en apagarse, NO un alfa por fotograma:
 * con un alfa fijo, la misma estela duraba el doble al bajar los fps a la mitad.
 */
export function trailDecay(seconds: number, dt: number): number {
  return seconds > 0 ? Math.exp((-DECAY_CONSTANTS * dt) / seconds) : 0
}

/**
 * Valor final de un parámetro:
 *   base + señal · (sensibilidad/100) · recorrido, acotado a [min, max]
 *
 * La sensibilidad es un PORCENTAJE del recorrido, no un número en las unidades
 * del efecto: así el 100 % significa lo mismo en todos aunque uno vaya de 0 a
 * 200 píxeles y otro de 0 a 1.
 */
export function modulate(
  base: number,
  signal: number,
  amount: number,
  min: number,
  max: number,
): number {
  const swing = ((signal * amount) / 100) * (max - min)
  return Math.max(min, Math.min(max, base + swing))
}
