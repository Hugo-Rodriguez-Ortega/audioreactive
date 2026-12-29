import { engineRef } from './VisualEngine'
import { useStore } from '../store/useStore'
import { findNode, isGroup, topLevelIds, type LayerNode } from '../store/tree'
import { alignMoves, boxLines, boxOf, distributeMoves, gridLines, unionBox, type AlignOp, type Axis, type Box, type Lines, type Move } from './snap'
import { lockedIds, soloHiddenIds } from '../store/lockSolo'
import { TRANSFORM_PARAM_MAP } from '../store/transform'

/**
 * Moving the selection around the stage, with the mouse or the keyboard.
 *
 * Both ways share this — who gets moved and how the gesture is translated —
 * because they have to mean the same thing: an arrow nudge is a small drag, not
 * another operation with rules of its own.
 */

/**
 * The nodes a gesture has to move: the EFFECTIVE selection.
 *
 * If a group and one of its children are both marked, the child already travels
 * inside the group and moving it separately as well would shift it twice. The
 * store filters this again on its own; it is done here too so the engine is not
 * asked for a conversion that will be thrown away.
 */
export const seleccionMovible = () => {
  const { layers, selectedLayerIds, soloId } = useStore.getState()
  const locked = lockedIds(layers)
  const unseen = soloHiddenIds(layers, soloId)
  return topLevelIds(layers, new Set(selectedLayerIds)).filter(
    (id) => !locked.has(id) && !unseen.has(id),
  )
}

/** Which way each arrow nudges, in step units. */
export const FLECHAS: Record<string, { x: number; y: number } | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/**
 * How far an arrow moves, as a % of the stage.
 *
 * The normal step is the same `step` the channel has in the panel, so that
 * pressing an arrow and pressing the number's arrow move by the same amount.
 * ⇧ multiplies it by ten (crossing the stage) and ⌥ divides it (fine-tuning
 * at the end).
 */
const PASO = TRANSFORM_PARAM_MAP.x.step ?? 0.5

/**
 * A burst of nudges = ONE history entry.
 *
 * Holding an arrow down fires dozens of events; without grouping them, undo
 * would have to be pressed once per event. The burst is cut when half a second
 * goes by with nothing touched, which is when the gesture is over.
 */
const PAUSA_RAFAGA = 500
let ultimoEmpujon = 0
let rafaga = 0

/**
 * Nudges the selection. It returns whether it did anything (to decide whether
 * to swallow the key: with no selection, the arrows must keep doing their usual
 * thing).
 */
export function nudgeSelection(
  dir: { x: number; y: number },
  grande: boolean,
  fino: boolean,
): boolean {
  const engine = engineRef.current
  if (!engine) return false
  const ids = seleccionMovible()
  if (ids.length === 0) return false

  // ⌥ wins over ⇧ if both are held: whoever asks for precision means it.
  const paso = fino ? PASO / 5 : grande ? PASO * 10 : PASO
  const ahora = Date.now()
  if (ahora - ultimoEmpujon > PAUSA_RAFAGA) rafaga++
  ultimoEmpujon = ahora

  const deltas = ids.map((id) => ({
    id,
    ...engine.nudgeDelta(id, dir.x * paso, dir.y * paso),
  }))
  useStore.getState().moveNodes(deltas, `tr:nudge:${rafaga}`)
  return true
}

/** The guide lines the drag in progress is stuck to, in viewport px (the overlay reads them). */
export const snapLines: { x: number | null; y: number | null } = { x: null, y: null }

/** Magnet reach, in screen pixels: the same at any zoom. */
export const SNAP_PX = 6

const itemsOf = (ids: string[]) =>
  (engineRef.current?.selectionQuads(ids) ?? []).map((q) => ({ id: q.id, box: boxOf(q.points) }))

/** The stage in viewport px, shrunk by `inset` stage px. */
function stageBox(inset = 0): Box | null {
  const r = engineRef.current?.stageRect()
  if (!r) return null
  const { width, height } = useStore.getState().format
  return {
    x0: r.x + inset * r.k,
    y0: r.y + inset * r.k,
    x1: r.x + (width - inset) * r.k,
    y1: r.y + (height - inset) * r.k,
  }
}

/**
 * What a drag can stick to: the stage, the other visible layers and, if shown,
 * the margin and grid. Taken once, before the gesture writes anything.
 */
export function snapContext(): { box: Box; targets: Lines } | null {
  const engine = engineRef.current
  const r = engine?.stageRect()
  const stage = stageBox()
  const moving = new Set(seleccionMovible())
  const own = itemsOf([...moving])
  if (!engine || !r || !stage || own.length === 0) return null

  const { layers, soloId, guides, format } = useStore.getState()
  const unseen = soloHiddenIds(layers, soloId)
  const others: string[] = []
  const walk = (list: LayerNode[]) => {
    for (const n of list) {
      if (moving.has(n.id) || !n.visible || unseen.has(n.id) || engine.isOutOfSpan(n.id)) continue
      // A group being edited from inside is not a target; its other children are.
      const holdsMoving = isGroup(n) && [...moving].some((id) => findNode(n.children, id))
      if (n.maskMode === null && !holdsMoving) others.push(n.id)
      if (isGroup(n)) walk(n.children)
    }
  }
  walk(layers)

  const targets = boxLines(stage)
  for (const { box } of itemsOf(others)) {
    const l = boxLines(box)
    targets.x.push(...l.x)
    targets.y.push(...l.y)
  }
  if (guides.grid) {
    const g = gridLines(format.width, format.height, guides)
    targets.x.push(...g.x.map((v) => r.x + v * r.k))
    targets.y.push(...g.y.map((v) => r.y + v * r.k))
  }
  return { box: unionBox(own.map((i) => i.box)), targets }
}

function applyMoves(moves: Move[]) {
  const engine = engineRef.current
  if (!engine) return
  const deltas = moves
    .filter((m) => Math.abs(m.dx) > 0.01 || Math.abs(m.dy) > 0.01)
    .map((m) => ({ id: m.id, ...engine.dragDelta(m.id, m.dx, m.dy) }))
  useStore.getState().moveNodes(deltas)
}

/** One layer aligns to the stage (to the margin if it is shown); several, among themselves. */
export function alignSelection(op: AlignOp) {
  const items = itemsOf(seleccionMovible())
  const { guides } = useStore.getState()
  const ref =
    items.length > 1
      ? unionBox(items.map((i) => i.box))
      : stageBox(guides.grid ? guides.margin : 0)
  if (ref) applyMoves(alignMoves(items, op, ref))
}

export function distributeSelection(axis: Axis) {
  applyMoves(distributeMoves(itemsOf(seleccionMovible()), axis))
}
