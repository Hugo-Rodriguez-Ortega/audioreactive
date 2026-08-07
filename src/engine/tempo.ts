/**
 * Detección del pulso de la canción: BPM y dónde cae el primer golpe.
 *
 * Va OFFLINE, sobre las muestras ya decodificadas, no sobre lo que suena. Es
 * una decisión de fondo: en directo solo se puede mirar el pasado inmediato y
 * el tempo tarda segundos en asentarse, mientras que con la canción entera
 * delante se puede votar sobre los cuatro minutos y acertar mucho más.
 *
 * El resultado NO manda sobre nada por sí mismo: rellena los campos de tempo
 * del documento, que son editables. Ningún detector acierta siempre —los dos
 * fallos clásicos están documentados abajo— y un LFO colgado de un número que
 * no puedes corregir es peor que no tener detector. Además, guardar el número
 * en vez de recalcularlo es lo que mantiene el render reproducible.
 *
 * El método es el estándar: flujo espectral → autocorrelación → fase.
 */

import { fft, toMono } from './fft'

/** Fotogramas por segundo de la curva de golpes. */
export const ONSET_FPS = 100

/** Ventana del análisis. La misma que usa el resto del motor. */
const WINDOW = 1024

/**
 * Solo se mira hasta aquí para detectar golpes.
 *
 * Por encima de ~5 kHz casi todo es siseo y platos, que aportan energía
 * constante y muy poca información de PULSO: dejarlos entrar sube el suelo de
 * la curva y aplasta los picos que se están buscando.
 */
const MAX_HZ = 5000

/** Rango de tempos que se consideran. Fuera de esto no hay música bailable. */
export const MIN_BPM = 60
export const MAX_BPM = 200

/**
 * Cuánta energía tiene que haber A CONTRATIEMPO para dar por hecho que el pulso
 * real es el doble de rápido. Ver `fixOctave`.
 */
const OFFBEAT_RATIO = 0.75

export interface TempoEstimate {
  bpm: number
  /** Segundos hasta el primer pulso. */
  offset: number
  /**
   * Lo marcado que está el pulso, de 0 a 1 (pico contra fondo de la
   * autocorrelación). Por debajo de ~0.25 no hay ritmo que valga: ambient,
   * orquestal, rubato. La interfaz lo dice en vez de dar un número inventado.
   */
  confidence: number
}

/**
 * Curva de golpes por FLUJO ESPECTRAL: cuánta energía SUBE de una ventana a la
 * siguiente, sumada por bandas.
 *
 * Se mide la subida y no el volumen porque un golpe es una aparición brusca de
 * energía. Un bajo sostenido tiene muchísimo volumen y no marca ritmo ninguno;
 * una caja tiene poco y lo marca entero. Y solo cuenta lo que SUBE (`max(0,…)`)
 * porque el final de una nota no es un golpe.
 */
export function onsetCurve(
  samples: Float32Array,
  sampleRate: number,
  fps: number = ONSET_FPS,
): Float32Array {
  const hop = Math.max(1, Math.round(sampleRate / fps))
  const frames = Math.max(1, Math.floor((samples.length - WINDOW) / hop))
  const bins = WINDOW / 2
  const hzPerBin = sampleRate / 2 / bins
  const topBin = Math.max(1, Math.min(bins, Math.ceil(MAX_HZ / hzPerBin)))

  const window = new Float32Array(WINDOW)
  for (let i = 0; i < WINDOW; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (WINDOW - 1)))
  }

  const re = new Float32Array(WINDOW)
  const im = new Float32Array(WINDOW)
  const previa = new Float32Array(topBin)
  const out = new Float32Array(Math.max(0, frames))

  for (let f = 0; f < frames; f++) {
    const from = f * hop
    for (let i = 0; i < WINDOW; i++) {
      re[i] = (samples[from + i] ?? 0) * window[i]
      im[i] = 0
    }
    fft(re, im)

    let flujo = 0
    for (let k = 0; k < topBin; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k])
      // Compresión logarítmica: sin ella, un tema con el máster muy alto da
      // una curva con picos gigantes y otro flojo una curva plana, y el mismo
      // detector se comportaría distinto según lo masterizado que venga.
      const comprimida = Math.log1p(mag * 100)
      const subida = comprimida - previa[k]
      if (subida > 0) flujo += subida
      previa[k] = comprimida
    }
    out[f] = flujo
  }

  return out
}

