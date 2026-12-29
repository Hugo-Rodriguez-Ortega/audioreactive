/**
 * Layers a group effect uses without having them inside: its links.
 *
 * A linked layer is one of the group's pieces, so it stops being drawn where it
 * is. The document only holds ids, and those can stop making sense at any time
 * (the layer is deleted, or moved into the group), so nothing trusts them:
 * everyone asks here which ones hold right now.
 */
import { EFFECT_MAP } from '../effects/registry'
import { decodeLinks } from '../effects/types'
import { allNodes, isGroup, type EffectInstance, type LayerNode } from './tree'

export interface Link {
  node: LayerNode
  /** The mask that clips it, which has to be drawn with it. */
  mask: LayerNode | null
  /** Neither it nor a group it hangs from has its eye off. */
  shown: boolean
}

export interface Links {
  /** Every linked layer, by id. */
  byId: Map<string, Link>
  /** What each group links, in the order it was linked. */
  ofGroup: Map<string, Link[]>
}

const NONE: Links = { byId: new Map(), ofGroup: new Map() }

/** The ids an effect links, whether they still hold or not. */
export function linkedIds(fx: EffectInstance): string[] {
  const key = EFFECT_MAP[fx.type]?.params.find((p) => p.control === 'links')?.key
  const state = key ? fx.params[key] : undefined
  return state?.kind === 'text' ? decodeLinks(state.value) : []
}

const active = (node: LayerNode): EffectInstance | undefined =>
  isGroup(node)
    ? node.effects.find((e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'group')
    : undefined

/** Would `node` end up drawing `groupId`, through its contents or their links? */
function reaches(node: LayerNode, groupId: string, links: Links, seen = new Set<string>()): boolean {
  if (node.id === groupId) return true
  if (seen.has(node.id)) return false
  seen.add(node.id)
  return (
    (links.ofGroup.get(node.id) ?? []).some((l) => reaches(l.node, groupId, links, seen)) ||
    (isGroup(node) && node.children.some((c) => reaches(c, groupId, links, seen)))
  )
}

/** The layers that could be linked, and what they need to be drawn. */
function candidates(layers: LayerNode[]): Map<string, Link> {
  const out = new Map<string, Link>()
  const walk = (list: LayerNode[], shown: boolean) => {
    list.forEach((node, i) => {
      const above = list[i - 1]
      const mask = above?.maskMode && above.visible ? above : null
      // A mask is not a piece of its own.
      if (!node.maskMode) out.set(node.id, { node, mask, shown: shown && node.visible })
      // What is inside a group with an effect is already a piece of that one.
      if (isGroup(node) && !active(node)) walk(node.children, shown && node.visible)
    })
  }
  walk(layers, true)
  return out
}

let last: { layers: LayerNode[]; links: Links } | null = null

export function resolveLinks(layers: LayerNode[]): Links {
  if (last?.layers === layers) return last.links
  let links = NONE
  const groups = allNodes(layers).flatMap((n) => {
    const fx = active(n)
    const ids = fx ? linkedIds(fx) : []
    return ids.length ? [{ id: n.id, ids }] : []
  })
  if (groups.length) {
    links = { byId: new Map(), ofGroup: new Map() }
    const free = candidates(layers)
    for (const { id, ids } of groups) {
      const own: Link[] = []
      links.ofGroup.set(id, own)
      for (const target of ids) {
        const link = free.get(target)
        // Drawing a group inside itself has no end.
        if (!link || reaches(link.node, id, links)) continue
        own.push(link)
        links.byId.set(target, link)
      }
    }
  }
  last = { layers, links }
  return links
}

/** What the panel can offer to link to a group. */
export function linkableTo(layers: LayerNode[], groupId: string): LayerNode[] {
  const links = resolveLinks(layers)
  const own = new Set(links.ofGroup.get(groupId)?.map((l) => l.node.id))
  return [...candidates(layers).values()]
    .map((l) => l.node)
    .filter((n) => !own.has(n.id) && !reaches(n, groupId, links))
}
