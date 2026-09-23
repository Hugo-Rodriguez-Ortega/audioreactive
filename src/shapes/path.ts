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

/** A cubic Bézier segment: its two ends and the two controls in between. */
export interface Tramo {
  b: PathPoint
  c1: PathPoint
  c2: PathPoint
  c: PathPoint
}

/** Does this path have any hand-shaped point? */
export const conTiradores = (puntos: readonly PathPoint[]) =>
  puntos.some((p) => p.hIn !== undefined || p.hOut !== undefined)

/**
 * Samples per control segment.
 *
 * It is the SAME for every segment even if only one of them curves: the number
 * of samples is what lets a sample be traced back to the two points it was born
 * between (`nearestOnPath`), and with a different count per segment that sum
 * stops working.
 */
export const pasosPorSegmento = (puntos: readonly PathPoint[], suavizado: number) =>
  suavizado > 0 || conTiradores(puntos) ? PASOS : 1

/**
 * The cubic that joins `b` with `c`, which is the ONE description of the curve.
 *
 * Everything the path can be is expressed here:
 *
 * - A point with a handle uses it, and nothing else touches that side.
 * - A point with no handles is AUTOMATIC: its control is worked out from its
 *   neighbours and «Suavizado», blending the straight segment (`s` = 0) with
 *   Catmull-Rom (`s` = 1).
 *
 * The blend is done on the CONTROLS and not on the sampled points, and it comes
 * out identical: a cubic is linear in its control points, so mixing two cubics
 * that share their ends is the same as mixing their controls. That is what
 * guarantees a path saved before handles existed is drawn exactly as it was —
 * the old code blended points, this one blends controls, and the curve is the
 * same one.
 *
 * (A straight line as a cubic has its controls at a third and two thirds;
 * Catmull-Rom puts them at a sixth of the neighbours' span. Hence the numbers.)
 */
export function tramoDe(
  puntos: readonly PathPoint[],
  cerrado: boolean,
  suavizado: number,
  i: number,
): Tramo {
  const n = puntos.length
  const s = Math.max(0, Math.min(1, suavizado))
  const at = (k: number) =>
    cerrado ? puntos[((k % n) + n) % n] : puntos[Math.max(0, Math.min(n - 1, k))]
  const a = at(i - 1)
  const b = at(i)
  const c = at(i + 1)
  const d = at(i + 2)

  const c1 = b.hOut
    ? { x: b.x + b.hOut.x, y: b.y + b.hOut.y }
    : {
        x: b.x + ((1 - s) * (c.x - b.x)) / 3 + (s * (c.x - a.x)) / 6,
        y: b.y + ((1 - s) * (c.y - b.y)) / 3 + (s * (c.y - a.y)) / 6,
      }
  const c2 = c.hIn
    ? { x: c.x + c.hIn.x, y: c.y + c.hIn.y }
    : {
        x: c.x - ((1 - s) * (c.x - b.x)) / 3 - (s * (d.x - b.x)) / 6,
        y: c.y - ((1 - s) * (c.y - b.y)) / 3 - (s * (d.y - b.y)) / 6,
      }
  return { b: { x: b.x, y: b.y }, c1, c2, c: { x: c.x, y: c.y } }
}

/** A cubic evaluated at `u`. */
export function enTramo(t: Tramo, u: number): PathPoint {
  const v = 1 - u
  const f = (p0: number, p1: number, p2: number, p3: number) =>
    v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3
  return { x: f(t.b.x, t.c1.x, t.c2.x, t.c.x), y: f(t.b.y, t.c1.y, t.c2.y, t.c.y) }
}

/**
 * The sampled line. With `suavizado` 0 and no handles it is the straight
 * segments between the points; with 1, a curve that passes THROUGH them. A
 * point with handles follows its handles and ignores that control.
 */
