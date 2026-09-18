import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPO, type Tempo, type VideoClip } from '../store/tree'
import {
  barSeconds,
  clipRange,
  isPingPongReturn,
  pingPongAt,
  positiveMod,
  videoTimeAt,
} from './videoTime'

/**
 * El sub-bucle del vídeo.
 *
 * Lo que se vigila aquí son los casos que dejarían el vídeo en negro sin dar
 * ningún error: un tramo que se sale del clip, una longitud de cero, un BPM
 * cambiado a algo que ya no cabe, o un tiempo de canción anterior al arranque
 * del bucle. Todos acaban en `NaN` o en una posición imposible si nadie los
 * recorta, y eso en un vídeo se ve como "no funciona" y punto.
 */

const tempo = (patch: Partial<Tempo> = {}): Tempo => ({ ...DEFAULT_TEMPO(), ...patch })
const clip = (patch: Partial<VideoClip> = {}): VideoClip => ({
  start: 0,
  length: 2,
  unit: 'bars',
  ...patch,
})

describe('positiveMod', () => {
  it('no devuelve negativos antes del origen', () => {
    // El `%` de JavaScript conserva el signo: sin esto, el vídeo salta a una
    // posición negativa en toda la entrada del tema.
    expect(positiveMod(-1, 4)).toBe(3)
    expect(positiveMod(-5, 4)).toBe(3)
  })

  it('con un rango de cero no revienta', () => {
    expect(positiveMod(3, 0)).toBe(0)
  })
})

describe('barSeconds', () => {
  it('un compás de 4/4 a 120 BPM son dos segundos', () => {
    expect(barSeconds(tempo({ bpm: 120 }))).toBeCloseTo(2)
  })

  it('en 3/4 dura tres pulsos', () => {
    expect(barSeconds(tempo({ bpm: 120, beatsPerBar: 3 }))).toBeCloseTo(1.5)
  })
})

describe('clipRange', () => {
  it('sin tramo, el vídeo entero (lo de siempre)', () => {
    expect(clipRange(null, tempo(), 10)).toEqual({ start: 0, length: 10 })
  })

  it('la longitud en compases se resuelve con el tempo', () => {
    // 2 compases a 120 BPM = 4 s.
    const r = clipRange(clip({ start: 1, length: 2 }), tempo({ bpm: 120 }), 30)
    expect(r.start).toBe(1)
    expect(r.length).toBeCloseTo(4)
  })

  it('la longitud en segundos ignora el tempo', () => {
    const r = clipRange(clip({ length: 3, unit: 'seconds' }), tempo({ bpm: 174 }), 30)
    expect(r.length).toBeCloseTo(3)
  })

  it('un tramo que se sale del clip se recorta a lo que queda', () => {
    // 4 compases a 120 BPM son 8 s, pero desde el segundo 7 de un clip de 10
    // solo quedan 3. Sin recortar, el vídeo pasaría un tercio del bucle parado
    // en su último fotograma.
    const r = clipRange(clip({ start: 7, length: 4 }), tempo({ bpm: 120 }), 10)
    expect(r.start).toBe(7)
    expect(r.length).toBeCloseTo(3)
  })

  it('bajar el BPM alarga el tramo, y sigue cabiendo', () => {
    // El usuario puede corregir el tempo DESPUÉS de elegir el tramo.
    const c = clip({ start: 0, length: 4 })
    expect(clipRange(c, tempo({ bpm: 120 }), 30).length).toBeCloseTo(8)
    const lento = clipRange(c, tempo({ bpm: 60 }), 30)
    expect(lento.length).toBeCloseTo(16)
    expect(lento.start + lento.length).toBeLessThanOrEqual(30)
  })

  it('un arranque más allá del final se pega al final, no se sale', () => {
    const r = clipRange(clip({ start: 999 }), tempo(), 10)
    expect(r.start).toBeLessThan(10)
    expect(r.length).toBeGreaterThan(0)
  })

  it('nunca da longitud cero ni negativa', () => {
    for (const c of [
      clip({ length: 0 }),
      clip({ length: -5 }),
      clip({ start: 10, length: 1 }),
    ]) {
      expect(clipRange(c, tempo(), 10).length).toBeGreaterThan(0)
    }
  })

  it('sin duración conocida todavía, no calcula nada raro', () => {
    // La duración del vídeo no existe hasta que el navegador lee los metadatos.
    expect(clipRange(clip(), tempo(), 0)).toEqual({ start: 0, length: 0 })
  })
})

