/**
 * Composition aids: the magnet, the margin and the column/row grid.
 *
 * They are saved with the project and are NEVER drawn by the engine: the overlay
 * is SVG on top of the canvas, so no export, thumbnail or golden can carry them.
 * Sizes are in stage pixels, as in a layout grid.
 */
export interface Guides {
  /** Magnetic guides while dragging on the canvas. */
  snap: boolean
  /** Margin and grid shown (and, with `snap`, magnetic). */
  grid: boolean
  margin: number
  columns: number
  rows: number
  /** Space between columns and between rows. */
  gutter: number
}

/** Everything off: a project with no aids behaves as it always did. */
export const DEFAULT_GUIDES = (): Guides => ({
  snap: false,
  grid: false,
  margin: 80,
  columns: 6,
  rows: 0,
  gutter: 24,
})

const entero = (v: unknown, def: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : def

/** Completes the aids however they arrive (old project, someone else's file). */
export function normalizeGuides(raw: unknown): Guides {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Guides>
  const d = DEFAULT_GUIDES()
  return {
    snap: r.snap === true,
    grid: r.grid === true,
    margin: entero(r.margin, d.margin, 4000),
    columns: entero(r.columns, d.columns, 48),
    rows: entero(r.rows, d.rows, 48),
    gutter: entero(r.gutter, d.gutter, 1000),
  }
}
