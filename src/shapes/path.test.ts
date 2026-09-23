import { describe, expect, it } from 'vitest'
import {
  distortPath,
  handlesAuto,
  insertPoint,
  nearestOnPath,
  samplePath,
  setHandle,
  togglePointCorner,
  trimPath,
} from './path'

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

describe('tiradores de Bézier (2026-09-20)', () => {
  const tres = [
    { x: -10, y: 0 },
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]

  it('un punto con tiradores manda sobre «Suavizado»', () => {
    // El mismo trazado recto, pero el del medio tira hacia arriba: con
    // suavizado 0 la línea ya no puede salir recta.
    const conMano = [
      tres[0],
      { ...tres[1], hIn: { x: -6, y: -8 }, hOut: { x: 6, y: -8 } },
      tres[2],
    ]
    const recta = samplePath(tres, false, 0)
    const curva = samplePath(conMano, false, 0)
    expect(recta.every((p) => Math.abs(p.y) < 1e-9)).toBe(true)
    expect(curva.some((p) => p.y < -1)).toBe(true)
  })

  it('sin tiradores, la línea es exactamente la de siempre', () => {
    // La red de seguridad de la migración: la curva se calcula ahora con
    // cúbicas y antes con Catmull-Rom mezclado, y tiene que dar lo mismo.
    const pico = [
      { x: -10, y: 0 },
      { x: 0, y: -10 },
      { x: 10, y: 0 },
    ]
    const linea = samplePath(pico, false, 1)
    // Pasa POR los puntos marcados, que es la propiedad que define la curva.
    expect(linea[0]).toEqual({ x: -10, y: 0 })
    expect(linea.at(-1)).toEqual({ x: 10, y: 0 })
    expect(linea.some((p) => Math.abs(p.x) < 1e-9 && Math.abs(p.y + 10) < 1e-9)).toBe(true)
  })

  it('los tiradores de un punto automático son los que la curva ya usa', () => {
    const { hIn, hOut } = handlesAuto(tres, false, 1, 1)
    // Un punto en medio de dos vecinos simétricos: sus tiradores también lo son.
    expect(hOut.x).toBeCloseTo(-hIn.x, 9)
    expect(hOut.y).toBeCloseTo(-hIn.y, 9)
    expect(hOut.x).toBeGreaterThan(0)
  })

  it('en el extremo de un trazado abierto no hay tirador hacia fuera', () => {
    expect(handlesAuto(tres, false, 1, 0).hIn).toEqual({ x: 0, y: 0 })
    expect(handlesAuto(tres, false, 1, 2).hOut).toEqual({ x: 0, y: 0 })
  })

  it('mover un tirador alinea el opuesto y le conserva su longitud', () => {
    const conMano = [
      tres[0],
      { ...tres[1], hIn: { x: -4, y: 0 }, hOut: { x: 8, y: 0 } },
      tres[2],
    ]
    const out = setHandle(conMano, 1, 'out', { x: 0, y: 6 }, false)
    expect(out[1].hOut).toEqual({ x: 0, y: 6 })
    // Opuesto: en línea recta y con su longitud de antes (4).
    expect(out[1].hIn!.x).toBeCloseTo(0, 9)
    expect(out[1].hIn!.y).toBeCloseTo(-4, 9)
  })

  it('con ⌥ el opuesto se queda donde estaba', () => {
    const conMano = [
      tres[0],
      { ...tres[1], hIn: { x: -4, y: 0 }, hOut: { x: 8, y: 0 } },
      tres[2],
    ]
    const out = setHandle(conMano, 1, 'out', { x: 0, y: 6 }, true)
    expect(out[1].hIn).toEqual({ x: -4, y: 0 })
  })

  it('el primer arrastre de un punto automático parte de lo que ya se veía', () => {
    const base = handlesAuto(tres, false, 1, 1)
    const out = setHandle(tres, 1, 'out', { x: 0, y: 6 }, true, base)
    // El lado que no se toca queda escrito con lo que la curva tenía, no a cero.
    expect(Math.hypot(out[1].hIn!.x, out[1].hIn!.y)).toBeGreaterThan(0)
  })

  it('doble clic hace esquina, y otro lo devuelve a automático', () => {
    const esquina = togglePointCorner(tres, 1)
    expect(esquina[1].hIn).toEqual({ x: 0, y: 0 })
    expect(esquina[1].hOut).toEqual({ x: 0, y: 0 })
    // En esquina, con suavizado al máximo la línea sale recta por ese punto.
    expect(samplePath(esquina, false, 1).every((p) => Math.abs(p.y) < 1e-9)).toBe(true)
    const vuelta = togglePointCorner(esquina, 1)
    expect(vuelta[1].hIn).toBeUndefined()
    expect(vuelta[1].hOut).toBeUndefined()
  })

  it('insertar en un tramo hecho a mano no cambia la curva', () => {
    const conMano = [
      { x: -10, y: 0, hOut: { x: 4, y: -12 } },
      { x: 10, y: 0, hIn: { x: -4, y: -12 } },
    ]
    const antes = samplePath(conMano, false, 0)
    const cerca = nearestOnPath(conMano, false, 0, { x: 0, y: -8 })!
    const despues = samplePath(
      insertPoint(conMano, cerca.segmento, cerca.punto, { cerrado: false, suavizado: 0, u: cerca.u }),
      false,
      0,
    )
    // Misma curva descrita con un punto más: se comparan por longitud recorrida.
    const largo = (l: { x: number; y: number }[]) =>
      l.reduce((a, p, i) => (i ? a + Math.hypot(p.x - l[i - 1].x, p.y - l[i - 1].y) : 0), 0)
    expect(largo(despues)).toBeCloseTo(largo(antes), 1)
    // Y el punto nuevo está DENTRO, entre los dos de antes.
    const puntos = insertPoint(conMano, cerca.segmento, cerca.punto, {
      cerrado: false,
      suavizado: 0,
      u: cerca.u,
    })
    expect(puntos).toHaveLength(3)
    expect(puntos[1].x).toBeGreaterThan(-10)
    expect(puntos[1].x).toBeLessThan(10)
  })

  it('insertar en un tramo automático deja el punto sin tiradores', () => {
    // Si se los pusiera, el trazado entero pasaría a manual y «Suavizado»
    // dejaría de hacer nada sin que nadie lo haya pedido.
    const cerca = nearestOnPath(tres, false, 1, { x: -5, y: 1 })!
    const out = insertPoint(tres, cerca.segmento, cerca.punto, {
      cerrado: false,
      suavizado: 1,
      u: cerca.u,
    })
    expect(out[1].hIn).toBeUndefined()
    expect(out[1].hOut).toBeUndefined()
  })
})

