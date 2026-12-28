import { describe, expect, it } from 'vitest'
import { parsePathD, simplificar } from './svgPath'
import { parseTransform, primitivaAD } from './svgImport'

/** Is point (x, y) in the list, within tolerance? */
const tiene = (ps: { x: number; y: number }[], x: number, y: number, eps = 0.01) =>
  ps.some((p) => Math.abs(p.x - x) < eps && Math.abs(p.y - y) < eps)

describe('la `d` de un SVG a polilíneas', () => {
  it('rectas absolutas y relativas dan los mismos puntos', () => {
    const abs = parsePathD('M 0 0 L 10 0 L 10 10')
    const rel = parsePathD('m 0 0 l 10 0 l 0 10')
    expect(abs[0].points).toEqual(rel[0].points)
    expect(abs[0].points).toHaveLength(3)
  })

  it('H y V mueven en un solo eje', () => {
    const [t] = parsePathD('M 5 5 H 20 V 30')
    expect(t.points[1]).toEqual({ x: 20, y: 5 })
    expect(t.points[2]).toEqual({ x: 20, y: 30 })
  })

  it('Z cierra el trazado y empieza otro', () => {
    const ts = parsePathD('M 0 0 L 10 0 L 10 10 Z M 20 20 L 30 20')
    expect(ts).toHaveLength(2)
    expect(ts[0].closed).toBe(true)
    expect(ts[1].closed).toBe(false)
    expect(ts[1].points[0]).toEqual({ x: 20, y: 20 })
  })

  it('una cúbica pasa por sus extremos y se curva por el medio', () => {
    const [t] = parsePathD('M 0 0 C 0 10 10 10 10 0')
    expect(t.points[0]).toEqual({ x: 0, y: 0 })
    expect(t.points[t.points.length - 1].x).toBeCloseTo(10)
    expect(t.points[t.points.length - 1].y).toBeCloseTo(0)
    // The midpoint of that curve sits at height 7.5.
    expect(tiene(t.points, 5, 7.5, 0.2)).toBe(true)
  })

  it('S refleja el control anterior', () => {
    const conS = parsePathD('M 0 0 C 0 10 10 10 10 0 S 20 -10 20 0')
    const aMano = parsePathD('M 0 0 C 0 10 10 10 10 0 C 10 -10 20 -10 20 0')
    expect(conS[0].points.length).toBe(aMano[0].points.length)
    const a = conS[0].points[conS[0].points.length - 1]
    const b = aMano[0].points[aMano[0].points.length - 1]
    expect(a.x).toBeCloseTo(b.x)
    expect(a.y).toBeCloseTo(b.y)
  })

  it('una cuadrática es la cúbica equivalente', () => {
    const q = parsePathD('M 0 0 Q 5 10 10 0')
    const c = parsePathD('M 0 0 C 3.3333 6.6667 6.6667 6.6667 10 0')
    expect(q[0].points[12].x).toBeCloseTo(c[0].points[12].x, 2)
    expect(q[0].points[12].y).toBeCloseTo(c[0].points[12].y, 2)
  })

  it('un arco de media circunferencia pasa por su punto más alto', () => {
    // From (0,0) to (20,0) over the top, radius 10.
    const [t] = parsePathD('M 0 0 A 10 10 0 0 1 20 0')
    expect(t.points[t.points.length - 1].x).toBeCloseTo(20)
    expect(tiene(t.points, 10, -10, 0.3)).toBe(true)
  })

  it('acepta números pegados y negativos sin separador', () => {
    const [t] = parsePathD('M0 0L10-5L.5.5')
    expect(t.points[1]).toEqual({ x: 10, y: -5 })
    expect(t.points[2]).toEqual({ x: 0.5, y: 0.5 })
  })

  it('repite el comando cuando vienen más parámetros', () => {
    const [t] = parsePathD('M 0 0 L 1 0 2 0 3 0')
    expect(t.points).toHaveLength(4)
    expect(t.points[3]).toEqual({ x: 3, y: 0 })
  })

  it('un trazado con un solo punto no cuenta', () => {
    expect(parsePathD('M 5 5')).toHaveLength(0)
  })
})

