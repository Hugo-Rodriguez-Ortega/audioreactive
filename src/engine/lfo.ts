/**
 * La señal de un LFO: una FUNCIÓN del tiempo de canción, sin estado.
 *
 * Esto es lo más importante del fichero y conviene no deshacerlo. El oscilador
 * no se "arranca" ni acumula fase fotograma a fotograma: se calcula entera
 * desde el instante de la canción. De ahí salen gratis cuatro cosas que con un
 * oscilador con estado costarían sangre:
 *
 *  - pausar y reanudar no lo desincroniza de nada;
 *  - un scrub en la línea de tiempo cae exactamente donde tiene que caer;
 *  - el render offline da EXACTAMENTE lo mismo que la vista previa, porque el
 *    exportador le pasa el mismo instante de canción que se estaba viendo;
 *  - se puede testear sin motor, sin WebGL y sin reloj.
 *
 * El precio es que hay que tener el tiempo de canción a mano en cada fotograma.
 * Es el mismo trato que ya se hizo con los vídeos, que se colocan por módulo
 * del tiempo de audio en vez de dejarlos correr por su cuenta.
 */

import type { Lfo, LfoPoint, Tempo } from '../store/tree'

/** Segundos que dura un ciclo completo del LFO. */
export function cycleSeconds(lfo: Lfo, tempo: Tempo): number {
  if (!lfo.sync) return 1 / Math.max(0.01, lfo.hz)
  // Un compás = pulsos por compás × duración del pulso.
  const beat = 60 / Math.max(1, tempo.bpm)
  const bar = beat * Math.max(1, tempo.beatsPerBar)
  return bar * Math.max(1 / 64, lfo.division)
}

/**
 * Posición dentro del ciclo (0..1) en un instante de la canción.
 *
 * El origen es `tempo.offset`, o sea el primer pulso: así el ciclo empieza
 * donde empieza la música y no donde empieza el fichero. Un tema con dos
 * segundos de silencio delante tendría, si no, todos los LFOs corridos.
 */
export function lfoPhase(lfo: Lfo, tempo: Tempo, songTime: number): number {
  const period = cycleSeconds(lfo, tempo)
  const desde = songTime - (lfo.sync ? tempo.offset : 0)
  const bruta = desde / period + lfo.phase / 100
  // Módulo POSITIVO: antes del primer pulso el tiempo es negativo y `%` en
  // JavaScript conserva el signo, lo que daría fases negativas y ondas rotas
  // justo en la entrada del tema.
  return bruta - Math.floor(bruta)
}

/**
 * Ruido reproducible para el *sample & hold*.
 *
 * Hash entero (FNV-1a mezclado) sobre el id del LFO y el número de ciclo, no
 * `Math.random()`: el mismo proyecto tiene que verse igual en cada carga y en
 * cada máquina, o el golden frame deja de existir y dos exports del mismo
 * montaje no coinciden.
 */
function hash(seed: number, step: number): number {
  let h = (seed ^ Math.imul(step + 0x9e3779b9, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x2545f491) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff
}

/** Semilla estable a partir del id del LFO (FNV-1a). */
export function seedOf(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/**
 * La curva dibujada a mano, en una fase de 0 a 1. Periódica: entre el último
 * punto y el primero se interpola cruzando el final del ciclo, así que el
 * dibujo enlaza consigo mismo y no salta al volver a empezar. Lineal entre
 * puntos: lo que se dibuja es lo que se mueve.
 */
export function customWave(points: readonly LfoPoint[] | undefined, phase: number): number {
  if (!points || points.length === 0) return 0
  if (points.length === 1) return points[0].y
  const n = points.length
  let i = -1
  for (let j = 0; j < n; j++) if (points[j].x <= phase) i = j
  // Antes del primero o después del último: el tramo que cruza el final.
  const a = i < 0 ? { x: points[n - 1].x - 1, y: points[n - 1].y } : points[i]
  const b = i < 0 ? points[0] : i === n - 1 ? { x: points[0].x + 1, y: points[0].y } : points[i + 1]
  const ancho = b.x - a.x
  if (!(ancho > 0)) return a.y
  return a.y + ((phase - a.x) / ancho) * (b.y - a.y)
}

/**
 * La forma de CUALQUIER onda muestreada en `n` puntos: con eso nace una curva
 * dibujada a mano, para no empezar de cero al pasar a ella.
 */
export function sampleWave(lfo: Lfo, n = 24): LfoPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const x = i / n
    return { x, y: waveAt(lfo, x, 0) }
  })
}

