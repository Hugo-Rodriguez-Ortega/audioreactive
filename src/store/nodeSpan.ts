import { isGroup, type LayerNode, type NodeSpan } from './tree'

/**
 * Node spans within the song (item 8 of the plan, 2026-09-19).
 *
 * The engine knows nothing about spans: before reconciling and before
 * animating, it applies to the tree whatever visibility belongs to the song
 * instant, and everything else — masks, trails, groups — works just as it does
 * with the panel's eye. It is the same rule the eye already had, carried over
 * to time.
 *
 * Everything here is pure: it is tested with no engine and no browser.
 */

/** Does the node exist at instant `t`? The start is included; the end is not. */
export function inSpan(span: NodeSpan | null, t: number): boolean {
  return !span || (t >= span.start && t < span.end)
}

/** Does any node in the tree have a span? If not, there is nothing to apply. */
export function hasSpans(nodes: readonly LayerNode[]): boolean {
  return nodes.some((n) => n.span !== null || (isGroup(n) && hasSpans(n.children)))
}

/**
 * The tree with spans applied at `t`: whatever is outside its span becomes
 * `visible: false`.
 *
 * It returns the SAME array if nothing changes — and in particular if no node
 * has a span, which is the normal case: the engine compares by reference, and
 * building a new tree every frame for no reason would force it to look
 * harder.
 */
export function applySpans(nodes: LayerNode[], t: number): LayerNode[] {
  let cambiado = false
  const out = nodes.map((node) => {
    let n = node
    if (n.visible && !inSpan(n.span, t)) n = { ...n, visible: false }
    if (isGroup(n)) {
      const hijos = applySpans(n.children, t)
      if (hijos !== n.children) n = { ...n, children: hijos }
    }
    if (n !== node) cambiado = true
    return n
  })
  return cambiado ? out : nodes
}

/**
 * A fingerprint of which spanned nodes are inside at `t`. It only changes when
 * a span edge is crossed: that is what tells the engine when to reconcile.
 */
export function spanSignature(nodes: readonly LayerNode[], t: number): string {
  let firma = ''
  const walk = (list: readonly LayerNode[]) => {
    for (const n of list) {
      if (n.span) firma += `${n.id}:${inSpan(n.span, t) ? 1 : 0};`
      if (isGroup(n)) walk(n.children)
    }
  }
  walk(nodes)
  return firma
}

/**
 * Snaps an instant to the song's nearest beat.
 *
 * It is what you want almost always when cutting to music; with ⌥ it is placed
 * freely. With no valid tempo, it is left where it is.
 */
export function snapToBeat(t: number, bpm: number, offset: number): number {
  if (!(bpm > 0)) return t
  const pulso = 60 / bpm
  return offset + Math.round((t - offset) / pulso) * pulso
}

/** Minimum span, so dragging cannot shrink it to nothing. */
export const MIN_SPAN = 0.05

/** Completes a span however it arrives: anything that makes no sense becomes the whole song. */
export function normalizeSpan(raw: unknown): NodeSpan | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Partial<NodeSpan>
  if (typeof r.start !== 'number' || typeof r.end !== 'number') return null
  if (!Number.isFinite(r.start) || !Number.isFinite(r.end)) return null
  const start = Math.max(0, r.start)
  if (r.end - start < MIN_SPAN) return null
  return { start, end: r.end }
}
