import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RAMP,
  DEFAULT_TRANSFORM,
  cloneParam,
  normalizeStops,
  allLayers,
  allNodes,
  ancestorsOf,
  extractNode,
  extractNodes,
  findNode,
  flatten,
  groupNodes,
  hasVisibleCamera,
  insertNodes,
  isDescendant,
  lastRootId,
  mapNode,
  replaceNode,
  resolveDropLevel,
  topLevelIds,
  type Group,
  type ParamState,
  type RampStop,
  type Layer,
  type LayerNode,
} from './tree'

/**
 * The layer tree is where it is easiest to break something without noticing:
 * moving, grouping and deleting in bulk are recursive, and every operation has
 * to be IMMUTABLE (the history keeps snapshots; if the tree were mutated, a ⌘Z
 * would hand back the already-modified state).
 */

const layer = (id: string, extra: Partial<Layer> = {}): Layer => ({
  kind: 'layer',
  id,
  name: id,
  visible: true,
  blend: 'normal',
  transform: DEFAULT_TRANSFORM(),
  effects: [],
  clip: null,
  pingPong: false,
  depth: null,
  text: null,
  maskMode: null,
  maskInvert: false,
  span: null,
  imageUrl: null,
  imageName: null,
  mediaType: 'image',
  shape: null,
  camera: null,
  gradient: null,
  ...extra,
})

const group = (id: string, children: LayerNode[], extra: Partial<Group> = {}): Group => ({
  kind: 'group',
  id,
  name: id,
  visible: true,
  blend: 'normal',
  transform: DEFAULT_TRANSFORM(),
  effects: [],
  maskMode: null,
  maskInvert: false,
  span: null,
  children,
  collapsed: false,
  ...extra,
})

/** a · G[b · H[c]] · d — two levels of nesting, which is where everything breaks. */
const tree = (): LayerNode[] => [
  layer('a'),
  group('G', [layer('b'), group('H', [layer('c')])]),
  layer('d'),
]

const ids = (nodes: LayerNode[]) => nodes.map((n) => n.id)

/** Any numeric control, taken from the neutral placement. */
const still: ParamState = DEFAULT_TRANSFORM().scale

describe('findNode', () => {
  it('encuentra en la raíz y en cualquier profundidad', () => {
    expect(findNode(tree(), 'a')?.id).toBe('a')
    expect(findNode(tree(), 'b')?.id).toBe('b')
    expect(findNode(tree(), 'c')?.id).toBe('c')
  })

  it('devuelve null si no está', () => {
    expect(findNode(tree(), 'zzz')).toBeNull()
  })
})

describe('mapNode', () => {
  it('transforma el nodo anidado sin tocar el original', () => {
    const original = tree()
    const next = mapNode(original, 'c', (n) => ({ ...n, name: 'cambiado' }))
    expect(findNode(next, 'c')?.name).toBe('cambiado')
    // The starting tree is untouched: that is what makes the history trustworthy.
    expect(findNode(original, 'c')?.name).toBe('c')
  })
})

describe('replaceNode', () => {
  it('sustituye EN SU SITIO, sin mover el resto de la pila', () => {
    const next = replaceNode(tree(), 'G', layer('nuevo'))
    expect(ids(next)).toEqual(['a', 'nuevo', 'd'])
  })
})

describe('extractNode', () => {
  it('saca el nodo y lo devuelve aparte', () => {
    const { nodes, removed } = extractNode(tree(), 'b')
    expect(removed?.id).toBe('b')
    expect(findNode(nodes, 'b')).toBeNull()
    // Its siblings are where they were.
    expect(findNode(nodes, 'c')?.id).toBe('c')
  })

  it('se lleva el grupo entero con sus hijos', () => {
    const { nodes, removed } = extractNode(tree(), 'G')
    expect(ids(nodes)).toEqual(['a', 'd'])
    expect(allLayers([removed!]).map((n) => n.id)).toEqual(['b', 'c'])
  })
})

describe('extractNodes', () => {
  it('saca varios a la vez, en orden de documento', () => {
    const { nodes, removed } = extractNodes(tree(), new Set(['a', 'd']))
    expect(ids(nodes)).toEqual(['G'])
    expect(ids(removed)).toEqual(['a', 'd'])
  })

  it('un hijo de un extraído NO se extrae por separado (viaja con su padre)', () => {
    // If 'c' were lifted out as well as inside 'H', it would end up duplicated.
    const { removed } = extractNodes(tree(), new Set(['G', 'c']))
    expect(ids(removed)).toEqual(['G'])
    expect(allLayers(removed).map((n) => n.id)).toEqual(['b', 'c'])
  })
})

