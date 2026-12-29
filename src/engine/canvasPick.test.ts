import { describe, expect, it } from 'vitest'
import { dentro, elegirEn, entrarEn, type Medir, type Punto } from './canvasPick'
import { DEFAULT_TRANSFORM, type Group, type Layer, type LayerNode } from '../store/tree'

/**
 * Click-to-select on the canvas. What is watched here is the MODEL (which level
 * the click picks, who is on top, what cannot be picked), not the engine's
 * maths: the boxes are given by hand.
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

/** A rectangle on screen, as the engine would give it. */
const rect = (x0: number, y0: number, x1: number, y1: number): Punto[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]

/** A measurer that answers with fixed boxes and notes what it is asked for. */
function medidor(cajas: Record<string, Punto[]>) {
  const pedidos: string[][] = []
  const medir: Medir = (ids) => {
    pedidos.push(ids)
    return ids.filter((id) => cajas[id]).map((id) => ({ id, points: cajas[id] }))
  }
  return { medir, pedidos }
}

/*
  The scene used by every test:

    top     a   (0,0)-(10,10)
            G   (20,0)-(60,40), a group holding
              b (20,0)-(40,20)
              c (30,10)-(60,40)
    bottom  fondo (0,0)-(100,100), full bleed
*/
const escena = (): LayerNode[] => [
  layer('a'),
  group('G', [layer('b'), layer('c')]),
  layer('fondo'),
]
const cajas = {
  a: rect(0, 0, 10, 10),
  G: rect(20, 0, 60, 40),
  b: rect(20, 0, 40, 20),
  c: rect(30, 10, 60, 40),
  fondo: rect(0, 0, 100, 100),
}

describe('dentro', () => {
  it('distingue dentro y fuera de un rectángulo', () => {
    expect(dentro({ x: 5, y: 5 }, rect(0, 0, 10, 10))).toBe(true)
    expect(dentro({ x: 15, y: 5 }, rect(0, 0, 10, 10))).toBe(false)
  })

  it('funciona con una caja girada 45°', () => {
    // A diamond centred on (0,0) with its tips at 10.
    const rombo = [
      { x: 0, y: -10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: -10, y: 0 },
    ]
    expect(dentro({ x: 0, y: 0 }, rombo)).toBe(true)
    // The corner of the straight box around it falls OUTSIDE the diamond.
    expect(dentro({ x: 8, y: 8 }, rombo)).toBe(false)
  })

  it('le da igual el sentido en que venga recorrida (escala negativa)', () => {
    expect(dentro({ x: 5, y: 5 }, rect(0, 0, 10, 10).reverse())).toBe(true)
  })
})

describe('elegirEn — un clic', () => {
  it('coge el de más arriba cuando se solapan', () => {
    const { medir } = medidor(cajas)
    expect(elegirEn(escena(), null, medir, { x: 5, y: 5 })).toBe('a')
  })

  it('coge el de abajo donde el de arriba no llega', () => {
    const { medir } = medidor(cajas)
    expect(elegirEn(escena(), null, medir, { x: 80, y: 80 })).toBe('fondo')
  })

  it('un grupo se coge ENTERO desde fuera, no lo que tiene dentro', () => {
    const { medir } = medidor(cajas)
    expect(elegirEn(escena(), null, medir, { x: 25, y: 5 })).toBe('G')
    expect(elegirEn(escena(), 'a', medir, { x: 25, y: 5 })).toBe('G')
  })

  it('dentro de un grupo, un clic coge a los hermanos directamente', () => {
    const { medir } = medidor(cajas)
    // With «b» active you are working inside G: clicking «c» picks it.
    expect(elegirEn(escena(), 'b', medir, { x: 50, y: 30 })).toBe('c')
  })

  it('y un clic fuera del grupo vuelve a subir de nivel', () => {
    const { medir } = medidor(cajas)
    expect(elegirEn(escena(), 'b', medir, { x: 5, y: 5 })).toBe('a')
    expect(elegirEn(escena(), 'b', medir, { x: 80, y: 80 })).toBe('fondo')
  })

  it('en vacío no coge nada', () => {
    const { medir } = medidor(cajas)
    expect(elegirEn(escena(), null, medir, { x: 200, y: 200 })).toBeNull()
  })

  it('lo oculto no se coge: el clic pasa a lo de debajo', () => {
    const { medir } = medidor(cajas)
    const capas = escena()
    capas[0] = layer('a', { visible: false })
    expect(elegirEn(capas, null, medir, { x: 5, y: 5 })).toBe('fondo')
  })

  it('una máscara no se queda el clic de lo que recorta', () => {
    const { medir } = medidor(cajas)
    const capas = escena()
    capas[0] = layer('a', { maskMode: 'alpha' })
    expect(elegirEn(capas, null, medir, { x: 5, y: 5 })).toBe('fondo')
  })

  it('no le pide al motor la caja de lo que no se puede coger', () => {
    const { medir, pedidos } = medidor(cajas)
    const capas = escena()
    capas[0] = layer('a', { visible: false })
    elegirEn(capas, null, medir, { x: 5, y: 5 })
    expect(pedidos.flat()).not.toContain('a')
  })
})

describe('entrarEn — doble clic', () => {
  it('entra en el grupo activo y coge el hijo de debajo', () => {
    const { medir } = medidor(cajas)
    const G = escena()[1]
    expect(entrarEn(G, medir, { x: 25, y: 5 })).toBe('b')
    // Where b and c overlap, b wins: it is higher up.
    expect(entrarEn(G, medir, { x: 35, y: 15 })).toBe('b')
    expect(entrarEn(G, medir, { x: 55, y: 35 })).toBe('c')
  })

  it('fuera de la caja del grupo no entra', () => {
    const { medir } = medidor(cajas)
    expect(entrarEn(escena()[1], medir, { x: 80, y: 80 })).toBeNull()
  })

  it('una capa no tiene dónde entrar', () => {
    const { medir } = medidor(cajas)
    expect(entrarEn(escena()[0], medir, { x: 5, y: 5 })).toBeNull()
    expect(entrarEn(null, medir, { x: 5, y: 5 })).toBeNull()
  })
})

describe('a locked layer', () => {
  it('lets the click through to the one below', () => {
    const top = { id: 'a', visible: true, locked: true, maskMode: null } as unknown as LayerNode
    const below = { id: 'b', visible: true, maskMode: null } as unknown as LayerNode
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    const measure = (ids: string[]) => ids.map((id) => ({ id, points: square }))
    expect(elegirEn([top, below], null, measure, { x: 5, y: 5 })).toBe('b')
  })
})