/**
 * Resta a la curva su propia media móvil y recorta lo negativo.
 *
 * Es lo que convierte "hay más energía en esta parte del tema" en "aquí hay un
 * golpe": sin esto, un estribillo entero cuenta como un pico gigante y la
 * autocorrelación se queda con la estructura de la canción en vez de con su
 * pulso.
 */
export function sharpen(curve: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(curve.length)
  // Suma acumulada para que la media móvil no cueste O(n·radio).
  const acc = new Float64Array(curve.length + 1)
  for (let i = 0; i < curve.length; i++) acc[i + 1] = acc[i] + curve[i]

  for (let i = 0; i < curve.length; i++) {
    const lo = Math.max(0, i - radius)
    const hi = Math.min(curve.length, i + radius + 1)
    const media = (acc[hi] - acc[lo]) / (hi - lo)
    out[i] = Math.max(0, curve[i] - media)
  }
  return out
}

/**
 * Tempo y fase a partir de la curva de golpes.
 *
 * Autocorrelación pura sobre los desfases que caen dentro del rango de tempos,
 * reforzada con sus MÚLTIPLOS: un pulso de verdad se repite también al doble y
 * al triple de distancia, así que sumar esos desfases separa el pulso real de
 * sus divisiones (que correlacionan bien, pero solo consigo mismas).
 */
export function estimateTempo(curve: Float32Array, fps: number = ONSET_FPS): TempoEstimate {
  const afilada = sharpen(curve, Math.round(fps * 0.4))
  const n = afilada.length

  const lagMin = Math.max(2, Math.floor((60 / MAX_BPM) * fps))
  const lagMax = Math.min(n - 1, Math.ceil((60 / MIN_BPM) * fps))
  if (n < lagMax * 3) {
    // Menos de tres pulsos lentos no da para votar nada.
    return { bpm: 120, offset: 0, confidence: 0 }
  }

  const puntuar = (lag: number): number => {
    let suma = 0
    let peso = 0
    // El pulso, su doble y su triple. Los pesos bajan porque cuanto más lejos
    // se mira, más se nota cualquier deriva de tempo del tema.
    for (const [mult, w] of [
      [1, 1],
      [2, 0.6],
      [3, 0.35],
    ] as const) {
      const l = lag * mult
      if (l >= n) break
      let ac = 0
      for (let i = 0; i + l < n; i++) ac += afilada[i] * afilada[i + l]
      suma += (ac / (n - l)) * w
      peso += w
    }
    return peso ? suma / peso : 0
  }

  const scores = new Float64Array(lagMax + 1)
  let mejorLag = lagMin
  let mejor = -1
  let total = 0
  let cuenta = 0
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const s = puntuar(lag)
    scores[lag] = s
    total += s
    cuenta++
    if (s > mejor) {
      mejor = s
      mejorLag = lag
    }
  }

  const media = cuenta ? total / cuenta : 0
  // Cuánto sobresale el pico sobre el fondo: en un tema sin pulso la curva de
  // puntuaciones es casi plana y esto se va a cero.
  const confidence = mejor > 0 ? Math.max(0, Math.min(1, (mejor - media) / mejor)) : 0

  const grueso = fixOctave(afilada, refineLag(scores, mejorLag, lagMin, lagMax), fps)
  const period = refinePeriod(afilada, grueso)
  const bpm = (60 * fps) / period
  return { bpm: Math.round(bpm * 10) / 10, offset: bestPhase(afilada, period) / fps, confidence }
}

