import { describe, expect, it } from 'vitest'
import { linkableTo, linkedIds, resolveLinks } from './groupLinks'
import { bumpUids, cloneNodes, defaultParams, nextLayerId } from './nodeFactory'
import { DEFAULT_TRANSFORM, type EffectInstance, type Group, type Layer, type LayerNode } from './tree'
import { decodeWeights } from '../effects/types'

/**
 * What a group effect links from outside. What must not break: never drawing a
 * group inside itself, surviving deleted ids, and copies pointing to copies.
 */

const layer = (id: string, extra: Partial<Layer> = {}): Layer =>
  ({ kind: 'layer', id, name: id, visible: true, transform: DEFAULT_TRANSFORM(), effects: [], maskMode: null, ...extra }) as Layer
const emitter = (links: string[], weights: Record<string, number> = {}): EffectInstance => ({
  id: `fx-${links.join('-')}`,
  type: 'emitter',
  enabled: true,
  random: null,
  params: {
    ...defaultParams('emitter'),
    links: { kind: 'text', value: JSON.stringify(links) },
    weights: { kind: 'text', value: JSON.stringify(weights) },
  },
})
const group = (id: string, children: LayerNode[], effects: EffectInstance[] = [], extra: Partial<Group> = {}): Group =>
  ({ kind: 'group', id, name: id, visible: true, transform: DEFAULT_TRANSFORM(), effects, maskMode: null, children, ...extra }) as Group

const ids = (layers: LayerNode[], id: string) =>
  (resolveLinks(layers).ofGroup.get(id) ?? []).map((l) => l.node.id)

describe('links of a group effect', () => {
  it('finds a layer at any level, and forgets a deleted one', () => {
    const g = group('g', [], [emitter(['a', 'gone', 'b'])])
    expect(ids([g, layer('a'), group('h', [layer('b')])], 'g')).toEqual(['a', 'b'])
  })

  it('never links itself, what contains it, or its own children', () => {
    const g = group('g', [layer('c')], [emitter(['g', 'out', 'c', 'a'])])
    const layers = [group('out', [g]), layer('a')]
    expect(ids(layers, 'g')).toEqual(['a'])
    expect(linkableTo(layers, 'g')).toEqual([])
  })

  it('two emitters cannot link each other in a circle', () => {
    const layers = [group('g', [], [emitter(['h'])]), group('h', [], [emitter(['g'])])]
    expect(ids(layers, 'g')).toEqual(['h'])
    expect(ids(layers, 'h')).toEqual([])
    expect(linkableTo(layers, 'h')).toEqual([])
  })

  it('leaves out masks and what another effect already uses', () => {
    const layers = [
      group('g', [], [emitter(['m', 'x', 'a'])]),
      group('h', [layer('x')], [emitter([])]),
      layer('m', { maskMode: 'alpha' }),
      layer('a'),
    ]
    expect(ids(layers, 'g')).toEqual(['a'])
    expect(resolveLinks(layers).byId.get('a')?.mask?.id).toBe('m')
  })

  it('with the effect off nothing is linked, and a hidden group hides its layers', () => {
    const off = { ...emitter(['a']), enabled: false }
    expect(ids([group('g', [], [off]), layer('a')], 'g')).toEqual([])
    const layers = [group('g', [], [emitter(['a'])]), group('h', [layer('a')], [], { visible: false })]
    expect(resolveLinks(layers).byId.get('a')?.shown).toBe(false)
  })
})

describe('copying links', () => {
  const g = group('g', [layer('c')], [emitter(['a'], { a: 2, c: 3 })])

  it('the group on its own keeps linking the same layer', () => {
    const [copy] = cloneNodes([g], []) as [Group]
    expect(linkedIds(copy.effects[0])).toEqual(['a'])
    const w = copy.effects[0].params.weights
    expect(w.kind === 'text' && decodeWeights(w.value)).toEqual({ a: 2, [copy.children[0].id]: 3 })
  })

  it('together with the layer, each copy goes with its own', () => {
    const [copy, a] = cloneNodes([g, layer('a')], []) as [Group, Layer]
    expect(a.id).not.toBe('a')
    expect(linkedIds(copy.effects[0])).toEqual([a.id])
    expect(linkedIds(g.effects[0])).toEqual(['a'])
  })

  it('a new layer never inherits the id of a deleted linked one', () => {
    bumpUids([group('ly1', [], [emitter(['ly7000'])])])
    expect(nextLayerId()).toBe('ly7001')
  })
})
