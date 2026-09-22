import { describe, expect, it } from 'vitest'
import { applySpans, hasSpans, inSpan, normalizeSpan, snapToBeat, spanSignature } from './nodeSpan'
import { DEFAULT_TRANSFORM, type Group, type Layer, type LayerNode } from './tree'

/**
 * Node spans within the song. What must not break: the edges (the start is
 * included, the end is not), that a group cuts its children, that with no spans
 * a new tree is not built on every frame, and that the fingerprint changes ONLY
 * when crossing an edge (that is what decides when the engine reconciles).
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

const visibles = (nodes: LayerNode[]): string[] =>
  nodes.flatMap((n) => [
    ...(n.visible ? [n.id] : []),
    ...(n.kind === 'group' ? visibles(n.children) : []),
  ])

describe('inSpan', () => {
  it('sin tramo, siempre', () => {
    expect(inSpan(null, 1e6)).toBe(true)
  })
  it('el inicio entra y el final no', () => {
    const s = { start: 2, end: 4 }
    expect(inSpan(s, 1.99)).toBe(false)
    expect(inSpan(s, 2)).toBe(true)
    expect(inSpan(s, 3.99)).toBe(true)
    expect(inSpan(s, 4)).toBe(false)
  })
})

describe('applySpans', () => {
  it('sin tramos devuelve el MISMO árbol (nada que reconciliar)', () => {
    const arbol = [layer('a'), group('G', [layer('b')])]
    expect(applySpans(arbol, 3)).toBe(arbol)
    expect(hasSpans(arbol)).toBe(false)
  })

  it('oculta lo que está fuera de su tramo', () => {
    const arbol = [layer('a', { span: { start: 2, end: 4 } }), layer('b')]
    expect(visibles(applySpans(arbol, 1))).toEqual(['b'])
    expect(visibles(applySpans(arbol, 3))).toEqual(['a', 'b'])
  })

  it('dentro de su tramo devuelve el mismo árbol', () => {
    const arbol = [layer('a', { span: { start: 2, end: 4 } })]
    expect(applySpans(arbol, 3)).toBe(arbol)
  })

  it('un grupo fuera de su tramo corta a sus hijos', () => {
    const arbol = [group('G', [layer('b'), layer('c')], { span: { start: 0, end: 1 } })]
    const fuera = applySpans(arbol, 2)
    expect(fuera[0].visible).toBe(false)
  })

  it('llega a los hijos de un grupo', () => {
    const arbol = [group('G', [layer('b', { span: { start: 5, end: 6 } }), layer('c')])]
    expect(visibles(applySpans(arbol, 1))).toEqual(['G', 'c'])
  })

  it('un nodo ya oculto se queda oculto dentro de su tramo', () => {
    const arbol = [layer('a', { visible: false, span: { start: 0, end: 10 } })]
    expect(visibles(applySpans(arbol, 5))).toEqual([])
  })

  it('no toca el árbol original', () => {
    const arbol = [layer('a', { span: { start: 2, end: 4 } })]
    applySpans(arbol, 0)
    expect(arbol[0].visible).toBe(true)
  })
})

describe('spanSignature', () => {
  it('cambia SOLO al cruzar un borde', () => {
    const arbol = [layer('a', { span: { start: 2, end: 4 } }), layer('b')]
    expect(spanSignature(arbol, 0.5)).toBe(spanSignature(arbol, 1.9))
    expect(spanSignature(arbol, 1.9)).not.toBe(spanSignature(arbol, 2.1))
    expect(spanSignature(arbol, 2.1)).toBe(spanSignature(arbol, 3.9))
    expect(spanSignature(arbol, 3.9)).not.toBe(spanSignature(arbol, 4.1))
  })
  it('sin tramos está vacía', () => {
    expect(spanSignature([layer('a')], 3)).toBe('')
  })
})

describe('snapToBeat', () => {
  it('se pega al pulso más cercano, contando desde el primer golpe', () => {
    // 120 BPM: one beat every 0.5 s, the first one at 0.1.
    expect(snapToBeat(1.32, 120, 0.1)).toBeCloseTo(1.1)
    expect(snapToBeat(1.36, 120, 0.1)).toBeCloseTo(1.6)
  })
  it('sin tempo válido no mueve nada', () => {
    expect(snapToBeat(1.37, 0, 0)).toBe(1.37)
  })
})

describe('normalizeSpan', () => {
  it('lo que no tiene sentido es toda la canción', () => {
    expect(normalizeSpan(undefined)).toBeNull()
    expect(normalizeSpan({ start: 3, end: 2 })).toBeNull()
    expect(normalizeSpan({ start: 'a', end: 2 })).toBeNull()
    expect(normalizeSpan({ start: Number.NaN, end: 2 })).toBeNull()
  })
  it('un inicio negativo se lleva a 0', () => {
    expect(normalizeSpan({ start: -1, end: 2 })).toEqual({ start: 0, end: 2 })
  })
})