/**
 * Ajuste fino del periodo: se prueba una horquilla estrecha alrededor del
 * estimado y se queda el que hace que la rejilla cuadre mejor con los golpes
 * A LO LARGO DE TODO EL TEMA.
 *
 * La autocorrelación mide "cada cuánto se parece la señal a sí misma", que no
 * es exactamente lo que se quiere: aquí se optimiza directamente la propiedad
 * que importa, que la rejilla no se despegue. Con un tema de cuatro minutos, un
 * error del 0,2 % —invisible en el número— es medio segundo de deriva al final.
 *
 * Cuesta una pasada por la curva por candidato, o sea nada comparado con la FFT
 * que ya se ha hecho para llegar hasta aquí.
 */
function refinePeriod(curve: Float32Array, period: number): number {
  const RANGO = 0.02 // ±2 %: el grueso ya no se equivoca más que eso
  const PASOS = 400 // resolución ~0,01 %

  let mejorPeriodo = period
  let mejor = -1
  for (let i = 0; i <= PASOS; i++) {
    const candidato = period * (1 - RANGO + (2 * RANGO * i) / PASOS)
    if (candidato < 2) continue
    const energia = gridEnergy(curve, bestPhase(curve, candidato), candidato)
    if (energia > mejor) {
      mejor = energia
      mejorPeriodo = candidato
    }
  }
  return mejorPeriodo
}

/**
 * Afina el pico de la autocorrelación por debajo del fotograma, con una
 * parábola por sus dos vecinos.
 *
 * Sin esto el periodo solo puede ser un número ENTERO de fotogramas, y a 100
 * fps eso son escalones de ~1,6 BPM alrededor de 140: se detectaría 139,5 en
 * vez de 140. Parece un detalle y no lo es — un 0,4 % de error son casi nueve
 * décimas de segundo de deriva al final de un tema de cuatro minutos, o sea un
 * LFO que empieza clavado al beat y acaba visiblemente despegado.
 */
function refineLag(scores: Float64Array, lag: number, lagMin: number, lagMax: number): number {
  if (lag <= lagMin || lag >= lagMax) return lag
  const izq = scores[lag - 1]
  const centro = scores[lag]
  const der = scores[lag + 1]
  const denominador = izq - 2 * centro + der
  // Denominador ~0 = tres puntos en línea: no hay pico que afinar.
  if (!Number.isFinite(denominador) || Math.abs(denominador) < 1e-12) return lag
  const delta = (0.5 * (izq - der)) / denominador
  // La corrección de una parábola por tres puntos vive en ±0,5 muestras; si
  // sale de ahí es que el máximo no era ese y el ajuste no vale.
  return Math.abs(delta) <= 0.5 ? lag + delta : lag
}

/** Energía media de la curva en una rejilla de periodo `period` desde `offset`. */
function gridEnergy(curve: Float32Array, offset: number, period: number): number {
  let suma = 0
  let n = 0
  for (let t = offset; t < curve.length - 1; t += period) {
    const i = Math.floor(t)
    const frac = t - i
    suma += (curve[i] ?? 0) * (1 - frac) + (curve[i + 1] ?? 0) * frac
    n++
  }
  return n ? suma / n : 0
}

/**
 * Corrige el fallo de OCTAVA: decidir si el pulso es el encontrado o el doble.
 *
 * La autocorrelación no puede distinguirlos, y no por falta de precisión: los
 * golpes de un tema a 174 caen exactamente en los mismos sitios que los de uno
 * a 87, más los de en medio. Las dos respuestas correlacionan igual de bien.
 *
 * Lo que sí las distingue es mirar el CONTRATIEMPO. Con la rejilla puesta a 87,
 * si en los puntos intermedios hay tanta energía como en los de la rejilla, es
 * que allí también había golpes y el pulso real es el de 174. Si están vacíos,
 * el tema va de verdad a 87.
 *
 * Es mejor que el atajo habitual —empujar el resultado hacia una franja
 * "normal" de BPM— porque eso arregla el drum and bass rompiendo el hip-hop
 * lento: es un sesgo, no una medida. Esto mira el audio.
 *
 * El tope de `MAX_BPM` es la red de seguridad: un tema con charles a corcheas
 * tiene contratiempo cargado y querría doblar sin parar.
 */
