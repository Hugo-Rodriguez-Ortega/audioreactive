/**
 * Qué fotograma del vídeo toca en cada instante de la canción.
 *
 * Todo lo de aquí es una FUNCIÓN del tiempo de canción, sin estado, y no por
 * elegancia: es lo que hace que arrastrar la cabeza caiga siempre en el mismo
 * sitio, que cada pasada del bucle se vea igual y que el vídeo exportado
 * coincida con la vista previa. El motor ya trataba así los vídeos —posición por
 * módulo del tiempo de audio, nunca un reloj aparte— y esto lo respeta.
 *
 * Vive fuera de `VisualEngine` porque el motor necesita WebGL para existir y
 * esto es aritmética: aquí se puede probar de verdad.
 */

import type { Tempo, VideoClip } from '../store/tree'

/** Módulo siempre positivo (el `%` de JavaScript conserva el signo). */
export function positiveMod(value: number, span: number): number {
  if (!(span > 0)) return 0
  return ((value % span) + span) % span
}

/** Duración de un compás en segundos. */
export function barSeconds(tempo: Tempo): number {
  const beat = 60 / Math.max(1, tempo.bpm)
  return beat * Math.max(1, tempo.beatsPerBar)
}

/**
 * El tramo del vídeo que se repite, resuelto a segundos y acotado al clip.
 *
 * Sin `clip` se devuelve el vídeo entero, que es el comportamiento de siempre.
 *
 * Los recortes importan más de lo que parece: un tramo que empiece más allá del
 * final del vídeo, o de longitud cero, dejaría la posición en `NaN` y el vídeo
 * se quedaría en negro sin decir por qué. Y la longitud en compases depende del
 * BPM, que el usuario puede cambiar en cualquier momento a un valor que ya no
 * cabe en el clip.
 */
export function clipRange(
  clip: VideoClip | null,
  tempo: Tempo,
  duration: number,
): { start: number; length: number } {
  if (!(duration > 0)) return { start: 0, length: 0 }
  if (!clip) return { start: 0, length: duration }

  // El arranque nunca puede pegarse al final: hay que dejar sitio para el tramo.
  const start = Math.max(0, Math.min(clip.start, Math.max(0, duration - 0.05)))
  const pedida = clip.unit === 'bars' ? clip.length * barSeconds(tempo) : clip.length
  // Lo que quede de vídeo por delante manda: un tramo de 4 compases sobre un
  // clip de 2 segundos se queda en 2 segundos en vez de repetir en negro.
  const length = Math.max(0.05, Math.min(pedida, duration - start))
  return { start, length }
}

/**
 * Posición dentro de un tramo de longitud `length` que va y vuelve (A→B→A).
 *
 * Un ciclo completo son DOS pasadas: la ida ocupa `[0, length)` y la vuelta
 * recorre el mismo camino al revés. Los extremos no se repiten ni saltan: al
 * llegar a B se da la vuelta desde B, que es lo que quita el corte.
 */
export function pingPongAt(t: number, length: number): number {
  if (!(length > 0)) return 0
  const p = positiveMod(t, length * 2)
  return p < length ? p : length * 2 - p
}

/** ¿Va de vuelta (B→A) en este instante? Lo necesita el motor, que no puede
 * reproducir un vídeo hacia atrás y tiene que buscar el fotograma a mano. */
export function isPingPongReturn(t: number, length: number): boolean {
  if (!(length > 0)) return false
  return positiveMod(t, length * 2) >= length
}

/**
 * Instante del VÍDEO que corresponde a un instante de la CANCIÓN.
 *
 * `loopStart` es el origen: el arranque del bucle del audio, si está activo. Que
 * el tramo cuelgue de ahí es lo que anida los dos bucles — cuando el bucle padre
 * vuelve al principio, el tramo del vídeo también.
 *
 * Con `pingPong`, el tramo se recorre de ida y vuelta en vez de volver de golpe
 * al principio. Sigue siendo una función del tiempo de canción, así que el
 * export sale exacto igual que con el bucle de siempre.
 */
export function videoTimeAt(
  songTime: number,
  loopStart: number,
  clip: VideoClip | null,
  tempo: Tempo,
  duration: number,
  pingPong = false,
): number {
  const { start, length } = clipRange(clip, tempo, duration)
  if (length <= 0) return 0
  const t = songTime - loopStart
  return start + (pingPong ? pingPongAt(t, length) : positiveMod(t, length))
}