describe('insertNodes', () => {
  const bloque = [layer('x'), layer('y')]

  it('sin objetivo, al principio de la pila', () => {
    expect(ids(insertNodes(tree(), bloque, null, 'before'))).toEqual([
      'x', 'y', 'a', 'G', 'd',
    ])
  })

  it('antes y después del objetivo, conservando el orden del bloque', () => {
    expect(ids(insertNodes(tree(), bloque, 'G', 'before'))).toEqual([
      'a', 'x', 'y', 'G', 'd',
    ])
    expect(ids(insertNodes(tree(), bloque, 'G', 'after'))).toEqual([
      'a', 'G', 'x', 'y', 'd',
    ])
  })

  it('dentro del grupo, por arriba o por abajo', () => {
    const arriba = insertNodes(tree(), bloque, 'G', 'inside-top')
    expect(ids((findNode(arriba, 'G') as Group).children)).toEqual(['x', 'y', 'b', 'H'])

    const abajo = insertNodes(tree(), bloque, 'G', 'inside-bottom')
    expect(ids((findNode(abajo, 'G') as Group).children)).toEqual(['b', 'H', 'x', 'y'])
  })

  it('soltar dentro despliega el grupo (o no se vería lo que acabas de meter)', () => {
    const plegado = [group('G', [layer('b')], { collapsed: true })]
    const next = insertNodes(plegado, bloque, 'G', 'inside-top')
    expect((findNode(next, 'G') as Group).collapsed).toBe(false)
  })
})

describe('topLevelIds', () => {
  it('descarta los que cuelgan de otro seleccionado', () => {
    expect(topLevelIds(tree(), new Set(['G', 'b', 'c']))).toEqual(['G'])
  })

  it('devuelve en orden de documento, no en el de selección', () => {
    expect(topLevelIds(tree(), new Set(['d', 'a']))).toEqual(['a', 'd'])
  })
})

describe('ancestorsOf', () => {
  it('devuelve los grupos del más externo al más cercano', () => {
    expect(ids(ancestorsOf(tree(), 'c'))).toEqual(['G', 'H'])
  })

  it('un nodo de la raíz no cuelga de nadie', () => {
    expect(ancestorsOf(tree(), 'a')).toEqual([])
  })

  it('el grupo no se cuenta a sí mismo', () => {
    expect(ids(ancestorsOf(tree(), 'H'))).toEqual(['G'])
  })

  it('un id que no existe no deja el camino a medias', () => {
    expect(ancestorsOf(tree(), 'zzz')).toEqual([])
  })
})

describe('groupNodes', () => {
  const make = (children: LayerNode[]) => group('NUEVO', children)

  it('coloca el grupo donde estaba el nodo más alto', () => {
    const { nodes } = groupNodes(tree(), new Set(['G', 'd']), make)
    expect(ids(nodes)).toEqual(['a', 'NUEVO'])
  })

  it('conserva el orden de documento aunque vengan de niveles distintos', () => {
    const { group: creado } = groupNodes(tree(), new Set(['d', 'b']), make)
    expect(ids(creado!.children)).toEqual(['b', 'd'])
  })

  it('sin selección no crea nada', () => {
    const { nodes, group: creado } = groupNodes(tree(), new Set<string>(), make)
    expect(creado).toBeNull()
    expect(ids(nodes)).toEqual(['a', 'G', 'd'])
  })
})

describe('isDescendant', () => {
  it('detecta al hijo directo y al nieto', () => {
    expect(isDescendant(tree(), 'G', 'b')).toBe(true)
    expect(isDescendant(tree(), 'G', 'c')).toBe(true)
  })

  it('una capa no tiene descendientes', () => {
    expect(isDescendant(tree(), 'a', 'b')).toBe(false)
  })
})