function fixOctave(curve: Float32Array, lag: number, fps: number): number {
  let period = lag
  // Como mucho dos duplicaciones: más allá ya no se está midiendo el pulso.
  for (let i = 0; i < 2; i++) {
    const doble = (60 * fps) / (period / 2)
    if (doble > MAX_BPM) break

    const offset = bestPhase(curve, period)
    const enTiempo = gridEnergy(curve, offset, period)
    const aContratiempo = gridEnergy(curve, offset + period / 2, period)
    if (enTiempo <= 0 || aContratiempo < enTiempo * OFFBEAT_RATIO) break

    period /= 2
  }
  return period
}

/**
 * Dónde cae el primer pulso: el desplazamiento de la rejilla que más golpes
 * pilla.
 *
 * OJO con lo que esto NO es: encuentra los PULSOS, no el "1" del compás. Saber
 * cuál de cada cuatro pulsos abre el compás es un problema bastante más duro
 * (armonía, repetición, dónde entra el bombo) y no se intenta aquí. Para el LFO
 * da igual mientras la rejilla esté enganchada al pulso; para cuadrar un
 * compás a mano está el mando de la interfaz.
 */
export function bestPhase(curve: Float32Array, period: number): number {
  const n = curve.length
  if (period < 1 || n === 0) return 0

  let mejorOffset = 0
  let mejor = -1
  const pasos = Math.max(1, Math.round(period))
  for (let o = 0; o < pasos; o++) {
    let suma = 0
    for (let t = o; t < n; t += period) {
      // Se reparte entre las dos muestras vecinas: el periodo no es entero y
      // redondear metería un error de hasta medio fotograma en cada pulso.
      const i = Math.floor(t)
      const frac = t - i
      suma += (curve[i] ?? 0) * (1 - frac) + (curve[i + 1] ?? 0) * frac
    }
    if (suma > mejor) {
      mejor = suma
      mejorOffset = o
    }
  }
  return mejorOffset
}

/**
 * Analiza un audio decodificado entero. Devuelve el tempo propuesto.
 *
 * Cede el hilo cada pocos miles de fotogramas: son unos cuantos cientos de
 * millones de operaciones y hacerlas de una tirada congela la pestaña justo
 * cuando el usuario acaba de soltar un fichero y espera ver algo. La Fase 2.5
 * se lo lleva a un Worker y entonces esto sobra.
 */
export async function analyzeTempo(buffer: AudioBuffer): Promise<TempoEstimate> {
  const mono = toMono(buffer)
  const curve = await onsetCurveAsync(mono, buffer.sampleRate)
  return estimateTempo(curve)
}

/** `onsetCurve` troceada, para no bloquear la interfaz. */
async function onsetCurveAsync(
  samples: Float32Array,
  sampleRate: number,
): Promise<Float32Array> {
  const fps = ONSET_FPS
  const hop = Math.max(1, Math.round(sampleRate / fps))
  const porTrozo = fps * 20 // 20 segundos de audio por tanda
  const total = Math.max(1, Math.floor((samples.length - WINDOW) / hop))

  const trozos: Float32Array[] = []
  for (let desde = 0; desde < total; desde += porTrozo) {
    const hasta = Math.min(total, desde + porTrozo)
    // Se solapa una ventana con el trozo anterior para que el flujo espectral
    // no vea un salto artificial en la costura.
    const inicio = Math.max(0, desde * hop - WINDOW)
    const fin = Math.min(samples.length, hasta * hop + WINDOW)
    const parcial = onsetCurve(samples.subarray(inicio, fin), sampleRate, fps)
    // La primera muestra de cada trozo no tiene "anterior" con la que comparar:
    // sale un pico falso que se descarta.
    trozos.push(parcial.subarray(desde === 0 ? 0 : 1))
    await new Promise((r) => setTimeout(r, 0))
  }

  const largo = trozos.reduce((n, t) => n + t.length, 0)
  const out = new Float32Array(largo)
  let cursor = 0
  for (const t of trozos) {
    out.set(t, cursor)
    cursor += t.length
  }
  return out
}