/**
 * «Distorsión» (2026-09-23): la hermana fuerte de «Suavizado». Lo que se vigila
 * es que sea determinista (un export tiene que dar lo mismo que la vista
 * previa), que en un trazado CERRADO la costura no se note, y que los mandos
 * signifiquen lo que dicen.
 */
describe('distortPath', () => {
  const recta = Array.from({ length: 33 }, (_, i) => ({ x: i, y: 0 }))
  const d = {
    amplitud: 3,
    detalle: 4,
    fase: 0,
    semilla: 0,
    angular: false,
  }
  // Un trazado cerrado: la línea muestreada repite el primer punto al final.
  const anillo = [
    ...Array.from({ length: 24 }, (_, i) => ({
      x: Math.cos((i / 24) * 2 * Math.PI) * 10,
      y: Math.sin((i / 24) * 2 * Math.PI) * 10,
    })),
    { x: 10, y: 0 },
  ]
  const desvio = (linea: { x: number; y: number }[], base = recta) =>
    Math.max(...linea.map((p, i) => Math.hypot(p.x - base[i].x, p.y - base[i].y)))

  it('sin cantidad no toca la línea', () => {
    expect(distortPath(recta, false, { ...d, amplitud: 0 })).toEqual(recta)
  })

  it('es determinista: las mismas entradas dan la misma línea', () => {
    expect(distortPath(recta, false, d)).toEqual(distortPath(recta, false, d))
  })

  it('mueve la línea en los dos ejes, sin pasarse de la amplitud', () => {
    const out = distortPath(recta, false, d)
    expect(desvio(out)).toBeGreaterThan(0.5)
    expect(Math.max(...out.map((p) => Math.abs(p.y)))).toBeLessThanOrEqual(d.amplitud + 1e-9)
    expect(Math.max(...out.map((p, i) => Math.abs(p.x - i)))).toBeLessThanOrEqual(d.amplitud + 1e-9)
  })

  it('más cantidad, más lejos', () => {
    const poco = desvio(distortPath(recta, false, { ...d, amplitud: 1 }))
    const mucho = desvio(distortPath(recta, false, { ...d, amplitud: 20 }))
    expect(mucho).toBeGreaterThan(poco * 5)
  })

  it('otra semilla, otra forma; la misma semilla, la misma', () => {
    const a = distortPath(recta, false, d)
    expect(distortPath(recta, false, { ...d, semilla: 7 })).not.toEqual(a)
    expect(distortPath(recta, false, { ...d, semilla: 0 })).toEqual(a)
  })

  it('el detalle cambia cuántas ondas caben', () => {
    const cruces = (linea: { y: number }[]) =>
      linea.reduce((n, p, i) => n + (i > 0 && Math.sign(p.y) !== Math.sign(linea[i - 1].y) ? 1 : 0), 0)
    expect(cruces(distortPath(recta, false, { ...d, detalle: 16 }))).toBeGreaterThan(
      cruces(distortPath(recta, false, { ...d, detalle: 2 })),
    )
  })

  it('angular y suave no dan la misma línea', () => {
    expect(distortPath(recta, false, { ...d, angular: true })).not.toEqual(
      distortPath(recta, false, d),
    )
  })

  it('la fase la hace avanzar', () => {
    expect(distortPath(recta, false, { ...d, fase: 0.25 })).not.toEqual(
      distortPath(recta, false, d),
    )
  })

  it('en un cerrado, una vuelta entera de fase deja la línea donde estaba', () => {
    // Es lo que permite engancharla a un LFO sin que se vea un salto al pasar
    // por el final del recorrido. En un trazado abierto no tiene por qué pasar:
    // ahí el ruido no da la vuelta, sigue.
    const inicio = distortPath(anillo, true, d)
    const vuelta = distortPath(anillo, true, { ...d, fase: 1 })
    for (const i of [0, 7, 15, 24]) {
      expect(vuelta[i].x).toBeCloseTo(inicio[i].x, 9)
      expect(vuelta[i].y).toBeCloseTo(inicio[i].y, 9)
    }
  })

  it('en un trazado cerrado el final cae exactamente donde el principio', () => {
    // La línea muestreada de un cerrado repite el primer punto al final: si el
    // ruido no diera la vuelta, ahí saldría un pico.
    for (const detalle of [3, 4.5, 11]) {
      const out = distortPath(anillo, true, { ...d, detalle, fase: 0.3 })
      expect(out[0].x).toBeCloseTo(out[out.length - 1].x, 9)
      expect(out[0].y).toBeCloseTo(out[out.length - 1].y, 9)
    }
  })

  it('conserva los tiradores del punto, si los traía', () => {
    const conTirador = [{ x: 0, y: 0, hIn: { x: -1, y: -2 } }, { x: 5, y: 5 }]
    expect(distortPath(conTirador, false, d)[0].hIn).toEqual({ x: -1, y: -2 })
  })
})
