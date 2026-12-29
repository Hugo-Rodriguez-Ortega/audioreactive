import { ancestorsOf, isGroup, type LayerNode } from '../store/tree'

/**
 * Which layer is under the cursor: selecting by clicking on the canvas.
 *
 * It works like Figma (decided by Hugo on 2026-09-18): a click picks the node
 * at the LEVEL you are working at, and a group is picked whole; to reach what
 * is inside you enter it with a double click. Once inside, clicks pick its
 * siblings directly, and a click outside the group goes back up a level.
 *
 * All of this is arithmetic over the tree and over screen quadrilaterals, with
 * no engine and no DOM: the engine only lends the function that measures the
 * boxes.
 */

export type Punto = { x: number; y: number }
export type Quad = { id: string; points: Punto[] }
/** Some nodes' boxes on screen (the engine measures them). */
export type Medir = (ids: string[]) => Quad[]

/**
 * Does the point fall inside the polygon?
 *
 * By crossing parity and not by the sign of the edges, because the box of a
 * layer that is rotated, stretched and inside a rotated group is still a
 * parallelogram, but with negative scales it can come wound the other way.
 */
export function dentro(p: Punto, poligono: readonly Punto[]): boolean {
  let dentro = false
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const a = poligono[i]
    const b = poligono[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      dentro = !dentro
    }
  }
  return dentro
}

/**
 * What a click is allowed to pick.
 *
 * A mask is not drawn — it clips the one below — so it cannot keep the clicks
 * aimed at what is visible; and what is hidden is not visible.
 */
const elegible = (n: LayerNode) => n.visible && !n.locked && n.maskMode === null

/**
 * What the engine is hiding on its own even though the document says it is
 * visible: today, whatever is outside its span in the song.
 */
export type Oculto = (id: string) => boolean
const nadaOculto: Oculto = () => false

/** The first one (the topmost) in the list whose box contains the point. */
function primeroEn(
  nodos: readonly LayerNode[],
  medir: Medir,
  p: Punto,
  oculto: Oculto,
): string | null {
  const ids = nodos.filter((n) => elegible(n) && !oculto(n.id)).map((n) => n.id)
  if (ids.length === 0) return null
  const cajas = new Map(medir(ids).map((q) => [q.id, q.points]))
  // Index 0 of the document is drawn on top: it is the first one hit.
  for (const id of ids) {
    const caja = cajas.get(id)
    if (caja && dentro(p, caja)) return id
  }
  return null
}

/**
 * The node a single click picks.
 *
 * It tries first among the active node's siblings (the level you are at) and,
 * if there is nothing there, goes up one level at a time to the root. A hidden
 * group cuts the climb below it: what it holds is not visible.
 */
export function elegirEn(
  layers: readonly LayerNode[],
  activo: string | null,
  medir: Medir,
  p: Punto,
  oculto: Oculto = nadaOculto,
): string | null {
  const padres = activo ? ancestorsOf(layers as LayerNode[], activo) : []
  // From the deepest level up to the root.
  const niveles: (readonly LayerNode[])[] = [layers]
  for (const g of padres) {
    if (!g.visible || g.locked || oculto(g.id)) break
    niveles.push(g.children)
  }
  for (let i = niveles.length - 1; i >= 0; i--) {
    const id = primeroEn(niveles[i], medir, p, oculto)
    if (id) return id
  }
  return null
}

/**
 * The node a double click picks: entering the active group.
 *
 * Only if the active one is a group and the double click falls inside its box;
 * then the child underneath is picked. It returns `null` if there is nowhere to
 * enter, and the caller decides what the double click does then.
 */
export function entrarEn(
  grupo: LayerNode | null,
  medir: Medir,
  p: Punto,
  oculto: Oculto = nadaOculto,
): string | null {
  if (!grupo || !isGroup(grupo) || !grupo.visible || grupo.locked || oculto(grupo.id)) return null
  const caja = medir([grupo.id])[0]
  if (!caja || !dentro(p, caja.points)) return null
  return primeroEn(grupo.children, medir, p, oculto)
}
