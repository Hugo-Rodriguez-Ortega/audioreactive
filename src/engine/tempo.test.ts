import { describe, expect, it } from 'vitest'
import { ONSET_FPS, bestPhase, estimateTempo, onsetCurve, sharpen } from './tempo'

/**
 * The tempo detector, against synthetic tracks of known BPM.
 *
 * They are generated here instead of putting mp3s into the repo: that way the
 * test says exactly what it is being given and why it should get it right, and
 * the hard cases can be built at will (an odd tempo, an intro with silence,
 * background noise, a track with no beat). What it does NOT check — nor can — is
 * that it gets real music right: that is judged by ear, and that is why the
 * number is editable.
 */

const SR = 44100

/**
 * A click track: a short burst of noise with a fast decay on each beat, over a
 * soft background. It is the least that resembles drums for the spectral flux: a
 * frequency-wide impulse appearing all at once.
 */
function clickTrack(opts: {
  bpm: number
  seconds: number
  offset?: number
  noise?: number
  seed?: number
}): Float32Array {
  const { bpm, seconds, offset = 0, noise = 0.002 } = opts
  const n = Math.round(seconds * SR)
  const out = new Float32Array(n)

  // Reproducible noise: a congruential generator, not Math.random(), so a
  // detector failure can be repeated exactly.
  let estado = (opts.seed ?? 12345) >>> 0
  const rnd = () => {
    estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0
    return estado / 0xffffffff - 0.5
  }

  for (let i = 0; i < n; i++) out[i] = rnd() * noise

  const periodo = (60 / bpm) * SR
  const largo = Math.round(SR * 0.03) // a 30 ms hit
  for (let t = offset * SR; t < n; t += periodo) {
    const inicio = Math.round(t)
    for (let k = 0; k < largo && inicio + k < n; k++) {
      // Noise with an exponential envelope: wide bandwidth and a sharp attack.
      out[inicio + k] += rnd() * 2 * Math.exp(-k / (largo * 0.25))
    }
  }
  return out
}

describe('onsetCurve', () => {
  it('marca un pico por golpe y casi nada entre medias', () => {
    const curva = onsetCurve(clickTrack({ bpm: 120, seconds: 6 }), SR)
    // 120 BPM = 2 hits per second; at 100 fps, one peak every 50 frames.
    const media = curva.reduce((a, b) => a + b, 0) / curva.length
    const picos = [...curva].filter((v) => v > media * 3).length
    expect(picos).toBeGreaterThan(5)
    expect(picos).toBeLessThan(curva.length / 10)
  })

  it('la curva sale a la resolución pedida', () => {
    const curva = onsetCurve(clickTrack({ bpm: 120, seconds: 4 }), SR)
    expect(curva.length).toBeGreaterThan(4 * ONSET_FPS * 0.9)
    expect(curva.length).toBeLessThanOrEqual(4 * ONSET_FPS)
  })
})

describe('sharpen', () => {
  it('se lleva por delante una subida lenta y deja el pico', () => {
    // A ramp (the song building in intensity) with a hit on top.
    const curva = new Float32Array(200)
    for (let i = 0; i < 200; i++) curva[i] = i / 200
    curva[100] += 5

    const salida = sharpen(curva, 20)
    expect(salida[100]).toBeGreaterThan(4)
    // The rest of the ramp is flattened against zero.
    expect(salida[50]).toBeLessThan(0.05)
    expect(salida[150]).toBeLessThan(0.05)
  })

  it('nunca devuelve valores negativos', () => {
    const curva = new Float32Array([5, 0, 0, 0, 5, 0, 0, 0])
    for (const v of sharpen(curva, 2)) expect(v).toBeGreaterThanOrEqual(0)
  })
})

