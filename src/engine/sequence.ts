/**
 * The Sequence effect's maths: which child is shown after so many changes.
 *
 * PURE on purpose, like `shaping.ts`: no PixiJS, no store, so it can be tested
 * in plain Node. Where the changes fall comes from `groupHistory.ts`.
 */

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
