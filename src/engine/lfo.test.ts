import { describe, expect, it } from 'vitest'
import { DEFAULT_LFO, DEFAULT_TEMPO, type Lfo, type Tempo } from '../store/tree'
import { cycleSeconds, lfoPhase, lfoSignal, stepDivision, customWave, sampleWave } from './lfo'

/**
 * The LFO.
 *
 * What is really watched here are not the waveforms (that is school
 * trigonometry) but the two properties everything else depends on: that the
 * signal is a FUNCTION of song time — the same instant always gives the same
 * value, however you got there — and that the cycle lands on the bar's grid. If
 * either breaks, the preview and the exported video stop matching, which is the
 * costliest failure to detect in the whole engine.
 */

const lfo = (patch: Partial<Lfo> = {}): Lfo => ({ ...DEFAULT_LFO('L1', 'LFO 1'), ...patch })
const tempo = (patch: Partial<Tempo> = {}): Tempo => ({ ...DEFAULT_TEMPO(), ...patch })

describe('cycleSeconds', () => {
  it('un compás a 120 BPM en 4/4 son dos segundos', () => {
    expect(cycleSeconds(lfo({ division: 1 }), tempo({ bpm: 120 }))).toBeCloseTo(2)
  })

  it('la división parte el compás', () => {
    const t = tempo({ bpm: 120 })
    expect(cycleSeconds(lfo({ division: 1 / 4 }), t)).toBeCloseTo(0.5)
    expect(cycleSeconds(lfo({ division: 4 }), t)).toBeCloseTo(8)
  })

  it('en 3/4 el compás dura tres pulsos, no cuatro', () => {
    expect(cycleSeconds(lfo({ division: 1 }), tempo({ bpm: 120, beatsPerBar: 3 }))).toBeCloseTo(1.5)
  })

  it('sin sincronizar manda el mando de Hz y el tempo da igual', () => {
    const suelto = lfo({ sync: false, hz: 2 })
    expect(cycleSeconds(suelto, tempo({ bpm: 90 }))).toBeCloseTo(0.5)
    expect(cycleSeconds(suelto, tempo({ bpm: 174 }))).toBeCloseTo(0.5)
  })
})

describe('lfoPhase', () => {
  it('vuelve al principio del ciclo en cada compás', () => {
    // The distance to the boundary is measured the short way round, not the
    // value. At a cycle boundary floating point lands indifferently on 0 or on
    // 1−ε ((2.3−0.3)/2 gives 0.9999999999999999), and both are the same place on
    // the wave: demanding an exact 0 would be testing the binary representation,
    // not the behaviour.
    const alCorte = (f: number) => Math.min(f, 1 - f)
    const t = tempo({ bpm: 120, offset: 0.3 })
    const l = lfo({ division: 1 })
    for (const time of [0.3, 2.3, 4.3]) {
      expect(alCorte(lfoPhase(l, t, time))).toBeLessThan(1e-9)
    }
    // And half way through the bar it is, indeed, half way.
    expect(lfoPhase(l, t, 1.3)).toBeCloseTo(0.5)
  })

  it('ANTES del primer pulso sigue siendo 0..1, no negativa', () => {
    // Song time is less than the offset during the track's intro. With
    // JavaScript's `%` this would give negative phases and the wave would come
    // out broken right at the start, which is where it is looked at most.
    const f = lfoPhase(lfo({ division: 1 }), tempo({ bpm: 120, offset: 2 }), 0.5)
    expect(f).toBeGreaterThanOrEqual(0)
    expect(f).toBeLessThan(1)
    expect(f).toBeCloseTo(0.25)
  })

  it('el desfase corre la onda sin cambiar su velocidad', () => {
    const t = tempo({ bpm: 120 })
    expect(lfoPhase(lfo({ phase: 25 }), t, 0)).toBeCloseTo(0.25)
    expect(lfoPhase(lfo({ phase: 50 }), t, 0)).toBeCloseTo(0.5)
  })
})

