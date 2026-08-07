import { describe, expect, it } from 'vitest'
import { ONSET_FPS, bestPhase, estimateTempo, onsetCurve, sharpen } from './tempo'

/**
 * El detector de tempo, contra pistas sintéticas de BPM conocido.
 *
 * Se generan aquí en vez de meter mp3s al repo: así el test dice exactamente
 * qué se le está dando y por qué debería acertar, y se pueden fabricar los
 * casos difíciles a voluntad (tempo raro, entrada con silencio, ruido de fondo,
 * un tema sin pulso). Lo que NO comprueba —ni puede— es que acierte con música
 * de verdad: eso se mira a oído y por eso el número es editable.
 */

const SR = 44100

/**
 * Pista de clics: un golpe corto de ruido con caída rápida en cada pulso, sobre
 * un fondo suave. Es lo mínimo que se parece a una batería para el flujo
 * espectral: un impulso ancho en frecuencia que aparece de golpe.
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

  // Ruido reproducible: un generador congruencial, no Math.random(), para que
  // un fallo del detector se pueda repetir tal cual.
  let estado = (opts.seed ?? 12345) >>> 0
  const rnd = () => {
    estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0
    return estado / 0xffffffff - 0.5
  }

  for (let i = 0; i < n; i++) out[i] = rnd() * noise

  const periodo = (60 / bpm) * SR
  const largo = Math.round(SR * 0.03) // 30 ms de golpe
  for (let t = offset * SR; t < n; t += periodo) {
    const inicio = Math.round(t)
    for (let k = 0; k < largo && inicio + k < n; k++) {
      // Ruido con envolvente exponencial: ancho de banda y ataque brusco.
      out[inicio + k] += rnd() * 2 * Math.exp(-k / (largo * 0.25))
    }
  }
  return out
}

describe('onsetCurve', () => {
  it('marca un pico por golpe y casi nada entre medias', () => {
    const curva = onsetCurve(clickTrack({ bpm: 120, seconds: 6 }), SR)
    // 120 BPM = 2 golpes por segundo; a 100 fps, un pico cada 50 fotogramas.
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
    // Una rampa (la canción subiendo de intensidad) con un golpe encima.
    const curva = new Float32Array(200)
    for (let i = 0; i < 200; i++) curva[i] = i / 200
    curva[100] += 5

    const salida = sharpen(curva, 20)
    expect(salida[100]).toBeGreaterThan(4)
    // El resto de la rampa queda aplastado contra el cero.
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
    // La fase se mide dentro de UN pulso (0.5 s a 120 BPM): 0.37 y 0.87 son el
    // mismo sitio de la rejilla, así que se compara por el módulo del periodo.
    const periodo = 0.5
    const error = Math.abs(((detectado - offset) % periodo) + periodo) % periodo
    expect(Math.min(error, periodo - error)).toBeLessThan(0.05)
  })

  it('no se queda en la MITAD del tempo real', () => {
    // El fallo de octava. La autocorrelación puntúa 70 igual de bien que 140
    // —los golpes de 140 caen en todos los sitios donde caerían los de 70—, así
    // que sin mirar el contratiempo esto salía a 70 la mitad de las veces.
    expect(estimateTempo(onsetCurve(clickTrack({ bpm: 140, seconds: 30 }), SR)).bpm).toBeCloseTo(
      140,
      0,
    )
  })

  it('un tema de verdad LENTO se queda lento: no se dobla por gusto', () => {
    // La otra cara del mismo mando. Empujar el resultado hacia una franja
    // "normal" arreglaría el drum and bass rompiendo esto: aquí el
    // contratiempo está VACÍO, así que 70 es la respuesta y hay que respetarla.
    expect(estimateTempo(onsetCurve(clickTrack({ bpm: 70, seconds: 40 }), SR)).bpm).toBeCloseTo(
      70,
      0,
    )
  })

  it('es lo bastante preciso como para no despegarse del beat en un tema entero', () => {
    // La prueba que de verdad importa, y no se ve en el número: un error
    // relativo pequeño se convierte en DERIVA acumulada. Un 0,4 % a 140 BPM son
    // casi nueve décimas de segundo al final de un tema de cuatro minutos — el
    // LFO arranca clavado y termina visiblemente detrás. Se exige que la deriva
    // en 4 minutos se quede por debajo de un tercio de segundo.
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
    // Es el caso ambient/rubato: hay que decirlo, no inventar un número.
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
    // Periodo 7.3 fotogramas: sin interpolar, el error se acumularía pulso a
    // pulso hasta perder la rejilla entera.
    const periodo = 7.3
    const curva = new Float32Array(300)
    for (let t = 3; t < 300; t += periodo) curva[Math.round(t)] = 1

    const offset = bestPhase(curva, periodo)
    expect(Math.min(Math.abs(offset - 3), Math.abs(offset - 3 - periodo))).toBeLessThanOrEqual(1)
  })
})
