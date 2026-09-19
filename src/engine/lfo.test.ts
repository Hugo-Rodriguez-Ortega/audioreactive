import { describe, expect, it } from 'vitest'
import { DEFAULT_LFO, DEFAULT_TEMPO, type Lfo, type Tempo } from '../store/tree'
import { cycleSeconds, lfoPhase, lfoSignal, stepDivision, customWave, sampleWave } from './lfo'

/**
 * El LFO.
 *
 * Lo que de verdad se vigila aquí no son las formas de onda (eso es
 * trigonometría de instituto) sino las dos propiedades de las que depende todo
 * lo demás: que la señal sea una FUNCIÓN del tiempo de canción —el mismo
 * instante da siempre el mismo valor, se llegue como se llegue— y que el ciclo
 * caiga en la rejilla del compás. Si alguna de las dos se rompe, la vista
 * previa y el vídeo exportado dejan de coincidir, que es el fallo más caro de
 * detectar de todo el motor.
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
    // Se mide la distancia al corte por el lado corto, no el valor. En un
    // límite de ciclo la coma flotante cae indistintamente en 0 o en 1−ε
    // ((2.3−0.3)/2 da 0.9999999999999999), y las dos cosas son el mismo sitio
    // de la onda: exigir un 0 exacto sería testear la representación binaria,
    // no el comportamiento.
    const alCorte = (f: number) => Math.min(f, 1 - f)
    const t = tempo({ bpm: 120, offset: 0.3 })
    const l = lfo({ division: 1 })
    for (const time of [0.3, 2.3, 4.3]) {
      expect(alCorte(lfoPhase(l, t, time))).toBeLessThan(1e-9)
    }
    // Y a mitad de compás está, efectivamente, a mitad.
    expect(lfoPhase(l, t, 1.3)).toBeCloseTo(0.5)
  })

  it('ANTES del primer pulso sigue siendo 0..1, no negativa', () => {
    // El tiempo de canción es menor que el offset durante la entrada del tema.
    // Con el `%` de JavaScript esto daría fases negativas y la onda saldría
    // rota justo al empezar, que es donde más se mira.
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
    // Es la propiedad que hace que el export coincida con la preview. Si el
    // oscilador acumulara fase, llegar al segundo 7 reproduciendo o saltando
    // daría valores distintos.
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
    expect(lfoSignal(l, t, 1)).toBeCloseTo(1) // medio compás: arriba del todo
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
    // Dentro del mismo compás (0..2 s) no se mueve.
    const dentro = lfoSignal(l, t, 0.1)
    expect(lfoSignal(l, t, 1.9)).toBe(dentro)
    // En el compás siguiente, otro valor.
    expect(lfoSignal(l, t, 2.1)).not.toBe(dentro)
  })

  it('el azar es REPRODUCIBLE: mismo id y mismo ciclo, mismo valor', () => {
    // Sin esto, el mismo proyecto se vería distinto en cada carga y ni el
    // golden frame ni dos exports seguidos coincidirían.
    const t = tempo({ bpm: 120 })
    const a = lfoSignal(lfo({ wave: 'random' }), t, 5)
    const b = lfoSignal(lfo({ wave: 'random' }), t, 5)
    expect(b).toBe(a)
    // Y dos LFOs distintos no van sorteando lo mismo.
    const otro = lfoSignal(lfo({ id: 'L2', wave: 'random' }), t, 5)
    expect(otro).not.toBe(a)
  })

  it('«drift» pasa por los MISMOS valores que «random», sin sostenerlos', () => {
    // Comparten semilla a propósito: cambiar de una onda a otra conserva por
    // dónde va el movimiento y solo cambia cómo llega.
    const t = tempo({ bpm: 120 }) // compás = 2 s
    const azar = lfo({ wave: 'random', division: 1 })
    const deriva = lfo({ wave: 'drift', division: 1 })
    // Al FINAL de un ciclo, la deriva ha llegado al valor que el azar sostendrá
    // durante el siguiente.
    expect(lfoSignal(deriva, t, 1.9999)).toBeCloseTo(lfoSignal(azar, t, 2.1), 3)
    // Y al principio, al de este.
    expect(lfoSignal(deriva, t, 0.0001)).toBeCloseTo(lfoSignal(azar, t, 0.1), 3)
  })

  it('«drift» no da tirones: entra y sale de cada valor con velocidad cero', () => {
    // Es lo que la separa de una interpolación lineal, que cambia de velocidad
    // de golpe en cada compás y deja un pico visible justo donde se quería
    // quitar. Se mide comparando el avance en el borde del ciclo con el del
    // centro: en el borde tiene que ser mucho menor.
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
    // Y se mueve de verdad: no es una constante disfrazada.
    expect(lfoSignal(l, t, 0.3)).not.toBe(lfoSignal(l, t, 0.9))
  })

  it('cambiar el BPM reescala el movimiento, no lo desplaza', () => {
    // A la mitad de tempo, el mismo punto de la onda llega al doble de tarde.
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
    // Duplicar la velocidad de 1/8 de tresillo (1/12) da 1/24, que no está en
    // la lista: se elige la binaria más cercana en vez de inventar un valor.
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
    // De (0.75, 0) a (1.25, 1): en 1.0 (= 0.0) va por la mitad.
    expect(customWave(puntos, 0)).toBeCloseTo(0.5)
    expect(customWave(puntos, 0.999)).toBeCloseTo(0.498, 2)
  })
  it('sin puntos es 0 y con uno es plana', () => {
    expect(customWave(undefined, 0.3)).toBe(0)
    expect(customWave([{ x: 0.5, y: 0.7 }], 0.1)).toBe(0.7)
  })
  it('la señal del LFO la usa, y es función del tiempo de canción', () => {
    const lfo = { ...DEFAULT_LFO('c', 'c'), wave: 'custom' as const, points: puntos }
    const tempo = { ...DEFAULT_TEMPO(), bpm: 120, offset: 0 } // ciclo de 1 compás = 2 s
    expect(lfoSignal(lfo, tempo, 0.5)).toBe(1) // fase 0.25
    expect(lfoSignal(lfo, tempo, 2.5)).toBe(1) // el ciclo siguiente, igual
  })
  it('muestrear una onda da la curva con la que nace la dibujada', () => {
    const tri = { ...DEFAULT_LFO('t', 't'), wave: 'triangle' as const }
    const m = sampleWave(tri, 4)
    expect(m.map((p) => p.x)).toEqual([0, 0.25, 0.5, 0.75])
    expect(m[2].y).toBeCloseTo(1)
  })
})
