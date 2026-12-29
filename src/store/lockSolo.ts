import { isGroup, type LayerNode } from './tree'

/**
 * Lock and solo («only this one»). Pure: no engine, no DOM.
 */

/** Ids that cannot be grabbed on the canvas: locked, or inside a locked group. */
export function lockedIds(nodes: readonly LayerNode[], inherited = false, out = new Set<string>()) {
  for (const n of nodes) {
    const locked = inherited || n.locked === true
    if (locked) out.add(n.id)
    if (isGroup(n)) lockedIds(n.children, locked, out)
  }
  return out
}

const contains = (n: LayerNode, id: string): boolean =>
  n.id === id || (isGroup(n) && n.children.some((c) => contains(c, id)))

/**
 * The tree as it is previewed with `soloId` isolated: every branch that is not
 * the isolated node, its ancestors or its contents turns invisible. A mask and
 * what it clips stay together, or the isolated layer would not look like itself.
 *
 * It returns the SAME array when there is nothing to isolate. A soloed node that
 * no longer exists isolates nothing.
 */
export function applySolo(nodes: LayerNode[], soloId: string | null): LayerNode[] {
  if (!soloId || !nodes.some((n) => contains(n, soloId))) return nodes
  const holds = nodes.map((n) => contains(n, soloId))
  return nodes.map((n, i) => {
    if (n.id === soloId) return n
    // The one holding it: keep isolating inside.
    if (holds[i]) return isGroup(n) ? { ...n, children: applySolo(n.children, soloId) } : n
    const masksIt = n.maskMode !== null && holds[i + 1]
    const maskedByIt = i > 0 && nodes[i - 1].maskMode !== null && holds[i - 1]
    return masksIt || maskedByIt || !n.visible ? n : { ...n, visible: false }
  })
}

/** Ids the solo hides (itself or a parent), for clicks to go through them. */
export function soloHiddenIds(nodes: LayerNode[], soloId: string | null): Set<string> {
  const out = new Set<string>()
  const solo = applySolo(nodes, soloId)
  if (solo === nodes) return out
  const walk = (a: LayerNode[], b: LayerNode[], off: boolean) => {
    a.forEach((n, i) => {
      const hidden = off || (n.visible && !b[i].visible)
      if (hidden) out.add(n.id)
      const m = b[i]
      if (isGroup(n) && isGroup(m)) walk(n.children, m.children, hidden)
    })
  }
  walk(nodes, solo, false)
  return out
}
