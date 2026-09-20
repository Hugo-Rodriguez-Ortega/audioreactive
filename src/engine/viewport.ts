/**
 * The canvas VIEW's arithmetic: how much zoom and how much pan.
 *
 * It is screen state, not project state: it is not saved, it does not enter the
 * history and it changes nothing about what gets exported. It lives apart from
 * the engine so the two things you notice instantly if they break can be
 * checked with no browser: that zooming moves in on the point under the cursor
 * (and not the centre) and that panning never leaves the stage lost outside the
 * viewport.
 *
 * Units: the pan is in SCREEN pixels, measured from the viewport's centre to
 * the canvas's centre. The zoom multiplies the fit that makes the stage fit the
 * viewport (1 = exactly fitting).
 */

export const ZOOM_MIN = 0.15
export const ZOOM_MAX = 10

/**
 * The least of the canvas that stays in view, in screen pixels.
 *
 * Without a limit, a long drag (or a trackpad flick with inertia) carries the
 * stage out of the viewport and there is nothing to grab to bring it back: it
 * looks as if the canvas had disappeared.
 */
export const PAN_MARGIN = 64

export interface ViewState {
  zoom: number
  panX: number
  panY: number
}

/** What has to be known about the viewport and the stage to clamp the view. */
export interface ViewSizes {
  /** The scale that makes the stage fit the viewport. */
  fit: number
  formatW: number
  formatH: number
  hostW: number
  hostH: number
}

export const clampZoom = (zoom: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom))

const acotar = (v: number, limite: number) => Math.max(-limite, Math.min(limite, v))

/**
 * Keeps the pan within what is allowed: on each axis at least `PAN_MARGIN`
 * pixels of the canvas always stay in view (or the whole canvas if it is
 * smaller than that).
 */
export function clampPan(view: ViewState, sizes: ViewSizes): ViewState {
  const escala = sizes.fit * view.zoom
  const ancho = sizes.formatW * escala
  const alto = sizes.formatH * escala
  // With the canvas's centre at `pan`, its edge nearest the viewport sits at
  // `pan ∓ size/2`; the viewport reaches to `±side/2`.
  const limX = Math.max(0, (sizes.hostW + ancho) / 2 - Math.min(PAN_MARGIN, ancho))
  const limY = Math.max(0, (sizes.hostH + alto) / 2 - Math.min(PAN_MARGIN, alto))
  return { zoom: view.zoom, panX: acotar(view.panX, limX), panY: acotar(view.panY, limY) }
}

/**
 * Zoom with a fixed point: whatever is under `point` stays under `point`.
 *
 * `point` is in screen pixels from the viewport's CENTRE. A canvas point sits
 * at `(point − pan) / scale`; for it to stay in the same place at the new
 * scale, the pan is multiplied by the same ratio as the zoom around that point.
 * The ratio comes from the ALREADY clamped zoom, so at the limits the point
 * does not move either: it simply stops moving closer.
 */
export function zoomAt(view: ViewState, factor: number, point: { x: number; y: number }): ViewState {
  const zoom = clampZoom(view.zoom * factor)
  const k = zoom / view.zoom
  return {
    zoom,
    panX: point.x - (point.x - view.panX) * k,
    panY: point.y - (point.y - view.panY) * k,
  }
}
