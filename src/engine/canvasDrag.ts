import { engineRef } from './VisualEngine'
import { useStore } from '../store/useStore'
import { topLevelIds } from '../store/tree'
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
