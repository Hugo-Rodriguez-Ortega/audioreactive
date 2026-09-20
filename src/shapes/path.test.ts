import { describe, expect, it } from 'vitest'
import { insertPoint, nearestOnPath, samplePath, trimPath } from './path'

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

describe('insertar un punto en mitad de un tramo', () => {
  const cuadrado = [
    { x: -10, y: -10 },
    { x: 10, y: -10 },
    { x: 10, y: 10 },
    { x: -10, y: 10 },
  ]

  it('encuentra el punto de la línea bajo el cursor y entre qué puntos cae', () => {
    // Justo encima del lado de arriba, un poco por fuera de la línea.
    const r = nearestOnPath(cuadrado, false, 0, { x: 0, y: -13 })!
    expect(r.segmento).toBe(0)
    expect(r.punto.x).toBeCloseTo(0)
    expect(r.punto.y).toBeCloseTo(-10)
    expect(r.dist).toBeCloseTo(3)
  })

  it('el punto nuevo entra DENTRO del tramo, no al final de la lista', () => {
    const r = nearestOnPath(cuadrado, false, 0, { x: 0, y: -13 })!
    const con = insertPoint(cuadrado, r.segmento, r.punto)
    expect(con).toHaveLength(5)
    expect(con[1]).toEqual({ x: 0, y: -10 })
    // Y los de alrededor siguen en su sitio, en su orden.
    expect(con[0]).toEqual(cuadrado[0])
    expect(con[2]).toEqual(cuadrado[1])
  })

  it('cerrado, el último tramo es el que vuelve al primer punto', () => {
    // A la izquierda, a media altura: el lado que cierra la figura.
    const r = nearestOnPath(cuadrado, true, 0, { x: -13, y: 0 })!
    expect(r.segmento).toBe(3)
    const con = insertPoint(cuadrado, r.segmento, r.punto)
    // Va al final, que en un trazado cerrado es justo antes de volver al primero.
    expect(con).toHaveLength(5)
    expect(con[4].x).toBeCloseTo(-10)
    expect(con[4].y).toBeCloseTo(0)
  })

  it('con suavizado, el punto cae sobre la CURVA y no sobre la recta', () => {
    // Tres puntos en pico: la curva suavizada se aparta de las rectas.
    const pico = [
      { x: -10, y: 0 },
      { x: 0, y: -10 },
      { x: 10, y: 0 },
    ]
    const objetivo = { x: -5, y: -2 }
    const recto = nearestOnPath(pico, false, 0, objetivo)!
    const curvo = nearestOnPath(pico, false, 1, objetivo)!
    // El mismo cursor da dos sitios distintos, y el de la curva está más cerca
    // de donde de verdad se ve la línea.
    expect(Math.hypot(curvo.punto.x - recto.punto.x, curvo.punto.y - recto.punto.y)).toBeGreaterThan(0.2)
    expect(curvo.segmento).toBe(0)
  })

  it('con menos de dos puntos no hay línea sobre la que insertar', () => {
    expect(nearestOnPath([{ x: 0, y: 0 }], false, 0, { x: 1, y: 1 })).toBeNull()
  })
})
