/**
 * Mapa de tiempo: cuánto vídeo ha pasado en cada instante de la canción.
 *
 * Es la pieza que permite acelerar o frenar un vídeo SIN romper la invariante de
 * la que depende todo lo demás. La posición de un vídeo siempre ha sido una
 * función del tiempo de canción, y por eso un scrub cae donde debe y el export
 * coincide con la preview. Pero en cuanto la velocidad deja de ser constante,
 * la posición pasa a ser su INTEGRAL:
 *
 *     tiempoDeVídeo(T) = ∫₀ᵀ velocidad(u) du
 *
 * Y una integral es historia acumulada: si se calculara fotograma a fotograma,
 * el instante T dependería del camino recorrido para llegar hasta él. Entonces
 * arrastrar la cabeza al minuto 2 no tendría una respuesta definida, exportar
 * desde el segundo 30 exigiría rebobinar, y la preview y el fichero se
 * separarían — sin dar ningún error.
 *
 * La salida: se integra UNA VEZ toda la canción y se guarda la acumulada en una
 * tabla. Consultarla es O(1), vuelve a ser una función del tiempo, y el motor no
 * necesita recordar nada entre fotogramas.
 *
 * Aquí solo vive la aritmética, sin saber de dónde sale la velocidad — así sirve
 * igual para un LFO (analítico) que para la envolvente del audio (medida), y se
 * puede probar sin motor ni navegador.
 */

import type { Shape } from '../store/tree'
import { decayStep, envelopeStep, isOnset, shapeOutput, slowAverageStep } from './shaping'

/** Resolución de la tabla, en pasos por segundo. */
export const MAP_RATE = 100

/**
 * Integra la velocidad a lo largo de la canción.
 *
 * `speedAt(i)` da la velocidad en el paso `i` (o sea en el segundo `i / rate`).
 * La tabla que sale es la acumulada: `tabla[i]` son los segundos de vídeo
 * consumidos desde el principio hasta ese paso.
 *
 * Se integra por TRAPECIO y no por rectángulo: con rectángulo, una velocidad que
 * sube en rampa acumula un error que crece con la duración del tema — y en un
 * vídeo eso se ve como un desfase que empeora hacia el final, que es justo el
 * fallo más difícil de atribuir.
 */
export function buildTimeMap(
  speedAt: (step: number) => number,
  steps: number,
  rate: number = MAP_RATE,
): Float64Array {
  const total = Math.max(1, Math.floor(steps))
  const dt = 1 / rate
  const out = new Float64Array(total + 1)
  let previa = speedAt(0)
  for (let i = 1; i <= total; i++) {
    const actual = speedAt(i)
    out[i] = out[i - 1] + ((previa + actual) / 2) * dt
    previa = actual
  }
  return out
}

/**
 * Cuánto vídeo se ha consumido en un instante de canción, interpolando.
 *
 * Fuera de la tabla se extrapola con la velocidad del extremo en vez de
 * recortar: si se recortara, más allá del final del análisis el vídeo se
 * quedaría congelado, y eso pasa de verdad — la canción puede seguir sonando
 * después de lo analizado, o el usuario puede arrastrar la cabeza más allá.
 */
export function mapLookup(
  table: Float64Array,
  songTime: number,
  rate: number = MAP_RATE,
): number {
  const ultimo = table.length - 1
  if (ultimo < 1) return songTime
  const x = songTime * rate

  if (x <= 0) {
    // Antes del origen: velocidad del primer tramo, hacia atrás.
    const v = (table[1] - table[0]) * rate
    return table[0] + (songTime - 0) * v
  }
  if (x >= ultimo) {
    const v = (table[ultimo] - table[ultimo - 1]) * rate
    return table[ultimo] + (songTime - ultimo / rate) * v
  }

  const i = Math.floor(x)
  const frac = x - i
  return table[i] + (table[i + 1] - table[i]) * frac
}

/**
 * Velocidad media de la tabla. Es lo que se enseña en la interfaz: el mando dice
 * la velocidad instantánea, pero lo que se percibe es cuánto vídeo pasa de media.
 */
export function averageSpeed(table: Float64Array, rate: number = MAP_RATE): number {
  const ultimo = table.length - 1
  if (ultimo < 1) return 1
  return table[ultimo] / (ultimo / rate)
}

/**
 * Señal moldeada (0..1) de un mando de audio, paso a paso sobre energías ya
 * medidas.
 *
 * Es la RÉPLICA offline de `shapedSignal` del motor: energía → ganancia →
 * envolvente (seguir o golpe) → umbral → curva. Tiene que dar lo mismo que el
 * camino en vivo o el vídeo iría a una velocidad en la preview y a otra en el
 * fichero. Por eso no inventa nada: usa las mismas funciones puras de
 * `shaping.ts` que usa el motor, con el mismo estado inicial.
 */
export function shapedCurve(
  energyAt: (step: number) => number,
  shape: Shape,
  steps: number,
  dt: number,
  /**
   * Flujo espectral de cada paso: lo que dispara el modo golpe.
   *
   * Va aparte de la energía porque son dos señales distintas —cuánto suena y
   * cuánto SUBE— y el modo golpe necesita la segunda. Es opcional para que
   * quien no la tenga siga funcionando; sin ella no se dispara nada, que es
   * preferible a disparar con el criterio equivocado.
   */
  fluxAt: (step: number) => number = () => 0,
): Float32Array {
  const out = new Float32Array(steps)
  let envelope = 0
  // El estado del modo golpe, igual que en el motor: media lenta arrancando en
  // la primera lectura, y "último disparo" en −1 s para que el tiempo muerto no
  // bloquee un golpe en el primer compás.
  let slow = fluxAt(0)
  let lastOnset = -1

  for (let i = 0; i < steps; i++) {
    const t = i * dt
    const raw = Math.min(1, energyAt(i) * shape.gain)

    let level: number
    if (shape.mode === 'trigger') {
      const flujo = fluxAt(i)
      const previa = slow
      slow = slowAverageStep(slow, flujo, dt)
      if (isOnset(flujo, previa, shape.threshold, t - lastOnset)) {
        lastOnset = t
        level = 1
      } else {
        level = decayStep(envelope, shape.release, dt)
      }
    } else {
      level = envelopeStep(raw, envelope, shape.attack, shape.release, dt)
    }
    envelope = level
    out[i] = shapeOutput(level, shape.mode, shape.threshold, shape.curve)
  }
  return out
}
