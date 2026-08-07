import { describe, expect, it } from 'vitest'
import { integratedLufs, autoGainDb, LUFS_REFERENCIA } from './loudness'

/**
 * Los tests son RELATIVOS a propósito: comprueban diferencias entre medidas, no
 * que un tono dé un número exacto.
 *
 * La calibración absoluta de la norma se define sobre los canales de una mezcla
 * estéreo y aquí se mide sobre la mezcla a mono, así que cualquier valor exacto
 * que se cablease estaría fijando el sesgo de esa aproximación en vez de la
 * propiedad que interesa. Y la propiedad que interesa es exactamente relativa:
 * que dos temas de volumen distinto acaben reaccionando igual.
 */

const RATE = 44100

/** Senoide de `freq` Hz, `seconds` segundos y amplitud `amp`. */
function sine(freq: number, seconds: number, amp = 0.5, rate = RATE) {
  const out = new Float32Array(Math.round(seconds * rate))
  for (let i = 0; i < out.length; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  }
  return out
}

describe('integratedLufs', () => {
  it('la mitad de amplitud son 6 dB menos', () => {
    // La relación que tiene que cumplir cualquier medida de nivel que se precie,
    // y la que garantiza que normalizar dos pistas las deje al mismo nivel.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const flojo = integratedLufs(sine(1000, 3, 0.25), RATE)
    expect(fuerte - flojo).toBeCloseTo(6.02, 1)
  })

  it('un grave mide menos que un medio de la misma amplitud', () => {
    // Es lo que aporta la ponderación K y el motivo de implementarla en vez de
    // medir la potencia a secas: un tema con mucho bombo NO suena tan alto como
    // dice su energía bruta. Sin esto, un tema grave se consideraría ya bastante
    // alto y se le quitaría ganancia justo donde el usuario quiere reacción.
    // La diferencia real son ~2,4 dB: la ponderación inclina la balanza, no la
    // vuelca. El paso alto está centrado en 38 Hz y a 60 Hz apenas ha empezado a
    // actuar; el grueso de la diferencia lo pone el realce de agudos.
    const grave = integratedLufs(sine(60, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(medio).toBeGreaterThan(grave + 1.5)
  })

  it('un retumbe por debajo de lo audible sí se descarta a lo bruto', () => {
    // Donde el paso alto trabaja de verdad: 20 Hz se siente en el pecho pero no
    // se oye como volumen, y no debe contar como que el tema suena alto.
    const retumbe = integratedLufs(sine(20, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(medio).toBeGreaterThan(retumbe + 10)
  })

  it('un agudo mide MÁS que un medio de la misma amplitud', () => {
    // La otra mitad de la ponderación: el realce de agudos.
    const agudo = integratedLufs(sine(6000, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(agudo).toBeGreaterThan(medio)
  })

  it('una intro en silencio no baja la medida', () => {
    // Para esto están las puertas. Sin ellas, el mismo tema con treinta segundos
    // de silencio delante mediría mucho más bajo, se le daría más ganancia y
    // reaccionaría distinto — por una decisión de montaje, no por su sonido.
    const tono = sine(1000, 3, 0.5)
    const conSilencio = new Float32Array(RATE * 3 + tono.length)
    conSilencio.set(tono, RATE * 3)

    expect(integratedLufs(conSilencio, RATE)).toBeCloseTo(integratedLufs(tono, RATE), 0)
  })

  it('el silencio no tiene sonoridad', () => {
    expect(integratedLufs(new Float32Array(RATE * 2), RATE)).toBe(-Infinity)
  })

  it('una pista más corta que un bloque no revienta', () => {
    expect(integratedLufs(sine(1000, 0.1), RATE)).toBe(-Infinity)
  })

  it('no depende de la frecuencia de muestreo', () => {
    // Los coeficientes de la norma están publicados para 48 kHz. Copiarlos tal
    // cual a 44,1 kHz desplaza los dos filtros, y entonces dos ficheros del
    // mismo tema a distinta frecuencia medirían distinto. Se derivan para la
    // frecuencia real justamente para que esto se cumpla.
    const a = integratedLufs(sine(1000, 3, 0.5, 44100), 44100)
    const b = integratedLufs(sine(1000, 3, 0.5, 48000), 48000)
    expect(Math.abs(a - b)).toBeLessThan(0.1)
  })

  it('no toca las muestras que recibe', () => {
    // El worker guarda las muestras entre llamadas y las comparte con el
    // espectrograma: si la ponderación K las filtrara en sitio, el análisis
    // siguiente saldría de un audio ya destrozado.
    const original = sine(1000, 1, 0.5)
    const copia = new Float32Array(original)
    integratedLufs(original, RATE)
    expect(original).toEqual(copia)
  })
})

describe('autoGainDb', () => {
  it('normaliza dos pistas de volumen distinto al mismo nivel', () => {
    // LA propiedad del bloque entero: un preset ajustado con un tema tiene que
    // funcionar con otro. Se mide, se corrige, y las dos acaban en el mismo
    // sitio.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const flojo = integratedLufs(sine(1000, 3, 0.15), RATE)

    expect(fuerte - flojo).toBeGreaterThan(9) // de verdad son distintas
    expect(fuerte + autoGainDb(fuerte)).toBeCloseTo(flojo + autoGainDb(flojo), 1)
  })

  it('más allá del tope, la corrección se queda a medias A PROPÓSITO', () => {
    // Dos pistas separadas más de 12 dB NO acaban al mismo nivel, y está bien
    // que así sea: llevar una pista casi muda hasta la referencia sube su ruido
    // de fondo con ella y convierte la señal de modulación en un temblor
    // constante. Se prefiere quedarse corto y que el usuario suba la ganancia
    // del control si de verdad lo quiere.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const mudo = integratedLufs(sine(1000, 3, 0.02), RATE)

    expect(fuerte - mudo).toBeGreaterThan(12)
    expect(autoGainDb(mudo)).toBe(12)
    expect(fuerte + autoGainDb(fuerte)).toBeGreaterThan(mudo + autoGainDb(mudo))
  })

  it('deja una pista ya en la referencia como está', () => {
    expect(autoGainDb(LUFS_REFERENCIA)).toBeCloseTo(0, 6)
  })

  it('no corrige más de 12 dB', () => {
    // Sin tope, una pista casi muda pediría una corrección enorme y lo que
    // subiría sería su ruido de fondo: la señal de modulación pasaría de seguir
    // a la música a temblar constantemente.
    expect(autoGainDb(-80)).toBe(12)
    expect(autoGainDb(10)).toBe(-12)
  })

  it('sin medida, no corrige', () => {
    expect(autoGainDb(-Infinity)).toBe(0)
  })
})
