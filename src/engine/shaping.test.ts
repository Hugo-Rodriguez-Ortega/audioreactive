import { describe, expect, it } from 'vitest'
import {
  ONSET_DEAD_TIME,
  decayStep,
  envelopeStep,
  isOnset,
  modulate,
  shapeOutput,
  slowAverageStep,
  trailDecay,
} from './shaping'

/**
 * Moldeado de la señal. Lo que se comprueba aquí, sobre todo, es la
 * INDEPENDENCIA DE LOS FOTOGRAMAS POR SEGUNDO: es el error que más veces se ha
 * colado en este tipo de motores (un alfa fijo por fotograma hace que la misma
 * estela dure el doble al bajar de 60 a 30 fps) y el que peor se detecta a ojo,
 * porque solo se nota comparando la previsualización con el vídeo exportado.
 */

/** Aplica `step` durante `seconds` a `fps`, y devuelve el valor final. */
function simular(
  seconds: number,
  fps: number,
  step: (value: number, dt: number) => number,
  initial = 0,
): number {
  const dt = 1 / fps
  let value = initial
  for (let i = 0; i < Math.round(seconds * fps); i++) value = step(value, dt)
  return value
}

describe('envelopeStep', () => {
  it('se acerca al objetivo sin pasarse', () => {
    const next = envelopeStep(1, 0, 100, 100, 1 / 60)
    expect(next).toBeGreaterThan(0)
    expect(next).toBeLessThan(1)
  })

  it('un ataque más corto sube más deprisa', () => {
    const rapido = envelopeStep(1, 0, 10, 500, 1 / 60)
    const lento = envelopeStep(1, 0, 200, 500, 1 / 60)
    expect(rapido).toBeGreaterThan(lento)
  })

  it('usa el ataque al subir y la caída al bajar', () => {
    // Con caída lentísima, bajar desde 1 apenas se mueve...
    const bajando = envelopeStep(0, 1, 10, 5000, 1 / 60)
    expect(bajando).toBeGreaterThan(0.99)
    // ...aunque el ataque sea instantáneo.
    const subiendo = envelopeStep(1, 0, 10, 5000, 1 / 60)
    expect(subiendo).toBeGreaterThan(bajando - 1)
  })

  it('con tau 0 sigue la señal al instante', () => {
    expect(envelopeStep(0.7, 0, 0, 0, 1 / 60)).toBeCloseTo(0.7, 10)
  })

  it('llega al mismo sitio a 24, 30 y 60 fps', () => {
    const paso = (v: number, dt: number) => envelopeStep(1, v, 150, 150, dt)
    const a24 = simular(1, 24, paso)
    const a30 = simular(1, 30, paso)
    const a60 = simular(1, 60, paso)
    expect(a30).toBeCloseTo(a60, 2)
    expect(a24).toBeCloseTo(a60, 2)
  })
})

describe('decayStep', () => {
  it('cae hacia cero', () => {
    expect(decayStep(1, 200, 1 / 60)).toBeLessThan(1)
    expect(decayStep(1, 200, 10)).toBeLessThan(0.01)
  })

  it('cae igual a 30 que a 60 fps', () => {
    const paso = (v: number, dt: number) => decayStep(v, 400, dt)
    expect(simular(1, 30, paso, 1)).toBeCloseTo(simular(1, 60, paso, 1), 6)
  })

  it('no se queda clavado con una caída de 0', () => {
    // Sin el suelo de la constante, un release 0 daría exp(-inf) o NaN.
    const out = decayStep(1, 0, 1 / 60)
    expect(Number.isFinite(out)).toBe(true)
    expect(out).toBeLessThan(1)
  })
})

describe('slowAverageStep', () => {
  it('persigue a la señal sin alcanzarla de golpe', () => {
    const next = slowAverageStep(0, 1, 1 / 60)
    expect(next).toBeGreaterThan(0)
    expect(next).toBeLessThan(0.2) // es una media LENTA
  })

  it('converge al mismo valor a 30 que a 60 fps', () => {
    const paso = (v: number, dt: number) => slowAverageStep(v, 0.8, dt)
    expect(simular(2, 30, paso)).toBeCloseTo(simular(2, 60, paso), 3)
  })
})

