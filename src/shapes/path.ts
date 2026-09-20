import type { PathPoint } from '../store/tree'

/**
 * The geometry of a PATH (`path` shape layer, 2026-09-19): from the points
 * marked with the pen to the line that gets drawn.
 *
 * It is all pure and in document units (% of the stage's short side, with the
 * layer's centre at the origin): it is tested with no PixiJS.
 */

/** Steps per segment when smoothing: plenty for the straight bits not to show. */
const PASOS = 16

/** A Catmull-Rom point between `b` and `c`, with `a` and `d` as neighbours. */
function catmull(a: PathPoint, b: PathPoint, c: PathPoint, d: PathPoint, u: number): PathPoint {
  const u2 = u * u
  const u3 = u2 * u
  const f = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  return { x: f(a.x, b.x, c.x, d.x), y: f(a.y, b.y, c.y, d.y) }
}

/**
 * The sampled line. With `suavizado` 0 it is the straight segments between the
 * points; with 1, a Catmull-Rom curve that passes THROUGH the points (what you
 * mark is where the line goes, which is what you expect without having to
 * handle Bézier handles). In between, a blend of the two.
 */
export function samplePath(puntos: readonly PathPoint[], cerrado: boolean, suavizado: number): PathPoint[] {
  const n = puntos.length
  if (n < 2) return puntos.map((p) => ({ ...p }))
  const s = Math.max(0, Math.min(1, suavizado))
  const at = (i: number) =>
    cerrado ? puntos[((i % n) + n) % n] : puntos[Math.max(0, Math.min(n - 1, i))]
  const segmentos = cerrado ? n : n - 1
  const out: PathPoint[] = []
  for (let i = 0; i < segmentos; i++) {
    const b = at(i)
    const c = at(i + 1)
    const pasos = s > 0 ? PASOS : 1
    for (let k = 0; k < pasos; k++) {
      const u = k / pasos
      const recto = { x: b.x + (c.x - b.x) * u, y: b.y + (c.y - b.y) * u }
      if (s === 0) {
        out.push(recto)
        continue
      }
      const curvo = catmull(at(i - 1), b, c, at(i + 2), u)
      out.push({ x: recto.x + (curvo.x - recto.x) * s, y: recto.y + (curvo.y - recto.y) * s })
    }
  }
  // The end: the last point, or the first one again if it is closed.
  out.push({ ...at(cerrado ? n : n - 1) })
  return out
}

/** Cumulative lengths along a sampled line. */
function acumuladas(linea: readonly PathPoint[]): number[] {
  const l = [0]
  for (let i = 1; i < linea.length; i++) {
    l.push(l[i - 1] + Math.hypot(linea[i].x - linea[i - 1].x, linea[i].y - linea[i - 1].y))
  }
  return l
}

/** The stretch of line between fractions `a` and `b` (0..1) of its length. */
function tramo(linea: readonly PathPoint[], largos: number[], a: number, b: number): PathPoint[] {
  const total = largos[largos.length - 1]
  const la = a * total
  const lb = b * total
  const punto = (l: number): PathPoint => {
    let i = 1
    while (i < largos.length - 1 && largos[i] < l) i++
    const tramoLargo = largos[i] - largos[i - 1]
    const u = tramoLargo > 0 ? (l - largos[i - 1]) / tramoLargo : 0
    return {
      x: linea[i - 1].x + (linea[i].x - linea[i - 1].x) * u,
      y: linea[i - 1].y + (linea[i].y - linea[i - 1].y) * u,
    }
  }
  const out = [punto(la)]
  for (let i = 0; i < linea.length; i++) if (largos[i] > la && largos[i] < lb) out.push(linea[i])
  out.push(punto(lb))
  return out
}

/**
 * What is visible of the OUTLINE with trimming and offset applied (After
 * Effects' «trim paths»). It returns one or two polylines: on a closed path the
 * window can wrap around past the starting point.
 *
 * `inicio`, `fin` and `desplazamiento` are in % (0..100). With the offset
 * modulated by the sound, the line runs along the path in time.
 */
