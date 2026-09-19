import type { Keyframe, NumberParam, ParamState } from './tree'

/**
 * Keyframes: el valor BASE de un mando cambiando a lo largo de la canción
 * (punto 9 del plan, 2026-09-19).
 *
 * Animan la base y no son una fuente de modulación más: así un mando puede
 * estar animado Y seguir reaccionando al sonido o a su LFO, que se suma encima
 * igual que siempre. Es lo que hace After Effects con un valor animado y una
 * expresión, y lo que evita tener que elegir entre animar el zoom o que lata
 * con el bombo.
 *
 * Todo es una FUNCIÓN del tiempo de canción, sin estado: pausar, hacer scrub y
 * exportar dan exactamente lo mismo. Todo aquí es puro y se prueba sin motor.
 */

/** Dos keyframes a menos de esto son el mismo (medio fotograma a 60 fps). */
export const KEY_EPSILON = 1 / 120

/** Suavizado de Hermite (entra y sale de cada keyframe con velocidad cero). */
const suave = (u: number) => u * u * (3 - 2 * u)

/**
 * El valor en `t`. Antes del primero y después del último se queda en el valor
 * del extremo; entre dos, interpola según la curva del de la IZQUIERDA (la que
 * «sale» de él), como en cualquier editor.
 */
export function valueAt(keys: readonly Keyframe[], t: number): number {
  const n = keys.length
  if (n === 0) return 0
  if (t <= keys[0].t) return keys[0].v
  if (t >= keys[n - 1].t) return keys[n - 1].v
  // Búsqueda binaria: un mando animado puede tener cientos de keyframes.
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo]
  const b = keys[hi]
  if (a.ease === 'hold') return a.v
  const u = (t - a.t) / (b.t - a.t)
  const w = a.ease === 'smooth' ? suave(u) : u
  return a.v + (b.v - a.v) * w
}

/** La base del mando en `t`: la animada si tiene keyframes, la fija si no. */
export function baseAt(p: NumberParam, t: number): number {
  return p.keys && p.keys.length ? valueAt(p.keys, t) : p.base
}

/** El índice del keyframe que cae en `t`, o -1. */
export function keyIndexAt(keys: readonly Keyframe[], t: number): number {
  return keys.findIndex((k) => Math.abs(k.t - t) <= KEY_EPSILON)
}

/**
 * Pone (o sustituye) el keyframe de `t` con el valor `v`. Devuelve una lista
 * nueva y ordenada; la curva de un keyframe que se sustituye se conserva.
 */
export function setKeyAt(keys: readonly Keyframe[], t: number, v: number): Keyframe[] {
  const i = keyIndexAt(keys, t)
  if (i >= 0) return keys.map((k, j) => (j === i ? { ...k, v } : k))
  return [...keys, { t, v, ease: 'linear' as const }].sort((a, b) => a.t - b.t)
}

/** Quita el keyframe de `t`, si lo hay. */
export function removeKeyAt(keys: readonly Keyframe[], t: number): Keyframe[] {
  const i = keyIndexAt(keys, t)
  return i < 0 ? [...keys] : keys.filter((_, j) => j !== i)
}

/**
 * Mueve el keyframe de `from` a `to`. Si en `to` ya había otro, el que llega lo
 * sustituye (dos keyframes en el mismo instante no significan nada). Sin
 * keyframe en `from`, la lista no cambia.
 */
export function moveKeyTime(keys: readonly Keyframe[], from: number, to: number): Keyframe[] {
  const i = keyIndexAt(keys, from)
  if (i < 0) return [...keys]
  const movido = { ...keys[i], t: Math.max(0, to) }
  return [...keys.filter((k, j) => j !== i && Math.abs(k.t - movido.t) > KEY_EPSILON), movido].sort(
    (a, b) => a.t - b.t,
  )
}