export function samplePath(puntos: readonly PathPoint[], cerrado: boolean, suavizado: number): PathPoint[] {
  const n = puntos.length
  if (n < 2) return puntos.map((p) => ({ ...p }))
  const segmentos = cerrado ? n : n - 1
  const pasos = pasosPorSegmento(puntos, suavizado)
  const out: PathPoint[] = []
  for (let i = 0; i < segmentos; i++) {
    const t = tramoDe(puntos, cerrado, suavizado, i)
    for (let k = 0; k < pasos; k++) out.push(enTramo(t, k / pasos))
  }
  // The end: the last point, or the first one again if it is closed.
  const ultimo = cerrado ? puntos[0] : puntos[n - 1]
  out.push({ x: ultimo.x, y: ultimo.y })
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
function proyectar(
  a: PathPoint,
  b: PathPoint,
  p: PathPoint,
): { punto: PathPoint; dist: number; u: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const largo2 = dx * dx + dy * dy
  const u = largo2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / largo2)) : 0
  const punto = { x: a.x + dx * u, y: a.y + dy * u }
  return { punto, dist: Math.hypot(p.x - punto.x, p.y - punto.y), u }
}

/**
 * How much a path is thrown off its course, and in what shape.
 *
 * `amplitud` is in the same units as the line it is given (the drawing hands it
 * pixels; a test can hand it document units).
 */
export interface Distorsion {
  /** How far the line can wander, at most, in each axis. 0 leaves it alone. */
  amplitud: number
  /** How many waves fit along the whole path. More is more nervous. */
  detalle: number
  /** Which stretch of the noise is being looked at: 0..1 is a whole loop. */
  fase: number
  /** Another shape with the same amount. */
  semilla: number
  /** Peaks with corners instead of a continuous wobble. */
  angular: boolean
}

