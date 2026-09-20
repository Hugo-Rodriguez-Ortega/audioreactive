/**
 * Adjustments to a layer's depth MAP (item 10 of the plan: «depth map with
 * adjustments»).
 *
 * The model returns a relative depth, normalised per image, and that almost
 * never matches what matters in a particular photo: in a portrait everything
 * important lives in the last quarter of the map, and in a landscape the other
 * way round. These three adjustments stretch that part — like an image's levels
 * — before the effects read it, so they serve all of them at once.
 *
 * `far` and `near` are the two ends: whatever sits at `far` or beyond becomes 0
 * (the very back) and whatever sits at `near` or nearer, 1. Reversed (`far` >
 * `near`) they flip the map just as `invert` does, and that is allowed: it is a
 * legitimate way to write it and the mapping is still continuous.
 */

export interface DepthAdjust {
  far: number
  near: number
  invert: boolean
  /**
   * How closely the map's edges are snapped to the image's (0 = the map exactly
   * as the model produced it).
   *
   * The model always works at 518 px on the long side and the map is stretched
   * afterwards, so on hair, branches or a silhouette against the sky the map's
   * edges run half a pixel behind the photo's. This fixes it by blending each
   * point of the map with the neighbours THAT LOOK LIKE IT IN COLOUR: where the
   * image changes abruptly, the map changes with it. It costs eight extra reads
   * per pixel, which is why it is only paid for when turned up.
   */
  edge: number
}

export const DEFAULT_DEPTH_ADJUST: DepthAdjust = { far: 0, near: 1, invert: false, edge: 0 }

/** If it is the usual adjustment, there is no need to save it in the document. */
export function isDefaultDepthAdjust(a: DepthAdjust): boolean {
  return a.far === 0 && a.near === 1 && !a.invert && !a.edge
}

/** Completes an adjustment however it arrives (a document from another machine, or an old one). */
export function normalizeDepthAdjust(raw: unknown): DepthAdjust | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Partial<DepthAdjust>
  const num = (v: unknown, si: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v as number)) : si)
  const ajuste: DepthAdjust = {
    far: num(o.far, 0),
    near: num(o.near, 1),
    invert: o.invert === true,
    edge: num(o.edge, 0),
  }
  return isDefaultDepthAdjust(ajuste) ? null : ajuste
}

/**
 * Applies the adjustment to a depth from 0 to 1.
 *
 * It is the same arithmetic the shader does (`prof()` in
 * `effects/defs/depth.ts`): it lives here so it can be tested with no GPU and so
 * it reads in one place.
 */
export function remapDepth(d: number, a: DepthAdjust | null): number {
  if (!a) return d
  const rango = a.near - a.far
  // With both ends touching there is no mapping possible: it cuts hard.
  const t = Math.abs(rango) < 1e-4 ? (d >= a.far ? 1 : 0) : (d - a.far) / rango
  const k = Math.max(0, Math.min(1, t))
  return a.invert ? 1 - k : k
}