/** Como `moveKeyTime`, pero deja el original: DUPLICA el keyframe de `from` en `to`. */
export function copyKeyTime(keys: readonly Keyframe[], from: number, to: number): Keyframe[] {
  const i = keyIndexAt(keys, from)
  if (i < 0) return [...keys]
  const copia = { ...keys[i], t: Math.max(0, to) }
  if (Math.abs(copia.t - keys[i].t) <= KEY_EPSILON) return [...keys]
  return [...keys.filter((k) => Math.abs(k.t - copia.t) > KEY_EPSILON), copia].sort((a, b) => a.t - b.t)
}

/** El keyframe anterior o siguiente a `t` (para saltar de uno a otro). */
export function neighbourKey(
  keys: readonly Keyframe[],
  t: number,
  dir: -1 | 1,
): Keyframe | null {
  if (dir < 0) {
    for (let i = keys.length - 1; i >= 0; i--) if (keys[i].t < t - KEY_EPSILON) return keys[i]
    return null
  }
  for (const k of keys) if (k.t > t + KEY_EPSILON) return k
  return null
}

/**
 * Escribir un valor en un mando, en el instante `t`.
 *
 * Si el mando está animado, se graba un keyframe ahí (auto-key: mover un mando
 * animado es animarlo); si no, cambia su base como siempre. Es la regla que
 * siguen todos los caminos que escriben un valor —deslizador, número, arrastre
 * en el lienzo, asas—, para que ninguno pise la animación sin querer.
 */
export function writeValue(p: ParamState, t: number, v: number): ParamState {
  if (p.kind !== 'number') return p
  if (p.keys && p.keys.length) return { ...p, keys: setKeyAt(p.keys, t, v) }
  return { ...p, base: v }
}

/**
 * Pone o quita un keyframe en `t` (el rombo del panel).
 *
 * El primero se crea con el valor que el mando tiene ahora. Al quitar el
 * último, el mando deja de estar animado y se queda FIJO en el valor que
 * tenía: sin animación a la que volver, lo que se ve no debe saltar.
 */
export function toggleKey(p: ParamState, t: number): ParamState {
  if (p.kind !== 'number') return p
  const keys = p.keys ?? []
  if (keyIndexAt(keys, t) >= 0) {
    const resto = removeKeyAt(keys, t)
    if (resto.length) return { ...p, keys: resto }
    const { keys: _fuera, ...fijo } = p
    return { ...fijo, base: valueAt(keys, t) }
  }
  return { ...p, keys: setKeyAt(keys, t, baseAt(p, t)) }
}

/** Completa una lista de keyframes guardada: ordenada, sin duplicados ni basura. */
export function normalizeKeys(raw: unknown): Keyframe[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const limpios = raw
    .filter(
      (k): k is Keyframe =>
        typeof k === 'object' &&
        k !== null &&
        Number.isFinite((k as Keyframe).t) &&
        Number.isFinite((k as Keyframe).v),
    )
    .map((k) => ({
      t: Math.max(0, k.t),
      v: k.v,
      ease: k.ease === 'hold' || k.ease === 'smooth' ? k.ease : ('linear' as const),
    }))
    .sort((a, b) => a.t - b.t)
  const unicos: Keyframe[] = []
  for (const k of limpios) {
    if (unicos.length && Math.abs(unicos[unicos.length - 1].t - k.t) <= KEY_EPSILON) continue
    unicos.push(k)
  }
  return unicos.length ? unicos : undefined
}

/**
 * De dónde sale «ahora» al editar: la cabeza de reproducción.
 *
 * El store no conoce el motor de audio (y no debe: es lo que deja probarlo sin
 * navegador), así que quien arranca la aplicación registra aquí la fuente. Sin
 * registrar, es 0.
 */
let fuenteCabeza: () => number = () => 0
export function setPlayheadSource(fn: () => number) {
  fuenteCabeza = fn
}
export function playhead(): number {
  return fuenteCabeza()
}