/** Deterministic noise, 0..1, for an integer of the lattice. No Math.random. */
function hash(i: number, semilla: number): number {
  const x = Math.sin(i * 127.1 + semilla * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Value noise along one axis.
 *
 * `periodo` makes it repeat: it is what lets a CLOSED path come back to the same
 * displacement it started from, so the seam does not show. With `angular` the
 * two lattice values are joined with a straight line — hence the peaks — and
 * without it with a smooth curve.
 */
function ruido(x: number, semilla: number, periodo: number, angular: boolean): number {
  const i = Math.floor(x)
  const f = x - i
  const envuelve = (n: number) => (periodo > 0 ? ((n % periodo) + periodo) % periodo : n)
  const a = hash(envuelve(i), semilla)
  const b = hash(envuelve(i + 1), semilla)
  const w = angular ? f : f * f * (3 - 2 * f)
  // From 0..1 to -1..1: the line has to wander to BOTH sides, not only one.
  return (a + (b - a) * w) * 2 - 1
}

/**
 * The line, thrown off its course (2026-09-23, asked for by Hugo).
 *
 * It is the strong sibling of «Suavizado»: that one only decides how much the
 * line curves as it passes through the points, and this one moves it away from
 * where it was. The displacement is in BOTH axes and goes on the SAMPLED line,
 * before the trimming: that way the fill and the visible stretch travel with it
 * instead of coming apart from it.
 *
 * It does not move by itself, on purpose: a shape is drawn with the values it
 * is given and knows nothing about time. What makes it move is hooking «Fase»
 * to an LFO or to the sound — the same as the Heat's shimmer or the sine wave.
 *
 * On a CLOSED path the number of waves is rounded to a whole number. Without
 * that, the noise's loop would not fit exactly into the outline and the start
 * would end up displaced one way and the end the other, with a corner showing
 * at the seam.
 */
export function distortPath(
  linea: readonly PathPoint[],
  cerrado: boolean,
  d: Distorsion,
): PathPoint[] {
  const n = linea.length
  if (!(d.amplitud > 0) || n < 2) return linea.map((p) => ({ ...p }))
  const detalle = Math.max(cerrado ? 1 : 0.01, cerrado ? Math.round(d.detalle) : d.detalle)
  const periodo = cerrado ? detalle : 0
  return linea.map((p, i) => {
    const u = i / (n - 1)
    const x = (u + d.fase) * detalle
    return {
      ...p,
      x: p.x + ruido(x, d.semilla, periodo, d.angular) * d.amplitud,
      // A second, independent channel: with only one the line would slide along
      // a single diagonal instead of wandering.
      y: p.y + ruido(x, d.semilla + 977, periodo, d.angular) * d.amplitud,
    }
  })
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
): { segmento: number; u: number; punto: PathPoint; dist: number } | null {
  const n = puntos.length
  if (n < 2) return null
  const linea = samplePath(puntos, cerrado, suavizado)
  if (linea.length < 2) return null
  // Samples per control segment: the same split `samplePath` makes, so a sample
  // can be traced back to the two points it was born between.
  const porSegmento = pasosPorSegmento(puntos, suavizado)
  let mejor: { segmento: number; u: number; punto: PathPoint; dist: number } | null = null
  const segmentos = cerrado ? n : n - 1
  for (let i = 0; i < linea.length - 1; i++) {
    const { punto, dist, u } = proyectar(linea[i], linea[i + 1], objetivo)
    if (mejor && dist >= mejor.dist) continue
    // The last sample closes the line and belongs to the last segment.
    const segmento = Math.min(segmentos - 1, Math.floor(i / porSegmento))
    // How far along ITS segment the spot is, which is what lets the curve be
    // split there without changing its shape.
    const k = i - segmento * porSegmento
    mejor = { segmento, u: Math.max(0, Math.min(1, (k + u) / porSegmento)), punto, dist }
  }
  return mejor
}

/**
 * The points with a new one inserted after `segmento` (see `nearestOnPath`).
 *
 * If the stretch was shaped BY HAND, the cubic is split at `u` with De
 * Casteljau and the three points involved get the handles that come out of it:
 * the curve is then the very same one, only described with one more point.
 * Without that, inserting into a hand-made curve would visibly deform it right
 * where you clicked.
 *
 * If the stretch is AUTOMATIC the point goes in bare, which is what it did
 * before handles existed: the curve is worked out from the neighbours and
 * «Suavizado», so giving it handles would quietly turn the whole path manual
 * and that control would stop doing anything.
 */
export function insertPoint(
  puntos: readonly PathPoint[],
  segmento: number,
  punto: PathPoint,
  opciones?: { cerrado: boolean; suavizado: number; u: number },
): PathPoint[] {
  const seg = Math.max(0, Math.min(puntos.length - 1, Math.round(segmento)))
  const i = seg + 1
  const out = puntos.map((p) => ({ ...p }))
  const antes = out[seg]
  const despues = out[i % out.length]
  const manual = antes?.hOut !== undefined || despues?.hIn !== undefined

  if (!opciones || !manual || puntos.length < 2) {
    out.splice(i, 0, { x: punto.x, y: punto.y })
    return out
  }

  const t = tramoDe(puntos, opciones.cerrado, opciones.suavizado, seg)
  const u = Math.max(0, Math.min(1, opciones.u))
  const mezcla = (a: PathPoint, b: PathPoint) => ({
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
  })
  // De Casteljau: the three levels of interpolation that split a cubic in two.
  const p01 = mezcla(t.b, t.c1)
  const p12 = mezcla(t.c1, t.c2)
  const p23 = mezcla(t.c2, t.c)
  const p012 = mezcla(p01, p12)
  const p123 = mezcla(p12, p23)
  const medio = mezcla(p012, p123)

  const rel = (a: PathPoint, b: PathPoint) => ({ x: b.x - a.x, y: b.y - a.y })
  antes.hOut = rel(antes, p01)
  despues.hIn = rel(despues, p23)
  out.splice(i, 0, { x: medio.x, y: medio.y, hIn: rel(medio, p012), hOut: rel(medio, p123) })
  return out
}

/**
 * The handles a point has RIGHT NOW, whether they are written down or not.
 *
 * For an automatic point they are the controls the curve is being drawn with,
 * which is what has to be written the first time one is dragged: without this,
 * grabbing a handle would make the curve jump to whatever the handle happened
 * to be, instead of continuing from where it was.
 *
 * At an open path's ends there is no segment on that side and the handle is
 * zero: there is no curve there to describe.
 */
export function handlesAuto(
  puntos: readonly PathPoint[],
  cerrado: boolean,
  suavizado: number,
  i: number,
): { hIn: { x: number; y: number }; hOut: { x: number; y: number } } {
  const n = puntos.length
  const p = puntos[i]
  const cero = { x: 0, y: 0 }
  if (!p || n < 2) return { hIn: cero, hOut: cero }
  const haySiguiente = cerrado || i < n - 1
  const hayAnterior = cerrado || i > 0
  const hOut = haySiguiente
    ? (() => {
        const t = tramoDe(puntos, cerrado, suavizado, i)
        return { x: t.c1.x - p.x, y: t.c1.y - p.y }
      })()
    : cero
  const hIn = hayAnterior
    ? (() => {
        const t = tramoDe(puntos, cerrado, suavizado, (i - 1 + n) % n)
        return { x: t.c2.x - p.x, y: t.c2.y - p.y }
      })()
    : cero
  return { hIn, hOut }
}

/** Is the point shaped by hand? */
export const esManual = (p: PathPoint | undefined) =>
  p !== undefined && (p.hIn !== undefined || p.hOut !== undefined)

/**
 * Moves one handle and returns the new list.
 *
 * The opposite one follows, kept in line and keeping ITS OWN length — that is
 * what makes the curve pass through the point smoothly instead of breaking
 * there, and it is what every vector editor does. `romper` (⌥ while dragging)
 * leaves it alone, which is how a corner with two different curves is made.
 *
 * A point that was automatic is written down whole on the first drag, both
 * handles, so the curve carries on from where it was.
 */
export function setHandle(
  puntos: readonly PathPoint[],
  i: number,
  lado: 'in' | 'out',
  vector: { x: number; y: number },
  romper: boolean,
  base?: { hIn: { x: number; y: number }; hOut: { x: number; y: number } },
): PathPoint[] {
  const out = puntos.map((p) => ({ ...p }))
  const p = out[i]
  if (!p) return out
  const actual = {
    hIn: p.hIn ?? base?.hIn ?? { x: 0, y: 0 },
    hOut: p.hOut ?? base?.hOut ?? { x: 0, y: 0 },
  }
  const otroLado = lado === 'in' ? 'hOut' : 'hIn'
  const otro = lado === 'in' ? actual.hOut : actual.hIn

  let opuesto = otro
  if (!romper) {
    const largo = Math.hypot(vector.x, vector.y)
    const largoOtro = Math.hypot(otro.x, otro.y)
    // With the dragged handle collapsed onto the point there is no direction to
    // mirror: the other one is left where it was.
    if (largo > 1e-9) {
      const l = largoOtro > 1e-9 ? largoOtro : largo
      opuesto = { x: (-vector.x / largo) * l, y: (-vector.y / largo) * l }
    }
  }

  p[lado === 'in' ? 'hIn' : 'hOut'] = { x: vector.x, y: vector.y }
  p[otroLado] = { x: opuesto.x, y: opuesto.y }
  return out
}

/**
 * Switches a point between AUTOMATIC and CORNER (a double click on it).
 *
 * Automatic means «follow Suavizado»; corner means handles at zero, so the line
 * arrives and leaves straight and the point is a vertex. Going back to
 * automatic rounds it off again. A point shaped by hand becomes a corner first,
 * which is the way back from any state without having to remember which one it
 * was in.
 */
export function togglePointCorner(puntos: readonly PathPoint[], i: number): PathPoint[] {
  const out = puntos.map((p) => ({ ...p }))
  const p = out[i]
  if (!p) return out
  const enCero =
    p.hIn !== undefined &&
    p.hOut !== undefined &&
    Math.hypot(p.hIn.x, p.hIn.y) < 1e-9 &&
    Math.hypot(p.hOut.x, p.hOut.y) < 1e-9
  if (enCero) {
    delete p.hIn
    delete p.hOut
  } else {
    p.hIn = { x: 0, y: 0 }
    p.hOut = { x: 0, y: 0 }
  }
  return out
}
