import { describe, expect, it } from 'vitest'
import { energyOf, fluxOf } from './bands'

/**
 * La energía de una banda es la señal que mueve la aplicación entera. Un error
 * aquí no rompe nada: solo hace que los mandos reaccionen poco, o de más, o al
 * revés de lo que se ajustó — y eso se atribuye al tema, a la ganancia o al
 * ojo, nunca a la fórmula.
 */

const RATE = 44100
const BINS = 2048
const HZ_PER_BIN = RATE / 2 / BINS

/** Espectro con un valor constante en todos los bins. */
const plano = (v: number) => new Uint8Array(BINS).fill(v)

/** Espectro con energía SOLO dentro de [loHz, hiHz]. */
function soloEn(loHz: number, hiHz: number, v = 200) {
  const out = new Uint8Array(BINS)
  for (let i = 0; i < BINS; i++) {
    const hz = (i + 0.5) * HZ_PER_BIN
    if (hz >= loHz && hz <= hiHz) out[i] = v
  }
  return out
}

describe('energyOf', () => {
  it('un espectro plano da su propio valor, se pida la banda que se pida', () => {
    // La ponderación reparte el peso, no lo inventa: si todos los bins valen lo
    // mismo, cualquier media de ellos tiene que dar ese mismo valor. Sin esto,
    // un peso mal normalizado pasaría desapercibido en el resto de los tests.
    const espectro = plano(128)
    const esperado = 128 / 255
    for (const [lo, hi] of [
      [20, 20000],
      [20, 200],
      [2000, 8000],
      [100, 120],
    ]) {
      expect(energyOf(espectro, RATE, lo, hi)).toBeCloseTo(esperado, 5)
    }
  })

  it('en una banda ancha, los graves NO los tapa el silencio de los agudos', () => {
    // El defecto que arregla la ponderación logarítmica. Los bins están
    // repartidos por igual en hercios, así que la mitad de ellos cae por encima
    // de 11 kHz — una sola octava, y en un tema normal casi vacía. Con una media
    // plana esa mitad muerta arrastraba el resultado y una banda de "graves a
    // agudos" apenas se movía con el bombo.
    const soloGraves = soloEn(20, 200)

    const conPeso = energyOf(soloGraves, RATE, 20, 20000)

    // La media plana equivalente, para tener la referencia delante.
    let suma = 0
    let n = 0
    for (let i = 1; i < BINS; i++) {
      suma += soloGraves[i]
      n++
    }
    const plana = suma / n / 255

    expect(conPeso).toBeGreaterThan(plana * 5)
  })

  it('una banda estrecha da casi lo mismo que la media plana', () => {
    // Dentro de una banda estrecha la frecuencia es casi constante, así que
    // todos los pesos salen parecidos. Es lo que garantiza que el cambio afecte
    // donde estaba el problema y no a los ajustes finos ya hechos a mano.
    const espectro = new Uint8Array(BINS)
    for (let i = 0; i < BINS; i++) espectro[i] = (i * 7) % 256

    const lo = 1000
    const hi = 1100
    // La referencia se calcula sobre el MISMO tramo recortado, pesando por
    // ancho lineal en vez de logarítmico: así lo único que se compara es la
    // ponderación. Promediar bins enteros mediría además el recorte de los
    // bordes, que es otro cambio y se estaría atribuyendo a este.
    let suma = 0
    let ancho = 0
    for (let i = Math.floor(lo / HZ_PER_BIN); i <= Math.floor(hi / HZ_PER_BIN); i++) {
      const bajo = Math.max(lo, i * HZ_PER_BIN)
      const alto = Math.min(hi, (i + 1) * HZ_PER_BIN)
      if (alto <= bajo) continue
      suma += espectro[i] * (alto - bajo)
      ancho += alto - bajo
    }
    const plana = suma / ancho / 255

    expect(energyOf(espectro, RATE, lo, hi)).toBeCloseTo(plana, 2)
  })

  it('no depende de la resolución de la ventana', () => {
    // El mismo sonido medido con dos ventanas distintas tiene que dar
    // prácticamente el mismo número. Es lo que permite volver a tocar FFT_SIZE
    // sin que todos los proyectos cambien de comportamiento.
    //
    // La banda arranca en 100 Hz a propósito: con una ventana de 512 el primer
    // bin ya cubre hasta 43 Hz, así que por debajo de eso NO HAY información que
    // comparar y las dos medidas difieren por fuerza. Eso no es un defecto de la
    // ponderación —ninguna fórmula inventa lo que la ventana no midió— y es
    // justamente lo que se compró subiendo la ventana a 4096.
    const conBins = (n: number) => {
      const out = new Uint8Array(n)
      const hzPorBin = RATE / 2 / n
      for (let i = 0; i < n; i++) {
        const hz = (i + 0.5) * hzPorBin
        out[i] = hz < 500 ? 200 : 20
      }
      return out
    }
    const a = energyOf(conBins(512), RATE, 100, 20000)
    const b = energyOf(conBins(2048), RATE, 100, 20000)
    expect(Math.abs(a - b)).toBeLessThan(0.03)
  })

  it('el silencio da cero y el máximo da uno', () => {
    expect(energyOf(plano(0), RATE, 20, 20000)).toBe(0)
    expect(energyOf(plano(255), RATE, 20, 20000)).toBeCloseTo(1, 5)
  })

  it('la continua no cuenta', () => {
    // El bin 0 es 0 Hz: no es sonido, y en escala logarítmica su borde inferior
    // ni siquiera existe. Un desplazamiento de continua no puede disparar un
    // efecto.
    const espectro = new Uint8Array(BINS)
    espectro[0] = 255
    expect(energyOf(espectro, RATE, 0, 20000)).toBe(0)
  })

  it('una banda por encima del espectro no revienta', () => {
    expect(energyOf(plano(128), RATE, 30000, 40000)).toBe(0)
  })
})