/** La onda cruda, siempre de 0 a 1, evaluada en una fase de 0 a 1. */
function waveAt(lfo: Lfo, phase: number, cycle: number): number {
  switch (lfo.wave) {
    case 'custom':
      return customWave(lfo.points, phase)
    case 'sine':
      // Arranca en 0, sube y vuelve: un seno desplazado, no un coseno. Al
      // empezar el compás el mando está en su base, que es lo que se espera.
      return 0.5 - Math.cos(phase * Math.PI * 2) / 2
    case 'triangle':
      return 1 - Math.abs(phase * 2 - 1)
    case 'ramp':
      return phase
    case 'saw':
      return 1 - phase
    case 'square':
      return phase < 0.5 ? 1 : 0
    case 'random':
      // Un valor por ciclo, sostenido: el salto cae justo en el golpe.
      return hash(seedOf(lfo.id), cycle)
    case 'drift': {
      /*
        El mismo ruido, pero INTERPOLADO entre el valor de este ciclo y el del
        siguiente en vez de saltar. Es la diferencia entre un mando que pega
        tirones al compás y uno que deambula: sirve para lo orgánico —una
        cámara que respira, un color que va y viene— donde `random` resulta
        mecánico.

        La curva suavizada (`3t² − 2t³`, el smoothstep de toda la vida) importa
        más de lo que parece: con interpolación lineal, la VELOCIDAD salta en
        cada cambio de ciclo y se ve un pico en cada compás, justo lo que se
        quería quitar. Así llega y sale de cada valor con velocidad cero.

        Sigue sin tener estado, como el resto: se calcula entero desde el
        instante de la canción, así que pausar no lo desincroniza y el export
        coincide con la preview.
      */
      const semilla = seedOf(lfo.id)
      const t = phase * phase * (3 - 2 * phase)
      return hash(semilla, cycle) * (1 - t) + hash(semilla, cycle + 1) * t
    }
  }
}

/**
 * Señal del LFO en un instante: 0..1 si es unipolar, −1..1 si es bipolar.
 *
 * El signo importa aguas abajo: `modulate` suma `señal · sensibilidad · recorrido`
 * al valor base, así que una señal negativa mueve el mando hacia ABAJO desde su
 * base sin que haya que tocar nada más. Es exactamente lo que no puede hacer la
 * señal del sonido, que solo va de 0 a 1 y siempre empuja hacia el mismo lado.
 */
export function lfoSignal(lfo: Lfo, tempo: Tempo, songTime: number): number {
  const period = cycleSeconds(lfo, tempo)
  const desde = songTime - (lfo.sync ? tempo.offset : 0)
  const bruta = desde / period + lfo.phase / 100
  const cycle = Math.floor(bruta)
  const phase = bruta - cycle

  const nivel = waveAt(lfo, phase, cycle)
  return lfo.bipolar ? nivel * 2 - 1 : nivel
}

/** El LFO al que apunta una modulación, o `null` si ya no existe. */
export function findLfo(lfos: readonly Lfo[], id: string): Lfo | null {
  return lfos.find((l) => l.id === id) ?? null
}

/**
 * Divisiones que ofrece el selector de velocidad, en compases por ciclo.
 *
 * De lento a rápido, y cada escalón es la MITAD del anterior: así "el doble de
 * rápido" es bajar una posición, que es como se piensa cuando estás montando
 * algo con música. Los puntillos y tresillos van aparte para no llenar la lista
 * de opciones raras que casi nunca se usan.
 */
export const DIVISIONS: { value: number; label: string }[] = [
  { value: 8, label: '8 compases' },
  { value: 4, label: '4 compases' },
  { value: 2, label: '2 compases' },
  { value: 1, label: '1 compás' },
  { value: 1 / 2, label: '1/2' },
  { value: 1 / 3, label: '1/2 tresillo' },
  { value: 1 / 4, label: '1/4' },
  { value: 1 / 6, label: '1/4 tresillo' },
  { value: 1 / 8, label: '1/8' },
  { value: 1 / 12, label: '1/8 tresillo' },
  { value: 1 / 16, label: '1/16' },
]

/**
 * La división del doble (o la mitad) de rápida, saltando las variantes de
 * tresillo: duplicar la velocidad de una onda binaria no debe dejarte en un
 * tresillo, que es otro sitio del compás.
 */
export function stepDivision(division: number, faster: boolean): number {
  const binarias = [8, 4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16]
  const objetivo = faster ? division / 2 : division * 2
  // La más cercana de la lista, para que un tresillo caiga en algo con sentido.
  let mejor = binarias[0]
  for (const d of binarias) {
    if (Math.abs(Math.log2(d) - Math.log2(objetivo)) < Math.abs(Math.log2(mejor) - Math.log2(objetivo))) {
      mejor = d
    }
  }
  return mejor
}