export function trimPath(
  linea: readonly PathPoint[],
  cerrado: boolean,
  inicio: number,
  fin: number,
  desplazamiento: number,
): PathPoint[][] {
  if (linea.length < 2) return []
  const largos = acumuladas(linea)
  if (!(largos[largos.length - 1] > 0)) return []
  let a = Math.min(inicio, fin) / 100
  let b = Math.max(inicio, fin) / 100
  if (b - a <= 0) return []
  const d = desplazamiento / 100
  if (!cerrado) {
    // Open: the window moves but does not wrap; whatever leaves is not seen.
    a = Math.max(0, Math.min(1, a + d))
    b = Math.max(0, Math.min(1, b + d))
    return b - a > 1e-6 ? [tramo(linea, largos, a, b)] : []
  }
  if (b - a >= 1) return [linea.map((p) => ({ ...p }))]
  a = (((a + d) % 1) + 1) % 1
  b = a + (Math.max(inicio, fin) - Math.min(inicio, fin)) / 100
  if (b <= 1) return [tramo(linea, largos, a, b)]
  return [tramo(linea, largos, a, 1), tramo(linea, largos, 0, b - 1)]
}

/** Where on a segment the point `p` falls, clamped to its ends, and how far it is. */
function proyectar(a: PathPoint, b: PathPoint, p: PathPoint): { punto: PathPoint; dist: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const largo2 = dx * dx + dy * dy
  const u = largo2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / largo2)) : 0
  const punto = { x: a.x + dx * u, y: a.y + dy * u }
  return { punto, dist: Math.hypot(p.x - punto.x, p.y - punto.y) }
}

/**
 * The point of the drawn line closest to `objetivo`, and which control points it
 * falls between.
 *
 * It is what lets a point be inserted in the middle of a stretch: the pen has to
 * offer the spot on the line that is under the cursor, not the one on the
 * straight segment joining two control points — with smoothing the two are not
 * the same place, and inserting on the straight one would make the line jump.
 *
 * `segmento` is the index of the control point the new one goes AFTER, so
 * inserting is splicing at `segmento + 1`. On a closed path the last segment
 * joins the last point with the first, and then `segmento` is the last index:
 * splicing at `segmento + 1` is appending at the end, which is the right place.
 */
export function nearestOnPath(
  puntos: readonly PathPoint[],
  cerrado: boolean,
  suavizado: number,
  objetivo: PathPoint,
): { segmento: number; punto: PathPoint; dist: number } | null {
  const n = puntos.length
  if (n < 2) return null
  const linea = samplePath(puntos, cerrado, suavizado)
  if (linea.length < 2) return null
  // Samples per control segment: the same split `samplePath` makes, so a sample
  // can be traced back to the two points it was born between.
  const porSegmento = suavizado > 0 ? PASOS : 1
  let mejor: { segmento: number; punto: PathPoint; dist: number } | null = null
  const segmentos = cerrado ? n : n - 1
  for (let i = 0; i < linea.length - 1; i++) {
    const { punto, dist } = proyectar(linea[i], linea[i + 1], objetivo)
    if (mejor && dist >= mejor.dist) continue
    // The last sample closes the line and belongs to the last segment.
    const segmento = Math.min(segmentos - 1, Math.floor(i / porSegmento))
    mejor = { segmento, punto, dist }
  }
  return mejor
}

/** The points with a new one inserted after `segmento` (see `nearestOnPath`). */
export function insertPoint(
  puntos: readonly PathPoint[],
  segmento: number,
  punto: PathPoint,
): PathPoint[] {
  const i = Math.max(0, Math.min(puntos.length - 1, Math.round(segmento))) + 1
  const out = puntos.map((p) => ({ ...p }))
  out.splice(i, 0, { ...punto })
  return out
}
