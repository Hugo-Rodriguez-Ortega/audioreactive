import { param, type EffectDef, type TimeDelta } from '../types'

/**
 * Time effects: they change WHICH frame of the video is shown, not its pixels.
 */
export const TIME_EFFECTS: EffectDef[] = [
  {
    /**
     * Velocidad: acelera o frena el vídeo de la capa. Solo hace algo en capas
     * de vídeo — sobre una imagen no hay tiempo que estirar.
     *
     * El mando va en OCTAVAS, no como multiplicador directo: 0 es la velocidad
     * natural, +1 el doble, −1 la mitad, +2 el cuádruple. Es exactamente el
     * «positivo acelera, negativo frena» que se pidió, y no es un capricho de
     * notación: la percepción del tempo es multiplicativa, así que un LFO
     * bipolar sobre este mando balancea entre ×0.5 y ×2 de forma SIMÉTRICA —
     * con un multiplicador lineal, el mismo vaivén iría de ×0.5 a ×1.5 y el
     * vídeo pasaría más tiempo rápido que lento. De paso, la velocidad nunca
     * puede ser 0 (2^x no se anula) y el vídeo no se puede quedar clavado por
     * accidente.
     *
     * Lo que este efecto NO hace: ir hacia atrás. `playbackRate` no admite
     * negativos, y reproducir marcha atrás exige buscar fotograma a fotograma,
     * que es otra cosa (y otra factura).
     *
     * La parte de verdad difícil no vive aquí sino en el mapa de tiempo del
     * motor (`engine/timeMap.ts`): con velocidad variable, la posición del
     * vídeo es la INTEGRAL de este mando, y eso hay que precalcularlo para que
     * el scrub y el export sigan siendo función del tiempo de canción.
     */
    type: 'speed',
    label: 'Velocidad',
    category: 'Tiempo y rastro',
    kind: 'time',
    params: [
      // ±2 octavas: de ×0.25 a ×4. Dentro de lo que playbackRate aguanta de
      // sobra (0.0625..16), y suficiente para que un bombo dispare el vídeo.
      param('rate', 'Velocidad', { min: -2, max: 2, step: 0.05, default: 0, amount: 35 }),
    ],
    applyTime: (v, delta: TimeDelta) => {
      delta.speed *= Math.pow(2, v.rate)
    },
  },
]
