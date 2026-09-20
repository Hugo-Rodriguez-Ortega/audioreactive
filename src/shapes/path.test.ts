import { describe, expect, it } from 'vitest'
import { samplePath, trimPath } from './path'

/**
 * Path geometry. What is watched here: that the smoothed curve passes THROUGH
 * the points, that closing comes back to the first one, and that trimming shows
 * exactly the right stretch — including wrapping around on a closed path.
 */

const cuadrado = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
]
const largo = (l: { x: number; y: number }[]) =>
  l.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - l[i].x, p.y - l[i].y), 0)

describe('samplePath', () => {
  it('sin suavizar son las rectas entre los puntos', () => {
    expect(samplePath(cuadrado, false, 0)).toEqual(cuadrado)
  })
  it('cerrado vuelve al primero', () => {
    const l = samplePath(cuadrado, true, 0)
    expect(l[l.length - 1]).toEqual(cuadrado[0])
    expect(largo(l)).toBeCloseTo(40)
  })
  it('suavizada, la curva pasa POR los puntos marcados', () => {
    const l = samplePath(cuadrado, true, 1)
    for (const p of cuadrado) {
      expect(l.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-9)).toBe(true)
    }
  })
  it('con menos de dos puntos no hay línea que muestrear', () => {
    expect(samplePath([{ x: 1, y: 1 }], false, 1)).toHaveLength(1)
  })
})

describe('trimPath', () => {
  const linea = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ]
  it('entero, la línea entera', () => {
    const [t] = trimPath(linea, false, 0, 100, 0)
    expect(largo(t)).toBeCloseTo(100)
  })
  it('recortada, el trozo justo', () => {
    const [t] = trimPath(linea, false, 25, 75, 0)
    expect(t[0].x).toBeCloseTo(25)
    expect(t[t.length - 1].x).toBeCloseTo(75)
  })
  it('abierta, desplazar no da la vuelta: lo que se sale no se ve', () => {
    const [t] = trimPath(linea, false, 0, 50, 70)
    expect(t[0].x).toBeCloseTo(70)
    expect(t[t.length - 1].x).toBeCloseTo(100)
  })
  it('cerrada, desplazar SÍ da la vuelta por el punto de partida', () => {
    const l = samplePath(cuadrado, true, 0)
    const trozos = trimPath(l, true, 0, 50, 75)
    expect(trozos).toHaveLength(2)
    expect(largo(trozos[0]) + largo(trozos[1])).toBeCloseTo(20)
  })
  it('inicio y fin iguales no enseñan nada', () => {
    expect(trimPath(linea, false, 40, 40, 0)).toEqual([])
  })
})