describe('fluxOf', () => {
  const plano = (v: number) => new Uint8Array(BINS).fill(v)

  it('sin cambios no hay flujo', () => {
    const a = plano(120)
    expect(fluxOf(a, a, RATE, 20, 20000)).toBe(0)
  })

  it('una subida da flujo; la misma bajada, no', () => {
    // La asimetría es el diseño, no un descuido: al apagarse una nota baja mucha
    // energía de golpe, y contarlo convertiría cada final de nota en un golpe.
    const flojo = plano(100)
    const fuerte = plano(160)
    expect(fluxOf(fuerte, flojo, RATE, 20, 20000)).toBeGreaterThan(0)
    expect(fluxOf(flojo, fuerte, RATE, 20, 20000)).toBe(0)
  })

  it('distingue un golpe de un pasaje sostenido fuerte', () => {
    // LA razón de cambiar de heurística. Los dos instantes tienen la MISMA
    // energía; lo que los diferencia es de dónde vienen.
    const golpe = fluxOf(plano(200), plano(90), RATE, 20, 20000)
    const sostenido = fluxOf(plano(200), plano(198), RATE, 20, 20000)
    expect(golpe).toBeGreaterThan(sostenido * 10)
  })

  it('solo mira la banda pedida', () => {
    // Un golpe de bombo no puede disparar un mando enganchado a los agudos.
    const antes = plano(80)
    const despues = new Uint8Array(antes)
    for (let i = 0; i < BINS; i++) {
      if ((i + 0.5) * HZ_PER_BIN < 200) despues[i] = 220
    }
    expect(fluxOf(despues, antes, RATE, 20, 200)).toBeGreaterThan(0.1)
    expect(fluxOf(despues, antes, RATE, 2000, 8000)).toBe(0)
  })

  it('con espectros de distinto tamaño no revienta', () => {
    expect(fluxOf(plano(100), new Uint8Array(64), RATE, 20, 20000)).toBe(0)
  })
})