describe('isOnset', () => {
  const holgado = ONSET_DEAD_TIME + 1

  it('dispara cuando la energía salta sobre su media', () => {
    expect(isOnset(0.9, 0.1, 0, holgado)).toBe(true)
  })

  it('no dispara si la señal apenas sube', () => {
    expect(isOnset(0.5, 0.5, 0, holgado)).toBe(false)
  })

  it('no dispara en silencio, aunque la media sea aún menor', () => {
    // Sin el suelo, en silencio casi absoluto cualquier ruido parecería un salto
    // gigante al dividir por una media casi cero.
    //
    // Los números son de FLUJO, no de energía: el detector pasó a mirar cuánta
    // energía SUBE, y esas cifras son un orden de magnitud más pequeñas que las
    // de "cuánta energía hay". Por eso el suelo bajó de 0.04 a 0.004.
    expect(isOnset(0.001, 0.00001, 0, holgado)).toBe(false)
  })

  it('respeta el tiempo muerto: un bombo no dispara veinte veces', () => {
    expect(isOnset(0.9, 0.1, 0, ONSET_DEAD_TIME / 2)).toBe(false)
  })

  it('subir el umbral exige un salto más bruto', () => {
    // Un salto de ×2 (0.2 sobre una media de 0.08) pasa con umbral 0...
    expect(isOnset(0.2, 0.08, 0, holgado)).toBe(true)
    // ...pero no con el umbral arriba, que pide ×2.95.
    expect(isOnset(0.2, 0.08, 0.9, holgado)).toBe(false)
  })

  it('el umbral al máximo sigue dejando pasar un golpe muy bruto', () => {
    // Documenta el techo real del mando: pida lo que pida, un salto de ×3
    // dispara igual. El deslizador va de 0 a 0.9, así que el salto exigido
    // nunca pasa de ×2.95 — si algún día hace falta cortar más, hay que tocar
    // ONSET_BASE_RATIO, no el rango del control.
    expect(isOnset(0.3, 0.08, 0.9, holgado)).toBe(true)
  })
})

describe('shapeOutput', () => {
  it('sin umbral ni curva devuelve la señal tal cual', () => {
    expect(shapeOutput(0.42, 'follow', 0, 1)).toBeCloseTo(0.42, 10)
  })

  it('el umbral corta por debajo y REESCALA por encima', () => {
    expect(shapeOutput(0.3, 'follow', 0.5, 1)).toBe(0)
    // Justo en el medio del tramo que queda: 0.75 sobre un umbral de 0.5 → 0.5
    expect(shapeOutput(0.75, 'follow', 0.5, 1)).toBeCloseTo(0.5, 10)
    // Y el tope sigue siendo 1: no se pierde recorrido.
    expect(shapeOutput(1, 'follow', 0.5, 1)).toBeCloseTo(1, 10)
  })

  it('en modo golpe el umbral NO se aplica aquí (es lo bruto del salto)', () => {
    expect(shapeOutput(0.3, 'trigger', 0.9, 1)).toBeCloseTo(0.3, 10)
  })

  it('la curva por encima de 1 apaga lo flojo', () => {
    expect(shapeOutput(0.5, 'follow', 0, 2)).toBeCloseTo(0.25, 10)
    expect(shapeOutput(1, 'follow', 0, 2)).toBeCloseTo(1, 10)
  })
})

describe('trailDecay', () => {
  it('una estela más larga se desvanece más despacio', () => {
    expect(trailDecay(5, 1 / 60)).toBeGreaterThan(trailDecay(1, 1 / 60))
  })

  it('persistencia 0 apaga el rastro del todo', () => {
    expect(trailDecay(0, 1 / 60)).toBe(0)
  })

  it('la MISMA estela dura lo mismo a 24, 30 y 60 fps', () => {
    // El bug clásico: con un alfa fijo por fotograma, bajar los fps a la mitad
    // hacía durar la estela el doble, y el vídeo exportado no se parecía a la
    // previsualización.
    const tras = (fps: number) => simular(1, fps, (v, dt) => v * trailDecay(2, dt), 1)
    expect(tras(30)).toBeCloseTo(tras(60), 6)
    expect(tras(24)).toBeCloseTo(tras(60), 6)
  })
})

describe('modulate', () => {
  it('con sensibilidad 0 se queda en el valor base', () => {
    expect(modulate(1.5, 1, 0, 0, 3)).toBe(1.5)
  })

  it('al 100 % la señal a tope recorre todo el rango', () => {
    expect(modulate(0, 1, 100, 0, 200)).toBe(200)
  })

  it('acota siempre a [min, max]', () => {
    expect(modulate(180, 1, 400, 0, 200)).toBe(200)
    expect(modulate(-50, 0, 100, 0, 200)).toBe(0)
  })

  it('el mismo porcentaje significa lo mismo en rangos distintos', () => {
    // La mitad del recorrido, vaya el efecto de 0 a 1 o de 0 a 200.
    expect(modulate(0, 0.5, 100, 0, 1)).toBeCloseTo(0.5, 10)
    expect(modulate(0, 0.5, 100, 0, 200)).toBeCloseTo(100, 10)
  })

  it('en negativo el golpe BAJA el mando, en la misma medida', () => {
    // Sensibilidad en los dos sentidos (2026-09-18): −50 % es el espejo de +50 %.
    expect(modulate(150, 1, -50, 0, 200)).toBe(50)
    expect(modulate(50, 1, 50, 0, 200)).toBe(150)
  })

  it('en negativo también se acota, por abajo', () => {
    expect(modulate(20, 1, -100, 0, 200)).toBe(0)
  })
})
