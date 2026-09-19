import { isGroup, type LayerNode, type NodeSpan } from './tree'

/**
 * Tramos de los nodos en la canción (punto 8 del plan, 2026-09-19).
 *
 * El motor no conoce los tramos: antes de reconciliar y de animar, aplica al
 * árbol la visibilidad que toca en el instante de canción, y todo lo demás
 * —máscaras, estelas, grupos— funciona como con el ojo del panel. Es la misma
 * regla que ya tenía el ojo, llevada al tiempo.
 *
 * Todo aquí es puro: se prueba sin motor ni navegador.
 */

/** ¿Existe el nodo en el instante `t`? El inicio entra; el final, no. */
export function inSpan(span: NodeSpan | null, t: number): boolean {
  return !span || (t >= span.start && t < span.end)
}

/** ¿Tiene algún nodo del árbol un tramo? Si no, no hay nada que aplicar. */
export function hasSpans(nodes: readonly LayerNode[]): boolean {
  return nodes.some((n) => n.span !== null || (isGroup(n) && hasSpans(n.children)))
}

/**
 * El árbol con los tramos aplicados en `t`: lo que está fuera de su tramo pasa
 * a `visible: false`.
 *
 * Devuelve el MISMO array si no cambia nada —y en particular si ningún nodo
 * tiene tramo, que es lo normal—: el motor compara por referencia, y crear un
 * árbol nuevo en cada fotograma sin motivo lo obligaría a mirar de más.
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
 * Huella de qué nodos con tramo están dentro en `t`. Cambia solo al cruzar un
 * borde de tramo: es lo que le dice al motor cuándo tiene que reconciliar.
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
 * Ajusta un instante al pulso más cercano de la canción.
 *
 * Es lo que se quiere casi siempre al cortar sobre música; con ⌥ se coloca
 * libre. Sin tempo válido, se deja donde está.
 */
export function snapToBeat(t: number, bpm: number, offset: number): number {
  if (!(bpm > 0)) return t
  const pulso = 60 / bpm
  return offset + Math.round((t - offset) / pulso) * pulso
}

/** Tramo mínimo, para que arrastrando no se quede en nada. */
export const MIN_SPAN = 0.05

/** Completa un tramo venga como venga: lo que no tenga sentido, toda la canción. */
export function normalizeSpan(raw: unknown): NodeSpan | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Partial<NodeSpan>
  if (typeof r.start !== 'number' || typeof r.end !== 'number') return null
  if (!Number.isFinite(r.start) || !Number.isFinite(r.end)) return null
  const start = Math.max(0, r.start)
  if (r.end - start < MIN_SPAN) return null
  return { start, end: r.end }
}