describe('videoTimeAt', () => {
  it('el tramo se repite dentro del bucle del audio', () => {
    // Tramo: del segundo 5, 2 compases a 120 BPM = 4 s. O sea 5→9, y vuelta.
    const c = clip({ start: 5, length: 2 })
    const t = tempo({ bpm: 120 })
    expect(videoTimeAt(0, 0, c, t, 60)).toBeCloseTo(5)
    expect(videoTimeAt(2, 0, c, t, 60)).toBeCloseTo(7)
    expect(videoTimeAt(4, 0, c, t, 60)).toBeCloseTo(5) // vuelta a empezar
    expect(videoTimeAt(6, 0, c, t, 60)).toBeCloseTo(7)
  })

  it('nunca sale del tramo', () => {
    const c = clip({ start: 5, length: 2 })
    const t = tempo({ bpm: 120 })
    for (let i = 0; i < 200; i++) {
      const v = videoTimeAt(i * 0.37, 0, c, t, 60)
      expect(v).toBeGreaterThanOrEqual(5)
      expect(v).toBeLessThan(9.001)
    }
  })

  it('el bucle del audio es el ORIGEN: al volver el padre, vuelve el tramo', () => {
    // Es el anidamiento que se busca. Con el bucle del audio empezando en el
    // segundo 12, ese instante tiene que dar el principio del tramo.
    const c = clip({ start: 3, length: 1 })
    const t = tempo({ bpm: 120 }) // 1 compás = 2 s
    expect(videoTimeAt(12, 12, c, t, 60)).toBeCloseTo(3)
    expect(videoTimeAt(13, 12, c, t, 60)).toBeCloseTo(4)
    expect(videoTimeAt(14, 12, c, t, 60)).toBeCloseTo(3)
  })

  it('ANTES del arranque del bucle sigue dentro del tramo', () => {
    // Se puede arrastrar la cabeza por delante del corchete de entrada: ahí el
    // tiempo relativo es negativo, y sin el módulo positivo el vídeo saltaría a
    // una posición imposible.
    const c = clip({ start: 3, length: 1 })
    const t = tempo({ bpm: 120 }) // 1 compás = 2 s → tramo 3→5
    const v = videoTimeAt(11, 12, c, t, 60)
    expect(v).toBeGreaterThanOrEqual(3)
    expect(v).toBeLessThan(5.001)
    expect(v).toBeCloseTo(4) // un segundo antes del origen = mitad del tramo
  })

  it('sin tramo se comporta como antes: el clip entero', () => {
    expect(videoTimeAt(7, 0, null, tempo(), 5)).toBeCloseTo(2)
  })
})

describe('ping-pong (A→B→A)', () => {
  it('va, da la vuelta en B y vuelve a A sin saltar', () => {
    expect(pingPongAt(0, 4)).toBe(0)
    expect(pingPongAt(3, 4)).toBe(3)
    expect(pingPongAt(4, 4)).toBe(4) // en B, sin volver a 0
    expect(pingPongAt(5, 4)).toBe(3) // ya de vuelta
    expect(pingPongAt(8, 4)).toBe(0) // otra vez en A
    expect(pingPongAt(9, 4)).toBe(1)
  })

  it('es continuo: dos instantes seguidos nunca están lejos', () => {
    // Es lo que se pide: que no se note el corte. Con el bucle normal, de 3,99
    // a 4,00 el vídeo salta 4 s; aquí no puede moverse más que el tiempo.
    let anterior = pingPongAt(0, 4)
    for (let i = 1; i < 2000; i++) {
      const v = pingPongAt(i * 0.01, 4)
      expect(Math.abs(v - anterior)).toBeLessThanOrEqual(0.0100001)
      anterior = v
    }
  })

  it('sabe cuándo va de vuelta', () => {
    expect(isPingPongReturn(1, 4)).toBe(false)
    expect(isPingPongReturn(5, 4)).toBe(true)
    expect(isPingPongReturn(9, 4)).toBe(false)
    expect(isPingPongReturn(-1, 4)).toBe(true) // antes del origen, también
  })

  it('con tramo: rebota dentro del tramo, no del vídeo entero', () => {
    // Tramo 5→9 (2 compases a 120 BPM).
    const c = clip({ start: 5, length: 2 })
    const t = tempo({ bpm: 120 })
    expect(videoTimeAt(3, 0, c, t, 60, true)).toBeCloseTo(8)
    expect(videoTimeAt(5, 0, c, t, 60, true)).toBeCloseTo(8) // ya volviendo
    expect(videoTimeAt(7, 0, c, t, 60, true)).toBeCloseTo(6)
    for (let i = 0; i < 200; i++) {
      const v = videoTimeAt(i * 0.37, 0, c, t, 60, true)
      expect(v).toBeGreaterThanOrEqual(5)
      expect(v).toBeLessThanOrEqual(9.001)
    }
  })

  it('sin tramo: rebota en el vídeo entero', () => {
    expect(videoTimeAt(12, 0, null, tempo(), 10, true)).toBeCloseTo(8)
  })

  it('apagado es el bucle de siempre', () => {
    expect(videoTimeAt(12, 0, null, tempo(), 10, false)).toBeCloseTo(2)
  })

  it('una longitud nula no da NaN', () => {
    expect(pingPongAt(3, 0)).toBe(0)
    expect(isPingPongReturn(3, 0)).toBe(false)
  })
})