describe('recorridos', () => {
  it('allLayers devuelve solo hojas, en orden de pila', () => {
    expect(allLayers(tree()).map((n) => n.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('allNodes incluye también los grupos', () => {
    expect(allNodes(tree()).map((n) => n.id)).toEqual(['a', 'G', 'b', 'H', 'c', 'd'])
  })

  it('flatten sangra por profundidad y respeta los grupos plegados', () => {
    expect(flatten(tree()).map((r) => [r.node.id, r.depth])).toEqual([
      ['a', 0], ['G', 0], ['b', 1], ['H', 1], ['c', 2], ['d', 0],
    ])

    const plegado = [group('G', [layer('b')], { collapsed: true }), layer('d')]
    expect(flatten(plegado).map((r) => r.node.id)).toEqual(['G', 'd'])
  })
})

/**
 * This is what makes it possible to DRAG a layer out of a group. Without
 * choosing a level, every destination at the end of a group falls back inside
 * it.
 */
describe('resolveDropLevel', () => {
  // a · G[b · H[c]] · d  →  a(0) G(0) b(1) H(1) c(2) d(0)
  const rows = flatten(tree())
  const bajo = (id: string, level: number) =>
    resolveDropLevel(rows, rows.findIndex((r) => r.node.id === id), level)

  it('debajo de la última fila de un grupo, la sangría elige el nivel', () => {
    // 'c' is the last of H, which is the last of G: the same gap on screen
    // stands for three different places in the tree.
    expect(bajo('c', 2)).toBe('c') // inside H, where it already was
    expect(bajo('c', 1)).toBe('H') // out of H but inside G
    expect(bajo('c', 0)).toBe('G') // all the way out: the root
  })

  it('recorta el nivel al rango posible en vez de fallar', () => {
    // No deeper than the row you come from, no shallower than the one below:
    // the mouse leaves the list and the destination still has to be one of the
    // valid ones.
    expect(bajo('c', 9)).toBe('c')
    expect(bajo('c', -3)).toBe('G')
  })

  it('sin ambigüedad, el nivel no pinta nada', () => {
    // 'b' has 'H' below it, a sibling: the gap is a single place.
    for (const level of [0, 1, 2]) expect(bajo('b', level)).toBe('b')
    // 'a' and the next one are both at the root.
    for (const level of [0, 1, 2]) expect(bajo('a', level)).toBe('a')
  })

  it('la última fila de todas puede salir hasta la raíz', () => {
    const anidado = flatten([group('G', [group('H', [layer('c')])])])
    const i = anidado.length - 1
    expect(resolveDropLevel(anidado, i, 2)).toBe('c')
    expect(resolveDropLevel(anidado, i, 0)).toBe('G')
  })
})

/**
 * Since v10 a control may not be a number. What is tested here is the piece
 * holding up everything else: a ramp is ALWAYS sorted and always has two stops.
 * Without that, the interpolator divides by zero the moment someone deletes the
 * second-to-last one or drags a stop past another.
 */
describe('normalizeStops', () => {
  it('ordena las paradas por posición', () => {
    const out = normalizeStops([
      { at: 0.8, color: 0xff0000 },
      { at: 0.1, color: 0x00ff00 },
      { at: 0.4, color: 0x0000ff },
    ])
    expect(out.map((s) => s.at)).toEqual([0.1, 0.4, 0.8])
    expect(out[0].color).toBe(0x00ff00)
  })

  it('recorta posiciones y colores fuera de rango', () => {
    const out = normalizeStops([
      { at: -3, color: -1 },
      { at: 9, color: 0xffffff + 500 },
    ])
    expect(out.map((s) => s.at)).toEqual([0, 1])
    expect(out.map((s) => s.color)).toEqual([0, 0xffffff])
  })

  it('completa hasta DOS paradas, que es el mínimo con el que se interpola', () => {
    expect(normalizeStops([]).length).toBe(2)
    expect(normalizeStops(null).length).toBe(2)
    // With only one, it is kept and given a partner at the opposite end: the
    // chosen colour is not lost just because the other was deleted.
    const baja = normalizeStops([{ at: 0.2, color: 0xff0000 }])
    expect(baja.length).toBe(2)
    expect(baja[0]).toEqual({ at: 0.2, color: 0xff0000 })
    const alta = normalizeStops([{ at: 0.9, color: 0xff0000 }])
    expect(alta[1]).toEqual({ at: 0.9, color: 0xff0000 })
  })

  it('tira las paradas con campos que no son números', () => {
    const out = normalizeStops([
      { at: 0.5, color: 0xff0000 },
      { at: 'x', color: 1 } as unknown as RampStop,
    ])
    expect(out.length).toBe(2)
    expect(out.some((s) => s.color === 0xff0000)).toBe(true)
  })
})

describe('cloneParam', () => {
  it('copia una rampa SIN compartir las paradas', () => {
    const original: ParamState = { kind: 'ramp', stops: DEFAULT_RAMP() }
    const copia = cloneParam(original)
    expect(copia).toEqual(original)
    // If they were shared, editing one effect's ramp would change the one it
    // was duplicated from — exactly the bug `cloneParams` exists to avoid.
    ;(copia as { stops: RampStop[] }).stops[0].color = 0x123456
    expect((original as { stops: RampStop[] }).stops[0].color).toBe(0x000000)
  })

  it('copia los tres tipos conservando su discriminante', () => {
    expect(cloneParam({ kind: 'text', value: 'A' }).kind).toBe('text')
    expect(cloneParam({ kind: 'ramp', stops: DEFAULT_RAMP() }).kind).toBe('ramp')
    expect(cloneParam(still).kind).toBe('number')
  })
})

describe('lastRootId', () => {
  it('devuelve el último nodo de la raíz, no el último de la lista plana', () => {
    // 'c' is the last ROW, but it sits inside two groups. Dropping in the gap
    // at the end of the list has to point at the root.
    expect(lastRootId(tree())).toBe('d')
    expect(lastRootId([group('G', [layer('b')])])).toBe('G')
  })

  it('sin capas no hay destino', () => {
    expect(lastRootId([])).toBeNull()
  })
})

describe('hasVisibleCamera', () => {
  it('una cámara visible cuenta, también dentro de un grupo', () => {
    expect(hasVisibleCamera([layer('a'), layer('c', { mediaType: 'camera' })])).toBe(true)
    expect(hasVisibleCamera([group('G', [layer('c', { mediaType: 'camera' })])])).toBe(true)
  })

  it('oculta, o dentro de un grupo oculto, no cuenta', () => {
    // It does not appear in what is exported: it has no business blocking the export.
    expect(hasVisibleCamera([layer('c', { mediaType: 'camera', visible: false })])).toBe(false)
    expect(
      hasVisibleCamera([group('G', [layer('c', { mediaType: 'camera' })], { visible: false })]),
    ).toBe(false)
  })

  it('sin cámaras, no', () => {
    expect(hasVisibleCamera([layer('a'), group('G', [layer('b')])])).toBe(false)
  })
})
