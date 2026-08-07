import { describe, expect, it } from 'vitest'
import { MAP_RATE, averageSpeed, buildTimeMap, mapLookup, shapedCurve } from './timeMap'
import type { Shape } from '../store/tree'

/**
 * El mapa de tiempo.
 *
 * Lo que se vigila: que a velocidad 1 el mapa sea la identidad —o sea que meter
 * el efecto sin tocarlo no mueva un fotograma—, que la integral sea exacta para
 * los casos con solución conocida, y que consultar el mismo instante dé siempre
 * lo mismo, que es la propiedad por la que existe todo esto.
 */

describe('buildTimeMap', () => {
  it('a velocidad 1 el mapa es la identidad', () => {
    // Es lo que garantiza que añadir el efecto y no tocarlo no cambie nada.
    const tabla = buildTimeMap(() => 1, MAP_RATE * 10)
    for (const t of [0, 0.5, 3.33, 9.99]) {
      expect(mapLookup(tabla, t)).toBeCloseTo(t, 6)
    }
  })

  it('a velocidad 2 el vídeo va al doble', () => {
    const tabla = buildTimeMap(() => 2, MAP_RATE * 5)
    expect(mapLookup(tabla, 2)).toBeCloseTo(4, 6)
  })

  it('a velocidad 0.5 el vídeo va a la mitad', () => {
    const tabla = buildTimeMap(() => 0.5, MAP_RATE * 5)
    expect(mapLookup(tabla, 4)).toBeCloseTo(2, 6)
  })

  it('integra exacto una rampa (donde el rectángulo se equivocaría)', () => {
    // velocidad(t) = t → integral = t²/2. Con integración por rectángulo el
    // error crece con la duración, que es el fallo que se ve como un desfase
    // cada vez peor hacia el final del tema.
    const rate = MAP_RATE
    const tabla = buildTimeMap((i) => i / rate, rate * 10, rate)
    expect(mapLookup(tabla, 10)).toBeCloseTo(50, 4)
    expect(mapLookup(tabla, 4)).toBeCloseTo(8, 4)
  })

  it('nunca retrocede si la velocidad no es negativa', () => {
    const tabla = buildTimeMap((i) => 0.25 + Math.abs(Math.sin(i / 20)), MAP_RATE * 20)
    for (let i = 1; i < tabla.length; i++) {
      expect(tabla[i]).toBeGreaterThanOrEqual(tabla[i - 1])
    }
  })

  it('con velocidad 0 el vídeo se queda congelado, sin romperse', () => {
    const tabla = buildTimeMap(() => 0, MAP_RATE * 5)
    expect(mapLookup(tabla, 1)).toBeCloseTo(0)
    expect(mapLookup(tabla, 4)).toBeCloseTo(0)
  })
})

describe('mapLookup', () => {
  it('el mismo instante da SIEMPRE lo mismo', () => {
    // La propiedad por la que existe la tabla: sin ella, la posición del vídeo
    // dependería del camino recorrido para llegar al instante.
    const tabla = buildTimeMap((i) => 1 + Math.sin(i / 30), MAP_RATE * 10)
    const a = mapLookup(tabla, 6.25)
    for (let i = 0; i < 5; i++) expect(mapLookup(tabla, 6.25)).toBe(a)
  })

  it('interpola entre pasos en vez de saltar de escalón en escalón', () => {
    const tabla = buildTimeMap(() => 1, MAP_RATE * 2)
    const paso = 1 / MAP_RATE
    const medio = mapLookup(tabla, paso * 10.5)
    expect(medio).toBeGreaterThan(mapLookup(tabla, paso * 10))
    expect(medio).toBeLessThan(mapLookup(tabla, paso * 11))
  })

  it('más allá del final EXTRAPOLA en vez de congelarse', () => {
    // La canción puede seguir sonando después de lo analizado, y la cabeza se
    // puede arrastrar más allá: recortar dejaría el vídeo parado ahí.
    const tabla = buildTimeMap(() => 2, MAP_RATE * 3)
    expect(mapLookup(tabla, 3)).toBeCloseTo(6, 4)
    expect(mapLookup(tabla, 5)).toBeCloseTo(10, 4)
  })

  it('antes del origen también extrapola', () => {
    const tabla = buildTimeMap(() => 2, MAP_RATE * 3)
    expect(mapLookup(tabla, -1)).toBeCloseTo(-2, 4)
  })

  it('con una tabla vacía se comporta como velocidad 1', () => {
    expect(mapLookup(new Float64Array(0), 3.5)).toBe(3.5)
    expect(mapLookup(new Float64Array(1), 3.5)).toBe(3.5)
  })
})

