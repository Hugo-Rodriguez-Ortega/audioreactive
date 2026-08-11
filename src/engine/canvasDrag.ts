import { engineRef } from './VisualEngine'
import { useStore } from '../store/useStore'
import { topLevelIds } from '../store/tree'
import { TRANSFORM_PARAM_MAP } from '../store/transform'

/**
 * Mover la selección por la mesa, con el ratón o con el teclado.
 *
 * Las dos formas comparten esto —a quién se mueve y cómo se traduce el gesto—
 * porque tienen que significar lo mismo: un empujón de flecha es un arrastre
 * pequeño, no otra operación con sus propias reglas.
 */

/**
 * Los nodos que un gesto tiene que mover: la selección EFECTIVA.
 *
 * Si están marcados un grupo y un hijo suyo, el hijo ya viaja dentro del grupo
 * y moverlo además por su cuenta lo desplazaría el doble. El store vuelve a
 * filtrarlo por su cuenta; aquí se hace además para no pedirle al motor una
 * conversión que se va a tirar.
 */
export const seleccionMovible = () => {
  const { layers, selectedLayerIds } = useStore.getState()
  return topLevelIds(layers, new Set(selectedLayerIds))
}

/** Hacia dónde empuja cada flecha, en unidades de paso. */
export const FLECHAS: Record<string, { x: number; y: number } | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/**
 * Cuánto mueve una flecha, en % de mesa.
 *
 * El paso normal es el mismo `step` que tiene el canal en el panel, para que
 * teclear una flecha y pulsar la flecha del número muevan lo mismo. ⇧ lo
 * multiplica por diez (recorrer la mesa) y ⌥ lo divide (afinar al final).
 */
const PASO = TRANSFORM_PARAM_MAP.x.step ?? 0.5

/**
 * Ráfaga de empujones = UNA entrada del historial.
 *
 * Mantener pulsada una flecha dispara decenas de eventos; sin agruparlos,
 * deshacer habría que pulsarlo una vez por evento. Se corta la ráfaga cuando
 * pasa medio segundo sin tocar nada, que es cuando el gesto ha terminado.
 */
const PAUSA_RAFAGA = 500
let ultimoEmpujon = 0
let rafaga = 0

/**
 * Empuja la selección. Devuelve si ha hecho algo (para decidir si tragarse la
 * tecla: sin selección, las flechas tienen que seguir haciendo lo de siempre).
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

  // ⌥ manda sobre ⇧ si se pulsan las dos: quien pide precisión la pide.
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
