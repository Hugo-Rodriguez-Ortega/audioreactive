import { describe, expect, it } from 'vitest'
import {
  MODELOS,
  RATE_MODELO,
  STEMS,
  claveStem,
  entradaDelTrozo,
  fraccionHecha,
  salidaDelTrozo,
  troceado,
  tramasDelTrozo,
} from './stemModels'

/**
 * Lo que se vigila aquí es la FORMA. Un error de una trama o de un bin en el
 * tensor no revienta nada: el modelo lo acepta y devuelve ruido convincente,
 * que es la peor manera posible de fallar.
 */

describe('la forma de los modelos', () => {
  it('cada stem tiene su ventana, y son las del entrenamiento', () => {
    expect(MODELOS.drums.nFft).toBe(4096)
    expect(MODELOS.vocals.nFft).toBe(6144)
    expect(MODELOS.other.nFft).toBe(8192)
    expect(MODELOS.bass.nFft).toBe(16384)
  })

  it('el trozo son 523264 muestras y 512 tramas, para los cuatro', () => {
    for (const s of STEMS) {
      expect(MODELOS[s].chunk).toBe(523264)
      expect(MODELOS[s].tramas).toBe(512)
      expect(tramasDelTrozo(MODELOS[s])).toBe(512)
    }
  })

  it('el trozo útil descuenta media ventana por cada lado', () => {
    expect(MODELOS.drums.util).toBe(523264 - 4096)
    expect(MODELOS.bass.util).toBe(523264 - 16384)
  })

  it('el troceado cubre la canción entera', () => {
    const m = MODELOS.drums
    const largo = 44100 * 60
    const { trozos, relleno } = troceado(largo, m)
    expect(trozos * m.util).toBeGreaterThanOrEqual(largo)
    expect(relleno).toBeGreaterThan(0)
    expect(relleno).toBeLessThanOrEqual(m.util)
  })

  it('la entrada tiene la forma exacta que pide el modelo', () => {
    const m = MODELOS.drums
    const n = 44100
    const izq = new Float32Array(n)
    const der = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      izq[i] = Math.sin((2 * Math.PI * 220 * i) / 44100)
      der[i] = Math.sin((2 * Math.PI * 330 * i) / 44100)
    }
    const x = entradaDelTrozo(izq, der, m, 0)
    // [1, 4, 2048, 512] aplanado.
    expect(x.length).toBe(4 * 2048 * 512)
    // Los cuatro planos llevan algo: si el orden estuviera mal, alguno saldría a cero.
    for (let plano = 0; plano < 4; plano++) {
      let suma = 0
      for (let i = 0; i < 2048 * 512; i++) suma += Math.abs(x[plano * 2048 * 512 + i])
      expect(suma).toBeGreaterThan(0)
    }
  })

  it('los dos canales entran por separado y no mezclados', () => {
    const m = MODELOS.drums
    const n = 44100
    const izq = new Float32Array(n)
    const der = new Float32Array(n)
    for (let i = 0; i < n; i++) izq[i] = Math.sin((2 * Math.PI * 220 * i) / 44100)
    const x = entradaDelTrozo(izq, der, m, 0)
    const energia = (plano: number) => {
      let s = 0
      for (let i = 0; i < 2048 * 512; i++) s += Math.abs(x[plano * 2048 * 512 + i])
      return s
    }
    // Izquierda con señal, derecha en silencio: los planos 0 y 1 llevan algo y
    // los 2 y 3 no. Es lo que caza haberlos intercalado al revés.
    expect(energia(0) + energia(1)).toBeGreaterThan(0)
    expect(energia(2) + energia(3)).toBe(0)
  })

  it('si el modelo devuelve lo que le entra, sale el audio de vuelta', () => {
    // El caso identidad: un modelo que no separase nada tendría que devolver la
    // mezcla. Es lo que comprueba que entrada y salida encajan de verdad.
    const m = MODELOS.drums
    const n = m.chunk
    const x = new Float32Array(n)
    for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * 440 * i) / 44100) * 0.5
    const entrada = entradaDelTrozo(x, x, m, 0)
    const util = salidaDelTrozo(entrada, m)
    expect(util.length).toBe(m.util)
    // El trozo 0 empieza en -trim y se le quita ese trim, así que la muestra
    // útil `i` es la muestra `i` de la canción. Saltándose el borde.
    let peor = 0
    for (let i = m.nFft; i < m.util - m.nFft; i++) {
      peor = Math.max(peor, Math.abs(util[i] - x[i]))
    }
    // No es exacto: al quedarse con 2048 de los 2049 bins se tira la frecuencia
    // más alta, y eso deja un residuo pequeño.
    expect(peor).toBeLessThan(0.02)
  })
})

describe('el progreso y las claves', () => {
  it('el progreso recorre 0 a 1 en el orden de los stems', () => {
    const primero = STEMS[0]
    const ultimo = STEMS[STEMS.length - 1]
    expect(fraccionHecha(primero, 0, 10)).toBe(0)
    expect(fraccionHecha(ultimo, 10, 10)).toBe(1)
    // Cada stem ocupa su cuarto, y dentro del cuarto va por trozos.
    expect(fraccionHecha(primero, 5, 10)).toBeCloseTo(0.125, 6)
    expect(fraccionHecha(STEMS[1], 0, 10)).toBeCloseTo(0.25, 6)
  })

  it('el progreso nunca se sale de 0..1', () => {
    // El worker cuenta trozos; un aviso rezagado tras un cambio de tema no
    // puede dejar la barra pasada de largo ni en negativo.
    expect(fraccionHecha(STEMS[0], 99, 10)).toBeCloseTo(0.25, 6)
    expect(fraccionHecha(STEMS[0], -3, 10)).toBe(0)
    expect(fraccionHecha(STEMS[0], 1, 0)).toBe(0)
  })

  it('cada stem tiene una clave propia colgando de la del tema', () => {
    const claves = new Set(STEMS.map((s) => claveStem('blob:abc', s)))
    expect(claves.size).toBe(STEMS.length)
    expect(claves.has('blob:abc')).toBe(false)
    expect(claveStem('blob:abc', 'drums')).toBe('blob:abc#drums')
  })

  it('la tasa del modelo es la del entrenamiento y no la del equipo', () => {
    // Si esto se pone a la tasa del AudioContext (48 kHz en muchos Mac), la
    // separación sale convincente y equivocada.
    expect(RATE_MODELO).toBe(44100)
  })
})