describe('estimateTempo', () => {
  const casos = [90, 100, 120, 128, 140, 174]

  for (const bpm of casos) {
    it(`acierta ${bpm} BPM`, () => {
      const curva = onsetCurve(clickTrack({ bpm, seconds: 30 }), SR)
      const { bpm: detectado, confidence } = estimateTempo(curva)
      expect(detectado).toBeGreaterThan(bpm - 2)
      expect(detectado).toBeLessThan(bpm + 2)
      expect(confidence).toBeGreaterThan(0.3)
    })
  }

  it('encuentra dónde cae el primer golpe', () => {
    const offset = 0.37
    const curva = onsetCurve(clickTrack({ bpm: 120, seconds: 30, offset }), SR)
    const { offset: detectado } = estimateTempo(curva)
    // The phase is measured within ONE beat (0.5 s at 120 BPM): 0.37 and 0.87
    // are the same place on the grid, so it is compared by the period's
    // modulo.
    const periodo = 0.5
    const error = Math.abs(((detectado - offset) % periodo) + periodo) % periodo
    expect(Math.min(error, periodo - error)).toBeLessThan(0.05)
  })

  it('no se queda en la MITAD del tempo real', () => {
    // The octave error. Autocorrelation scores 70 just as well as 140 — 140's
    // hits land in every place 70's would — so without looking at the off-beat
    // this came out at 70 half the time.
    expect(estimateTempo(onsetCurve(clickTrack({ bpm: 140, seconds: 30 }), SR)).bpm).toBeCloseTo(
      140,
      0,
    )
  })

  it('un tema de verdad LENTO se queda lento: no se dobla por gusto', () => {
    // The other side of the same coin. Pushing the result towards a "normal"
    // band would fix drum and bass by breaking this: here the off-beat is EMPTY,
    // so 70 is the answer and it has to be respected.
    expect(estimateTempo(onsetCurve(clickTrack({ bpm: 70, seconds: 40 }), SR)).bpm).toBeCloseTo(
      70,
      0,
    )
  })

  it('es lo bastante preciso como para no despegarse del beat en un tema entero', () => {
    // The test that really matters, and that does not show in the number: a
    // small relative error becomes accumulated DRIFT. 0.4 % at 140 BPM is almost
    // nine tenths of a second by the end of a four-minute track — the LFO starts
    // nailed and ends visibly behind. The drift over 4 minutes is required to
    // stay below a third of a second.
    const TEMA = 240
    for (const bpm of [100, 128, 140]) {
      const { bpm: detectado } = estimateTempo(onsetCurve(clickTrack({ bpm, seconds: 30 }), SR))
      const deriva = (Math.abs(detectado - bpm) / bpm) * TEMA
      expect(deriva).toBeLessThan(0.33)
    }
  })

  it('sobrevive al ruido de fondo', () => {
    const curva = onsetCurve(clickTrack({ bpm: 128, seconds: 30, noise: 0.05 }), SR)
    expect(estimateTempo(curva).bpm).toBeCloseTo(128, 0)
  })

  it('con ruido SIN pulso avisa de que no se fía', () => {
    // It is the ambient/rubato case: it has to be said, not have a number invented.
    const n = 30 * SR
    const ruido = new Float32Array(n)
    let estado = 999
    for (let i = 0; i < n; i++) {
      estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0
      ruido[i] = (estado / 0xffffffff - 0.5) * 0.2
    }
    expect(estimateTempo(onsetCurve(ruido, SR)).confidence).toBeLessThan(0.3)
  })

  it('con un audio demasiado corto no revienta', () => {
    const { bpm, confidence } = estimateTempo(onsetCurve(clickTrack({ bpm: 120, seconds: 0.5 }), SR))
    expect(Number.isFinite(bpm)).toBe(true)
    expect(confidence).toBe(0)
  })
})

describe('bestPhase', () => {
  it('encuentra la rejilla aunque el periodo no sea entero', () => {
    // A period of 7.3 frames: without interpolating, the error would accumulate
    // beat by beat until the whole grid was lost.
    const periodo = 7.3
    const curva = new Float32Array(300)
    for (let t = 3; t < 300; t += periodo) curva[Math.round(t)] = 1

    const offset = bestPhase(curva, periodo)
    expect(Math.min(Math.abs(offset - 3), Math.abs(offset - 3 - periodo))).toBeLessThanOrEqual(1)
  })
})
