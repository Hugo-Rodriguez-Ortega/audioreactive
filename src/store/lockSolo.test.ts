import { describe, expect, it } from 'vitest'
import { applySolo, lockedIds, soloHiddenIds } from './lockSolo'
import { useStore } from './useStore'
import { migrateDoc } from './migrations'
import { DEFAULT_GUIDES } from './guides'
import type { LayerNode } from './tree'

const layer = (id: string, extra: object = {}) =>
  ({ id, kind: 'layer', visible: true, maskMode: null, ...extra }) as unknown as LayerNode
const group = (id: string, children: LayerNode[], extra: object = {}) =>
  ({ ...layer(id, extra), kind: 'group', children }) as unknown as LayerNode

describe('lock', () => {
  it('a locked group locks its contents', () => {
    const tree = [group('g', [layer('a')], { locked: true }), layer('b')]
    expect([...lockedIds(tree)]).toEqual(['g', 'a'])
  })
})

describe('solo', () => {
  const tree = [group('g', [layer('a'), layer('b')]), layer('m', { maskMode: 'alpha' }), layer('c')]

  it('keeps the node, its group and nothing else', () => {
    expect([...soloHiddenIds(tree, 'a')].sort()).toEqual(['b', 'c', 'm'])
  })
  it('keeps a mask with what it clips, either way round', () => {
    expect([...soloHiddenIds(tree, 'c')]).toEqual(['g', 'a', 'b'])
    expect([...soloHiddenIds(tree, 'm')]).toEqual(['g', 'a', 'b'])
  })
  it('changes nothing with no solo or a solo that is gone', () => {
    expect(applySolo(tree, null)).toBe(tree)
    expect(applySolo(tree, 'zzz')).toBe(tree)
  })
})

describe('in the store', () => {
  it('lock and aids are undone and redone; solo is not history', () => {
    const s = () => useStore.getState()
    const id = s().addShape('rect')
    const before = s().past.length
    s().toggleLayerLocked(id)
    s().setGuides({ grid: true })
    s().setGuides({ margin: 100 })
    s().setGuides({ margin: 120 })
    s().toggleSolo(id)
    expect(s().past.length).toBe(before + 3)
    s().undo()
    s().undo()
    expect(s().guides).toEqual(DEFAULT_GUIDES())
    s().undo()
    expect(s().layers[0].locked).toBeUndefined()
    s().redo()
    s().redo()
    expect(s().layers[0].locked).toBe(true)
    expect(s().guides.grid).toBe(true)
  })

  it('a saved project keeps them and an old one opens with them off', () => {
    const saved = { version: 24, layers: [{ ...layer('a'), locked: true }], guides: { snap: true } }
    const doc = migrateDoc<{ layers: LayerNode[]; guides: unknown }>(saved)!
    expect(doc.layers[0].locked).toBe(true)
    expect(doc.guides).toEqual({ ...DEFAULT_GUIDES(), snap: true })
    expect(migrateDoc<{ guides: unknown }>({ version: 23, layers: [] })!.guides).toEqual(DEFAULT_GUIDES())
  })
})
