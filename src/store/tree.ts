/**
 * Árbol de capas y grupos.
 *
 * Un grupo es una capa que en vez de imagen tiene hijos: se compone aparte y
 * sus efectos se aplican al resultado ya mezclado, no a cada hijo por separado.
 * El orden del array es el de la pila: el índice 0 se dibuja ARRIBA del todo.
 *
 * Aquí solo viven los tipos y las operaciones PURAS sobre el árbol; el store
 * las usa para construir cada nuevo estado sin mutar el anterior.
 */

import type { EffectInstance } from './useStore'

export const BLEND_MODES = ['normal', 'add', 'screen', 'multiply', 'overlay'] as const
export type BlendMode = (typeof BLEND_MODES)[number]

/** Qué del nodo-máscara decide lo que se ve: su transparencia o su brillo. */
export const MASK_MODES = ['alpha', 'luma'] as const
export type MaskMode = (typeof MASK_MODES)[number]

interface NodeBase {
  id: string
  name: string
  visible: boolean
  opacity: number // 0..1
  blend: BlendMode
  effects: EffectInstance[]
  /**
   * Si no es `null`, este nodo NO se dibuja: recorta al que tiene justo debajo
   * en su mismo nivel (que puede ser un grupo entero).
   */
  maskMode: MaskMode | null
  maskInvert: boolean
}

export interface Layer extends NodeBase {
  kind: 'layer'
  imageUrl: string | null
  imageName: string | null
  /** Una capa puede ser una foto o un vídeo; el resto funciona igual. */
  mediaType: 'image' | 'video'
}

export interface Group extends NodeBase {
  kind: 'group'
  children: LayerNode[]
  collapsed: boolean
}

export type LayerNode = Layer | Group

export const isGroup = (node: LayerNode): node is Group => node.kind === 'group'

/**
 * Dónde cae un nodo al soltarlo sobre otro. Dentro de un grupo hay que
 * distinguir arriba de abajo: con imágenes opacas, entrar siempre por arriba
 * tapa lo que ya había y parece que la capa de debajo ha dejado de funcionar.
 */
export type DropPosition = 'before' | 'after' | 'inside-top' | 'inside-bottom'

/** Busca un nodo en cualquier nivel del árbol. */
export function findNode(nodes: LayerNode[], id: string): LayerNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    if (isGroup(node)) {
      const hit = findNode(node.children, id)
      if (hit) return hit
    }
  }
  return null
}

/** Devuelve el árbol con el nodo `id` transformado por `fn` (inmutable). */
export function mapNode(
  nodes: LayerNode[],
  id: string,
  fn: (node: LayerNode) => LayerNode,
): LayerNode[] {
  return nodes.map((node) => {
    if (node.id === id) return fn(node)
    if (isGroup(node)) return { ...node, children: mapNode(node.children, id, fn) }
    return node
  })
}

/**
 * Sustituye un nodo por otro EN SU SITIO.
 *
 * Es lo que hace falta para agrupar: no vale insertar el grupo y luego extraer
 * el nodo, porque el extractor borra todas las apariciones de ese id — incluida
 * la copia recién metida dentro del grupo, que se quedaría vacío.
 */
export function replaceNode(
  nodes: LayerNode[],
  id: string,
  replacement: LayerNode,
): LayerNode[] {
  return nodes.map((node) => {
    if (node.id === id) return replacement
    if (isGroup(node)) return { ...node, children: replaceNode(node.children, id, replacement) }
    return node
  })
}

/** Saca un nodo del árbol y lo devuelve aparte. */
export function extractNode(
  nodes: LayerNode[],
  id: string,
): { nodes: LayerNode[]; removed: LayerNode | null } {
  let removed: LayerNode | null = null
  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const node of list) {
      if (node.id === id) {
        removed = node
        continue
      }
      out.push(isGroup(node) ? { ...node, children: walk(node.children) } : node)
    }
    return out
  }
  return { nodes: walk(nodes), removed }
}

/** Inserta `node` junto a (o dentro de) `targetId`. Sin objetivo, al principio. */
export function insertNode(
  nodes: LayerNode[],
  node: LayerNode,
  targetId: string | null,
  position: DropPosition,
): LayerNode[] {
  if (!targetId) return [node, ...nodes]

  const walk = (list: LayerNode[]): LayerNode[] => {
    const out: LayerNode[] = []
    for (const current of list) {
      if (current.id === targetId) {
        if (position.startsWith('inside') && isGroup(current)) {
          const children =
            position === 'inside-top'
              ? [node, ...current.children]
              : [...current.children, node]
          out.push({ ...current, children, collapsed: false })
          continue
        }
        if (position === 'before') out.push(node, current)
        else out.push(current, node)
        continue
      }
      out.push(isGroup(current) ? { ...current, children: walk(current.children) } : current)
    }
    return out
  }
  return walk(nodes)
}

/**
 * ¿`maybeDescendantId` cuelga de `nodeId`? Mover un grupo dentro de sí mismo
 * (o de un hijo suyo) desgajaría esa rama del árbol para siempre.
 */
export function isDescendant(
  nodes: LayerNode[],
  nodeId: string,
  maybeDescendantId: string,
): boolean {
  const node = findNode(nodes, nodeId)
  if (!node || !isGroup(node)) return false
  return findNode(node.children, maybeDescendantId) !== null
}

/** Todas las capas (hojas) del árbol, en orden de pila. */
export function allLayers(nodes: LayerNode[]): Layer[] {
  return nodes.flatMap((node) => (isGroup(node) ? allLayers(node.children) : [node]))
}

/** Todos los nodos del árbol, sin jerarquía (para barridos rápidos). */
export function allNodes(nodes: LayerNode[]): LayerNode[] {
  return nodes.flatMap((node) => (isGroup(node) ? [node, ...allNodes(node.children)] : [node]))
}

/** Lista plana con profundidad, para pintar el panel con sangrado. */
export function flatten(
  nodes: LayerNode[],
  depth = 0,
): { node: LayerNode; depth: number }[] {
  return nodes.flatMap((node) => {
    const row = { node, depth }
    if (isGroup(node) && !node.collapsed) return [row, ...flatten(node.children, depth + 1)]
    return [row]
  })
}
