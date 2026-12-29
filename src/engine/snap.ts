import type { Guides } from '../store/guides'

/**
 * The arithmetic of the composition aids: grid, magnet, align and distribute.
 * All boxes are upright rectangles in one same space (stage or screen px).
 */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export const boxOf = (points: readonly { x: number; y: number }[]): Box => {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

export const unionBox = (boxes: readonly Box[]): Box => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y1: Math.max(...boxes.map((b) => b.y1)),
})

/** The `[start, end]` of each column (or row) along a side of length `side`. */
export function tracks(side: number, margin: number, count: number, gutter: number): [number, number][] {
  const size = (side - 2 * margin - (count - 1) * gutter) / count
  if (count < 1 || !(size > 0)) return []
  return Array.from({ length: count }, (_, i) => {
    const start = margin + i * (size + gutter)
    return [start, start + size]
  })
}

export interface Lines {
  x: number[]
  y: number[]
}

/** The lines the margin and the grid add, in stage pixels. */
export function gridLines(width: number, height: number, g: Guides): Lines {
  const axis = (side: number, count: number) => [
    ...(g.margin > 0 && 2 * g.margin < side ? [g.margin, side - g.margin] : []),
    ...tracks(side, g.margin, count, g.gutter).flat(),
  ]
  return { x: axis(width, g.columns), y: axis(height, g.rows) }
}

/** A box's two edges and centre, per axis: what snaps and what is snapped to. */
export const boxLines = (b: Box): Lines => ({
  x: [b.x0, (b.x0 + b.x1) / 2, b.x1],
  y: [b.y0, (b.y0 + b.y1) / 2, b.y1],
})

function snapAxis(edges: number[], targets: number[], threshold: number) {
  let delta = 0
  let best = threshold
  let line: number | null = null
  for (const t of targets) {
    for (const e of edges) {
      const d = Math.abs(t - e)
      if (d <= best) {
        best = d
        delta = t - e
        line = t
      }
    }
  }
  return { delta, line }
}

/**
 * How much to correct `box` so an edge or its centre lands on the nearest
 * target within `threshold`, each axis on its own. `line` is what to draw.
 */
export function snapBox(box: Box, targets: Lines, threshold: number) {
  const own = boxLines(box)
  return { x: snapAxis(own.x, targets.x, threshold), y: snapAxis(own.y, targets.y, threshold) }
}

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'
export type Axis = 'x' | 'y'
export type Move = { id: string; dx: number; dy: number }
type Item = { id: string; box: Box }

export function alignMoves(items: readonly Item[], op: AlignOp, ref: Box): Move[] {
  return items.map(({ id, box: b }) => ({
    id,
    dx:
      op === 'left' ? ref.x0 - b.x0
      : op === 'right' ? ref.x1 - b.x1
      : op === 'hcenter' ? (ref.x0 + ref.x1 - b.x0 - b.x1) / 2
      : 0,
    dy:
      op === 'top' ? ref.y0 - b.y0
      : op === 'bottom' ? ref.y1 - b.y1
      : op === 'vcenter' ? (ref.y0 + ref.y1 - b.y0 - b.y1) / 2
      : 0,
  }))
}

/** Equal gaps between neighbours; the first and the last stay where they are. */
export function distributeMoves(items: readonly Item[], axis: Axis): Move[] {
  if (items.length < 3) return []
  const [a, b] = axis === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const)
  const sorted = [...items].sort((p, q) => p.box[a] + p.box[b] - (q.box[a] + q.box[b]))
  const first = sorted[0].box
  const last = sorted[sorted.length - 1].box
  const sizes = sorted.reduce((sum, { box }) => sum + box[b] - box[a], 0)
  const gap = (last[b] - first[a] - sizes) / (sorted.length - 1)
  let at = first[a]
  return sorted.map(({ id, box }, i) => {
    const d = i === 0 || i === sorted.length - 1 ? 0 : at - box[a]
    at += box[b] - box[a] + gap
    return { id, dx: axis === 'x' ? d : 0, dy: axis === 'y' ? d : 0 }
  })
}