describe('lfoSignal', () => {
  it('es una FUNCIÓN del tiempo: el mismo instante da siempre lo mismo', () => {
    // It is the property that makes the export match the preview. If the
    // oscillator accumulated phase, reaching second 7 by playing or by jumping
    // would give different values.
    const l = lfo({ wave: 'triangle', division: 1 / 4 })
    const t = tempo({ bpm: 128, offset: 0.11 })
    const directo = lfoSignal(l, t, 7)
    const otraVez = lfoSignal(l, t, 7)
    expect(otraVez).toBe(directo)
  })

  it('se repite exactamente un ciclo después', () => {
    const l = lfo({ wave: 'sine', division: 1 / 2 })
    const t = tempo({ bpm: 100 })
    const periodo = cycleSeconds(l, t)
    expect(lfoSignal(l, t, 3.7 + periodo)).toBeCloseTo(lfoSignal(l, t, 3.7))
  })

  it('unipolar se queda en 0..1 y bipolar cruza el cero', () => {
    const t = tempo({ bpm: 120 })
    const uni = lfo({ wave: 'sine' })
    const bi = lfo({ wave: 'sine', bipolar: true })
    for (let i = 0; i <= 40; i++) {
      const time = i * 0.05
      const u = lfoSignal(uni, t, time)
      expect(u).toBeGreaterThanOrEqual(0)
      expect(u).toBeLessThanOrEqual(1)
      expect(lfoSignal(bi, t, time)).toBeCloseTo(u * 2 - 1)
    }
  })

  it('el seno arranca en la base y sube: al empezar el compás no hay salto', () => {
    const t = tempo({ bpm: 120 })
    const l = lfo({ wave: 'sine' })
    expect(lfoSignal(l, t, 0)).toBeCloseTo(0)
    expect(lfoSignal(l, t, 1)).toBeCloseTo(1) // half a bar: right at the top
  })

  it('la cuadrada está arriba media onda y abajo la otra media', () => {
    const t = tempo({ bpm: 120 })
    const l = lfo({ wave: 'square' })
    expect(lfoSignal(l, t, 0.5)).toBe(1)
    expect(lfoSignal(l, t, 1.5)).toBe(0)
  })

  it('la rampa y la sierra son la misma onda del revés', () => {
    const t = tempo({ bpm: 120 })
    for (const time of [0.2, 0.9, 1.7]) {
      const sube = lfoSignal(lfo({ wave: 'ramp' }), t, time)
      const baja = lfoSignal(lfo({ wave: 'saw' }), t, time)
      expect(sube + baja).toBeCloseTo(1)
    }
  })

  it('el azar SOSTIENE su valor durante todo el ciclo y salta en el siguiente', () => {
    const t = tempo({ bpm: 120 })
    const l = lfo({ wave: 'random', division: 1 })
    // Within the same bar (0..2 s) it does not move.
    const dentro = lfoSignal(l, t, 0.1)
    expect(lfoSignal(l, t, 1.9)).toBe(dentro)
    // On the next bar, another value.
    expect(lfoSignal(l, t, 2.1)).not.toBe(dentro)
  })

  it('el azar es REPRODUCIBLE: mismo id y mismo ciclo, mismo valor', () => {
    // Without this, the same project would look different on every load and
    // neither the golden frame nor two consecutive exports would match.
    const t = tempo({ bpm: 120 })
    const a = lfoSignal(lfo({ wave: 'random' }), t, 5)
    const b = lfoSignal(lfo({ wave: 'random' }), t, 5)
    expect(b).toBe(a)
    // And two different LFOs do not draw the same values.
    const otro = lfoSignal(lfo({ id: 'L2', wave: 'random' }), t, 5)
    expect(otro).not.toBe(a)
  })

  it('«drift» pasa por los MISMOS valores que «random», sin sostenerlos', () => {
    // They share a seed on purpose: switching from one wave to the other keeps
    // where the movement is and only changes how it gets there.
    const t = tempo({ bpm: 120 }) // one bar = 2 s
    const azar = lfo({ wave: 'random', division: 1 })
    const deriva = lfo({ wave: 'drift', division: 1 })
    // At the END of a cycle, the drift has reached the value the randomness will
    // hold during the next one.
    expect(lfoSignal(deriva, t, 1.9999)).toBeCloseTo(lfoSignal(azar, t, 2.1), 3)
    // And at the start, this one's.
    expect(lfoSignal(deriva, t, 0.0001)).toBeCloseTo(lfoSignal(azar, t, 0.1), 3)
  })

  it('«drift» no da tirones: entra y sale de cada valor con velocidad cero', () => {
    // It is what separates it from linear interpolation, which changes speed
    // abruptly on every bar and leaves a visible spike precisely where one was
    // to be removed. It is measured by comparing the advance at the cycle's edge
    // with the one at its centre: at the edge it has to be far smaller.
    const t = tempo({ bpm: 120 })
    const l = lfo({ wave: 'drift', division: 1 })
    const paso = 0.01
    const enBorde = Math.abs(lfoSignal(l, t, 2 + paso) - lfoSignal(l, t, 2))
    const enCentro = Math.abs(lfoSignal(l, t, 3 + paso) - lfoSignal(l, t, 3))
    expect(enBorde).toBeLessThan(enCentro / 5)
  })

  it('«drift» sigue siendo función del tiempo, como todas', () => {
    const t = tempo({ bpm: 128 })
    const l = lfo({ wave: 'drift' })
    expect(lfoSignal(l, t, 7.35)).toBe(lfoSignal(l, t, 7.35))
    // And it really moves: it is not a constant in disguise.
    expect(lfoSignal(l, t, 0.3)).not.toBe(lfoSignal(l, t, 0.9))
  })

  it('cambiar el BPM reescala el movimiento, no lo desplaza', () => {
    // At half the tempo, the same point of the wave arrives twice as late.
    const l = lfo({ wave: 'triangle', division: 1 })
    const rapido = lfoSignal(l, tempo({ bpm: 120 }), 1)
    const lento = lfoSignal(l, tempo({ bpm: 60 }), 2)
    expect(lento).toBeCloseTo(rapido)
  })
})

