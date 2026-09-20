import { describe, expect, it } from 'vitest'
import { energyOf, fluxOf } from './bands'

/**
 * A band's energy is the signal that drives the whole application. An error
 * here breaks nothing: it just makes the controls react too little, or too much,
 * or the opposite of how they were tuned — and that gets blamed on the track, on
 * the gain or on the eye, never on the formula.
 */

const RATE = 44100
const BINS = 2048
const HZ_PER_BIN = RATE / 2 / BINS

/** A spectrum with a constant value in every bin. */
const plano = (v: number) => new Uint8Array(BINS).fill(v)

/** A spectrum with energy ONLY inside [loHz, hiHz]. */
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
    // The weighting distributes the weight, it does not invent it: if every bin
    // is worth the same, any mean of them has to give that same value. Without
    // this, a badly normalised weight would go unnoticed in the rest of the
    // tests.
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
    // The defect the logarithmic weighting fixes. The bins are spread evenly in
    // hertz, so half of them fall above 11 kHz — a single octave, and on a
    // normal track almost empty. With a flat mean that dead half dragged the
    // result down and a "lows to highs" band barely moved with the kick.
    const soloGraves = soloEn(20, 200)

    const conPeso = energyOf(soloGraves, RATE, 20, 20000)

    // The equivalent flat mean, to have the reference in front of us.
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
    // Within a narrow band the frequency is almost constant, so all the weights
    // come out alike. It is what guarantees the change affects where the problem
    // was and not the fine tuning already done by hand.
    const espectro = new Uint8Array(BINS)
    for (let i = 0; i < BINS; i++) espectro[i] = (i * 7) % 256

    const lo = 1000
    const hi = 1100
    // The reference is computed over the SAME clipped stretch, weighting by
    // linear width instead of logarithmic: that way the only thing compared is
    // the weighting. Averaging whole bins would also measure the edge clipping,
    // which is another change and would be attributed to this one.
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
    // The same sound measured with two different windows has to give
    // practically the same number. It is what allows touching FFT_SIZE again
    // without every project changing behaviour.
    //
    // The band starts at 100 Hz on purpose: with a 512 window the first bin
    // already covers up to 43 Hz, so below that there IS no information to
    // compare and the two measurements necessarily differ. That is not a defect
    // of the weighting — no formula invents what the window did not measure —
    // and it is exactly what was bought by raising the window to 4096.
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
    // Bin 0 is 0 Hz: it is not sound, and on a logarithmic scale its lower edge
    // does not even exist. A DC offset cannot fire an effect.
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
    // The asymmetry is the design, not an oversight: when a note dies a lot of
    // energy drops at once, and counting it would turn every note's ending into
    // a beat.
    const flojo = plano(100)
    const fuerte = plano(160)
    expect(fluxOf(fuerte, flojo, RATE, 20, 20000)).toBeGreaterThan(0)
    expect(fluxOf(flojo, fuerte, RATE, 20, 20000)).toBe(0)
  })

  it('distingue un golpe de un pasaje sostenido fuerte', () => {
    // THE reason for changing heuristic. Both instants have the SAME energy;
    // what tells them apart is where they come from.
    const golpe = fluxOf(plano(200), plano(90), RATE, 20, 20000)
    const sostenido = fluxOf(plano(200), plano(198), RATE, 20, 20000)
    expect(golpe).toBeGreaterThan(sostenido * 10)
  })

  it('solo mira la banda pedida', () => {
    // A kick hit cannot fire a control hooked to the highs.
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