describe('averageSpeed', () => {
  it('da la velocidad media, no la instantánea', () => {
    // Media de un cuadrado de 0.5 y 1.5 = 1.
    const tabla = buildTimeMap((i) => (Math.floor(i / 50) % 2 === 0 ? 0.5 : 1.5), MAP_RATE * 10)
    expect(averageSpeed(tabla)).toBeCloseTo(1, 1)
  })

  it('con una tabla vacía dice 1', () => {
    expect(averageSpeed(new Float64Array(0))).toBe(1)
  })
})

describe('shapedCurve', () => {
  const shape = (patch: Partial<Shape> = {}): Shape => ({
    mode: 'follow',
    gain: 1,
    attack: 20,
    release: 180,
    curve: 1,
    threshold: 0,
    ...patch,
  })

  it('con energía constante sube hasta esa energía y se queda', () => {
    // Ataque de 200 ms: con el de 20 ms y pasos de 20 ms, el primer paso ya
    // llega al 63 % del objetivo y la subida no se puede observar.
    const out = shapedCurve(() => 0.8, shape({ attack: 200 }), 200, 1 / 50)
    // Tras cuatro segundos la envolvente está de sobra en régimen.
    expect(out[199]).toBeCloseTo(0.8, 1)
    // Y sube de verdad: el ataque no es instantáneo.
    expect(out[0]).toBeLessThan(0.2)
    expect(out[0]).toBeLessThan(out[10])
  })

  it('la ganancia multiplica y satura en 1, como en el motor', () => {
    const out = shapedCurve(() => 0.4, shape({ gain: 10 }), 200, 1 / 50)
    expect(out[199]).toBeCloseTo(1, 1)
  })

  it('el umbral apaga lo flojo y reescala lo que pasa', () => {
    const floja = shapedCurve(() => 0.2, shape({ threshold: 0.5 }), 200, 1 / 50)
    expect(floja[199]).toBe(0)
    const fuerte = shapedCurve(() => 1, shape({ threshold: 0.5 }), 200, 1 / 50)
    expect(fuerte[199]).toBeCloseTo(1, 1)
  })

  it('el modo golpe dispara en el salto y cae después', () => {
    // Silencio, un golpe seco, silencio: la señal tiene que ir a 1 en el golpe
    // y decaer, no seguir a la energía.
    const energia = (i: number) => (i >= 100 && i < 104 ? 1 : 0.02)
    // El flujo es lo que dispara: sube solo EN el instante del golpe, no
    // mientras la energía sigue alta. Es justamente la diferencia entre las dos
    // señales, y la razón de que el modo golpe mire esta y no aquella.
    const flujo = (i: number) => (i === 100 ? 0.4 : 0)
    const out = shapedCurve(
      energia,
      shape({ mode: 'trigger', threshold: 0.1 }),
      300,
      1 / 50,
      flujo,
    )
    // El disparo es EN el golpe (paso 100), y desde ahí cae aunque la energía
    // siga alta: eso es lo que distingue un golpe de un seguimiento.
    expect(out[100]).toBe(1)
    expect(out[101]).toBeLessThan(1)
    expect(out[103]).toBeLessThan(out[101])
    expect(out[150]).toBeLessThan(0.01)
    expect(out[50]).toBeLessThan(0.05)
  })

  it('es determinista: la misma entrada da la misma curva', () => {
    const energia = (i: number) => 0.5 + Math.sin(i / 7) * 0.4
    const flujo = (i: number) => Math.max(0, Math.sin(i / 7) * 0.1)
    const a = shapedCurve(energia, shape({ mode: 'trigger' }), 400, 1 / 50, flujo)
    const b = shapedCurve(energia, shape({ mode: 'trigger' }), 400, 1 / 50, flujo)
    expect([...a]).toEqual([...b])
  })
})
