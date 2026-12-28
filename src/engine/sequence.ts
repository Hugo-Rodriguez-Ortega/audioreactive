/**
 * The Sequence effect's maths: where the changes fall and which child is shown.
 *
 * PURE on purpose, like `shaping.ts`: no PixiJS, no store, so it can be tested
 * in plain Node. The engine and the time maps both call these with the same
 * inputs, which is what keeps the preview and the export in step.
 */

/** The trigger's level: a control crossing it upwards is one change. */
export const SEQUENCE_LEVEL = 0.5

/**
 * The instants (seconds) at which `values` crosses `level` upwards.
 *
 * `values[i]` is the control at `i * dt`. A change needs the previous sample
 * BELOW the level and this one at or above it, so a control that sits above the
 * level does not keep firing, and each beat counts once.
 */
export function crossings(
  values: ArrayLike<number>,
  dt: number,
  level: number = SEQUENCE_LEVEL,
): Float64Array {
  const out: number[] = []
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] < level && values[i] >= level) out.push(i * dt)
  }
  return Float64Array.from(out)
}

/**
 * How many changes happened at or before `t`: the list is sorted, so this is a
 * binary search for the first change AFTER `t`.
 */
export function countAt(cuts: ArrayLike<number>, t: number): number {
  let lo = 0
  let hi = cuts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cuts[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * A small deterministic generator (mulberry32), seeded by the effect and the
 * cycle. The same project must shuffle the same way on every load, so nothing
 * here reads `Math.random()`.
 */
function generador(seed: number, ciclo: number): () => number {
  let s = (Math.floor(seed * 1e5) * 2654435761 + ciclo * 40503 + 1) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The order of the `n` children for one cycle: a shuffle, so every child shows
 * once before any repeats. Each cycle gets its own shuffle.
 */
export function barajada(n: number, seed: number, ciclo: number): number[] {
  const orden = Array.from({ length: n }, (_, i) => i)
  const azar = generador(seed, ciclo)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    ;[orden[i], orden[j]] = [orden[j], orden[i]]
  }
  return orden
}

/**
 * Which of `n` children is shown after `count` changes.
 *
 * `every` is «change every N beats»: the step is `floor(count / every)`. In
 * order, the steps walk the children one by one and wrap around. Shuffled, each
 * cycle of `n` steps is a fresh shuffle, so nothing repeats before all have shown.
 * Returns -1 when there are no children.
 */
export function childIndex(
  count: number,
  every: number,
  n: number,
  aleatorio: boolean,
  seed: number,
): number {
  if (n <= 0) return -1
  const paso = Math.floor(count / Math.max(1, every))
  const ciclo = Math.floor(paso / n)
  const posicion = paso % n
  return aleatorio ? barajada(n, seed, ciclo)[posicion] : posicion
}

/**
 * The units a group's children form, in the order they are drawn.
 *
 * A mask clips the node right below it, so the two are one image and change
 * together. Hidden children do not count, and a hidden mask does not clip
 * (`syncLevel` already treats it so). Each unit is a list of child ids.
 */
export function unidades(
  hijos: ReadonlyArray<{ id: string; visible: boolean; mascara: boolean }>,
): string[][] {
  const out: string[][] = []
  let pendiente: string[] = []
  for (const h of hijos) {
    if (!h.visible) continue
    if (pendiente.length > 0) {
      out.push([...pendiente, h.id])
      pendiente = []
    } else if (h.mascara) {
      pendiente = [h.id]
    } else {
      out.push([h.id])
    }
  }
  if (pendiente.length > 0) out.push(pendiente)
  return out
}
