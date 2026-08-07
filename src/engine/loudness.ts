/**
 * Sonoridad integrada de una pista, en LUFS (ITU-R BS.1770 / EBU R128).
 *
 * Es la medida que usa la industria para decir "cómo de alto suena esto" de una
 * forma que se parezca a lo que oye una persona, en vez de a lo que marca un
 * pico. Sirve para que un preset ajustado con un tema funcione con otro: hoy el
 * mando de ganancia de cada control compensa a mano lo flojo o lo comprimido que
 * venga el máster, y al cambiar de canción hay que retocarlos todos.
 *
 * Va aquí, sin nada de Web Audio, para poder comprobarlo con Vitest. Lo ejecuta
 * el worker, que ya tiene las muestras.
 *
 * **Aproximación declarada:** se mide sobre la mezcla a mono, no canal a canal
 * como manda la norma. La norma suma la potencia ponderada de cada canal con su
 * peso; con la mezcla, dos canales muy distintos entre sí se cancelan un poco y
 * la medida sale algo por debajo. Para lo que se usa aquí —comparar una pista
 * con otra y con una referencia— el sesgo es el mismo en todas y se va al
 * restar. No sirve para certificar una entrega contra R128.
 */

/** Sonoridad a la que se lleva cualquier pista. Es la referencia de streaming. */
export const LUFS_REFERENCIA = -14

/** Por debajo de esto se considera que no hay nada que medir. */
const SILENCIO = -70

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/**
 * Los dos filtros de la ponderación K, derivados para la frecuencia real.
 *
 * La norma publica sus coeficientes para 48 kHz, y copiarlos tal cual a 44,1 kHz
 * desplaza los dos filtros — justo el error que hace que las medidas de dos
 * ficheros con distinta frecuencia no se puedan comparar. Se calculan desde el
 * prototipo analógico, que es lo que hacen las implementaciones de referencia.
 *
 * El primero es un realce de agudos que imita el efecto de la cabeza sobre el
 * sonido que llega al oído; el segundo, un paso alto que quita el retumbe que se
 * siente pero no se oye como volumen. Juntos son la razón de que un tema con
 * mucho grave no mida tan alto como parece.
 */
function ponderacionK(rate: number): [Biquad, Biquad] {
  // Realce de agudos ("head effect").
  const f0 = 1681.974450955533
  const G = 3.999843853973347
  const Q = 0.7071752369554196
  const K = Math.tan((Math.PI * f0) / rate)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  const den = 1 + K / Q + K * K
  const realce: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / den,
    b1: (2 * (K * K - Vh)) / den,
    b2: (Vh - (Vb * K) / Q + K * K) / den,
    a1: (2 * (K * K - 1)) / den,
    a2: (1 - K / Q + K * K) / den,
  }

  // Paso alto (RLB).
  const f0b = 38.13547087602444
  const Qb = 0.5003270373238773
  const Kb = Math.tan((Math.PI * f0b) / rate)
  const denb = 1 + Kb / Qb + Kb * Kb
  const pasoAlto: Biquad = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (Kb * Kb - 1)) / denb,
    a2: (1 - Kb / Qb + Kb * Kb) / denb,
  }

  return [realce, pasoAlto]
}

/** Aplica un biquad en sitio (forma directa I). */
function filtrar(x: Float32Array, f: Biquad) {
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]
    const y0 = f.b0 * x0 + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
    x[i] = y0
  }
}

const aLufs = (potencia: number) => -0.691 + 10 * Math.log10(potencia)

/**
 * Sonoridad integrada en LUFS, o `-Infinity` si no hay nada audible.
 *
 * Sigue el procedimiento de la norma: ponderación K, bloques de 400 ms
 * solapados al 75 %, y DOS puertas. La absoluta (−70 LUFS) descarta el silencio;
 * la relativa (10 LU por debajo de la media de lo que quedó) descarta los
 * pasajes flojos.
 *
 * La puerta relativa es lo que evita que un tema con una intro de treinta
 * segundos en silencio mida mucho más bajo que el mismo tema sin ella. Sin las
 * puertas, la "sonoridad" dependería de cuánto callado lleve la pista, que es
 * justo lo contrario de lo que se quiere medir.
 */
export function integratedLufs(mono: Float32Array, rate: number): number {
  if (!mono.length || !(rate > 0)) return -Infinity

  // Se filtra sobre una copia: las muestras las comparte el resto del análisis
  // (el worker las guarda entre llamadas) y la ponderación K las destruiría.
  const x = new Float32Array(mono)
  const [realce, pasoAlto] = ponderacionK(rate)
  filtrar(x, realce)
  filtrar(x, pasoAlto)

  const bloque = Math.round(0.4 * rate)
  const salto = Math.round(0.1 * rate) // 75 % de solape
  if (x.length < bloque) return -Infinity

  // Suma acumulada de cuadrados: con ella la potencia de cada bloque es una
  // resta, en vez de recorrer 400 ms por bloque. En un tema de cuatro minutos
  // son ~2400 bloques y el solape haría diez pasadas sobre cada muestra.
  const acum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) acum[i + 1] = acum[i] + x[i] * x[i]

  const potencias: number[] = []
  for (let inicio = 0; inicio + bloque <= x.length; inicio += salto) {
    potencias.push((acum[inicio + bloque] - acum[inicio]) / bloque)
  }
  if (!potencias.length) return -Infinity

  // Puerta absoluta.
  const audibles = potencias.filter((p) => p > 0 && aLufs(p) > SILENCIO)
  if (!audibles.length) return -Infinity

  // Puerta relativa, a 10 LU por debajo de la media de lo que pasó la absoluta.
  const media = audibles.reduce((s, p) => s + p, 0) / audibles.length
  const umbral = aLufs(media) - 10
  const finales = audibles.filter((p) => aLufs(p) > umbral)
  if (!finales.length) return -Infinity

  return aLufs(finales.reduce((s, p) => s + p, 0) / finales.length)
}

/**
 * Cuántos dB hay que subir (o bajar) una pista para dejarla en la referencia.
 *
 * Se limita a ±12 dB. Sin tope, una pista casi muda pediría una corrección
 * enorme y lo que subiría sería su ruido de fondo: la señal de modulación se
 * volvería un temblor constante en vez de seguir a la música.
 */
export function autoGainDb(lufs: number, referencia = LUFS_REFERENCIA): number {
  if (!Number.isFinite(lufs)) return 0
  return Math.max(-12, Math.min(12, referencia - lufs))
}