describe('stepDivision', () => {
  it('duplicar y volver a partir deja donde estabas', () => {
    expect(stepDivision(stepDivision(1, true), false)).toBeCloseTo(1)
  })

  it('acelerar desde un tresillo cae en una división binaria, no en otro tresillo', () => {
    // Doubling the speed of an eighth-note triplet (1/12) gives 1/24, which is
    // not in the list: the closest binary one is chosen instead of inventing a
    // value.
    const salida = stepDivision(1 / 12, true)
    expect([1 / 16, 1 / 8]).toContain(salida)
  })

  it('no se pasa de los extremos de la lista', () => {
    expect(stepDivision(8, false)).toBe(8)
    expect(stepDivision(1 / 16, true)).toBe(1 / 16)
  })
})

describe('onda dibujada a mano (custom)', () => {
  const puntos = [
    { x: 0.25, y: 1 },
    { x: 0.75, y: 0 },
  ]
  it('pasa por sus puntos', () => {
    expect(customWave(puntos, 0.25)).toBe(1)
    expect(customWave(puntos, 0.75)).toBe(0)
    expect(customWave(puntos, 0.5)).toBeCloseTo(0.5)
  })
  it('es periódica: el último enlaza con el primero cruzando el final', () => {
    // From (0.75, 0) to (1.25, 1): at 1.0 (= 0.0) it is half way.
    expect(customWave(puntos, 0)).toBeCloseTo(0.5)
    expect(customWave(puntos, 0.999)).toBeCloseTo(0.498, 2)
  })
  it('sin puntos es 0 y con uno es plana', () => {
    expect(customWave(undefined, 0.3)).toBe(0)
    expect(customWave([{ x: 0.5, y: 0.7 }], 0.1)).toBe(0.7)
  })
  it('la señal del LFO la usa, y es función del tiempo de canción', () => {
    const lfo = { ...DEFAULT_LFO('c', 'c'), wave: 'custom' as const, points: puntos }
    const tempo = { ...DEFAULT_TEMPO(), bpm: 120, offset: 0 } // a 1-bar cycle = 2 s
    expect(lfoSignal(lfo, tempo, 0.5)).toBe(1) // fase 0.25
    expect(lfoSignal(lfo, tempo, 2.5)).toBe(1) // the next cycle, the same
  })
  it('muestrear una onda da la curva con la que nace la dibujada', () => {
    const tri = { ...DEFAULT_LFO('t', 't'), wave: 'triangle' as const }
    const m = sampleWave(tri, 4)
    expect(m.map((p) => p.x)).toEqual([0, 0.25, 0.5, 0.75])
    expect(m[2].y).toBeCloseTo(1)
  })
})