it('reads an arc whose flags are glued to the next number', () => {
  expect(parsePathD('M0 0a5 5 0 0110 0')).toEqual(parsePathD('M0 0a5 5 0 0 1 10 0'))
  expect(parsePathD('M0 0a5 5 0 01.5.5-1 2')).toEqual(parsePathD('M0 0a5 5 0 0 1 .5 .5 -1 2'))
  expect(parsePathD('M0 0a5 5 0 0110 0')).toHaveLength(1)
})

describe('simplificar', () => {
  it('una recta se queda en sus extremos', () => {
    const recta = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0 }))
    expect(simplificar(recta, 0.1)).toHaveLength(2)
  })

  it('una esquina se conserva', () => {
    const puntos = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]
    const out = simplificar(puntos, 0.1)
    expect(out).toHaveLength(3)
    expect(out[1]).toEqual({ x: 10, y: 0 })
  })

  it('con tolerancia 0 no toca nada', () => {
    const puntos = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]
    expect(simplificar(puntos, 0)).toHaveLength(3)
  })

  it('una curva conserva bastantes puntos y muchos menos que los muestreados', () => {
    const [t] = parsePathD('M 0 0 C 0 20 20 20 20 0')
    const out = simplificar(t.points, 0.2)
    expect(out.length).toBeGreaterThan(3)
    expect(out.length).toBeLessThan(t.points.length)
  })
})

describe('las piezas del importador de SVG que no necesitan navegador', () => {
  it('`transform` compone en el orden en que se escribe', () => {
    // Translate first, then scale: point (1,0) ends up at (12,0).
    const m = parseTransform('translate(10 0) scale(2)')
    expect(m[4]).toBeCloseTo(10)
    expect(m[0]).toBeCloseTo(2)
  })

  it('`rotate` con centro gira alrededor de ese punto', () => {
    const m = parseTransform('rotate(90 10 10)')
    // Point (10, 0) run through the matrix.
    const p = { x: m[0] * 10 + m[4], y: m[1] * 10 + m[5] }
    // (10,0) rotated 90° around (10,10) lands on (20,10).
    expect(p.x).toBeCloseTo(20)
    expect(p.y).toBeCloseTo(10)
  })

  it('sin transform, la identidad', () => {
    expect(parseTransform(null)).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('un rect sin esquinas es un rectángulo cerrado de cuatro puntos', () => {
    const d = primitivaAD('rect', (n) => ({ x: '0', y: '0', width: '10', height: '4' })[n] ?? null)
    const [t] = parsePathD(d!)
    expect(t.closed).toBe(true)
    expect(t.points).toHaveLength(4)
  })

  it('un círculo pasa por sus cuatro extremos', () => {
    const d = primitivaAD('circle', (n) => ({ cx: '0', cy: '0', r: '10' })[n] ?? null)
    const [t] = parsePathD(d!)
    const cerca = (x: number, y: number) =>
      t.points.some((p) => Math.abs(p.x - x) < 0.4 && Math.abs(p.y - y) < 0.4)
    expect(cerca(10, 0)).toBe(true)
    expect(cerca(-10, 0)).toBe(true)
    expect(cerca(0, 10)).toBe(true)
    expect(cerca(0, -10)).toBe(true)
  })

  it('un polygon se cierra y una polyline no', () => {
    const attr = (n: string) => (n === 'points' ? '0,0 10,0 10,10' : null)
    expect(parsePathD(primitivaAD('polygon', attr)!)[0].closed).toBe(true)
    expect(parsePathD(primitivaAD('polyline', attr)!)[0].closed).toBe(false)
  })

  it('una primitiva sin tamaño no da trazado', () => {
    expect(primitivaAD('rect', () => '0')).toBeNull()
    expect(primitivaAD('circle', (n) => (n === 'r' ? '0' : '5'))).toBeNull()
  })
})
