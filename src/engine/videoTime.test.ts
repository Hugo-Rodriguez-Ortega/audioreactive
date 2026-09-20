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
 * The video's sub-loop.
 *
 * What is watched here are the cases that would leave the video black without
 * raising any error: a stretch that runs past the clip, a length of zero, a BPM
 * changed to something that no longer fits, or a song time earlier than the
 * loop's start. They all end in `NaN` or in an impossible position if nobody
 * clamps them, and on a video that just looks like "it does not work".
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
    // JavaScript's `%` keeps the sign: without this, the video jumps to a
    // negative position all through the track's intro.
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
    // 2 bars at 120 BPM = 4 s.
    const r = clipRange(clip({ start: 1, length: 2 }), tempo({ bpm: 120 }), 30)
    expect(r.start).toBe(1)
    expect(r.length).toBeCloseTo(4)
  })

  it('la longitud en segundos ignora el tempo', () => {
    const r = clipRange(clip({ length: 3, unit: 'seconds' }), tempo({ bpm: 174 }), 30)
    expect(r.length).toBeCloseTo(3)
  })

  it('un tramo que se sale del clip se recorta a lo que queda', () => {
    // 4 bars at 120 BPM is 8 s, but from second 7 of a 10 s clip only 3 are
    // left. Without clamping, the video would spend a third of the loop stuck
    // on its last frame.
    const r = clipRange(clip({ start: 7, length: 4 }), tempo({ bpm: 120 }), 10)
    expect(r.start).toBe(7)
    expect(r.length).toBeCloseTo(3)
  })

  it('bajar el BPM alarga el tramo, y sigue cabiendo', () => {
    // The user can correct the tempo AFTER choosing the stretch.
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
    // The video's duration does not exist until the browser reads the metadata.
    expect(clipRange(clip(), tempo(), 0)).toEqual({ start: 0, length: 0 })
  })
})

describe('videoTimeAt', () => {
  it('el tramo se repite dentro del bucle del audio', () => {
    // Stretch: from second 5, 2 bars at 120 BPM = 4 s. That is 5→9, then round again.
    const c = clip({ start: 5, length: 2 })
    const t = tempo({ bpm: 120 })
    expect(videoTimeAt(0, 0, c, t, 60)).toBeCloseTo(5)
    expect(videoTimeAt(2, 0, c, t, 60)).toBeCloseTo(7)
    expect(videoTimeAt(4, 0, c, t, 60)).toBeCloseTo(5) // back to the start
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
    // This is the nesting we are after. With the audio loop starting at second
    // 12, that instant has to give the start of the stretch.
    const c = clip({ start: 3, length: 1 })
    const t = tempo({ bpm: 120 }) // 1 bar = 2 s
    expect(videoTimeAt(12, 12, c, t, 60)).toBeCloseTo(3)
    expect(videoTimeAt(13, 12, c, t, 60)).toBeCloseTo(4)
    expect(videoTimeAt(14, 12, c, t, 60)).toBeCloseTo(3)
  })

  it('ANTES del arranque del bucle sigue dentro del tramo', () => {
    // The playhead can be dragged ahead of the in bracket: relative time is
    // negative there, and without the positive modulo the video would jump to
    // an impossible position.
    const c = clip({ start: 3, length: 1 })
    const t = tempo({ bpm: 120 }) // 1 bar = 2 s → stretch 3→5
    const v = videoTimeAt(11, 12, c, t, 60)
    expect(v).toBeGreaterThanOrEqual(3)
    expect(v).toBeLessThan(5.001)
    expect(v).toBeCloseTo(4) // one second before the origin = half way through
  })

  it('sin tramo se comporta como antes: el clip entero', () => {
    expect(videoTimeAt(7, 0, null, tempo(), 5)).toBeCloseTo(2)
  })
})

describe('ping-pong (A→B→A)', () => {
  it('va, da la vuelta en B y vuelve a A sin saltar', () => {
    expect(pingPongAt(0, 4)).toBe(0)
    expect(pingPongAt(3, 4)).toBe(3)
    expect(pingPongAt(4, 4)).toBe(4) // at B, without going back to 0
    expect(pingPongAt(5, 4)).toBe(3) // on the way back
    expect(pingPongAt(8, 4)).toBe(0) // at A again
    expect(pingPongAt(9, 4)).toBe(1)
  })

  it('es continuo: dos instantes seguidos nunca están lejos', () => {
    // This is what was asked for: no visible cut. With the normal loop, from
    // 3.99 to 4.00 the video jumps 4 s; here it cannot move more than time
    // does.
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
    expect(isPingPongReturn(-1, 4)).toBe(true) // before the origin, too
  })

  it('con tramo: rebota dentro del tramo, no del vídeo entero', () => {
    // Stretch 5→9 (2 bars at 120 BPM).
    const c = clip({ start: 5, length: 2 })
    const t = tempo({ bpm: 120 })
    expect(videoTimeAt(3, 0, c, t, 60, true)).toBeCloseTo(8)
    expect(videoTimeAt(5, 0, c, t, 60, true)).toBeCloseTo(8) // already on the way back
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
