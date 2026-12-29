import { describe, expect, it } from 'vitest'
import { orbLines, readWave, type OrbOptions } from './orb'

const base: OrbOptions = {
  figure: 0, freqX: 7, freqY: 4, phase: 0.1, wave: 0.5, distort: 0, detail: 3, distortPhase: 0,
  seed: 0, rotX: 0.4, rotY: 0.3, rotZ: 0.1, perspective: 0,
}
const rate = 48000
const song = Float32Array.from({ length: rate }, (_, i) => Math.sin((i / rate) * Math.PI * 2 * 110))
const wave = readWave(song, song, rate, 0.3, 0.02)
const square = [[{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }, { x: -1, y: -1 }]]

describe('orbLines', () => {
  it('sits on the sphere with no wave and leaves it with one', () => {
    const far = (w: typeof wave | null) => Math.max(...orbLines(base, w)[0].map((p) => Math.hypot(p.x, p.y)))
    expect(far(null)).toBeLessThanOrEqual(1.0001)
    expect(far(wave)).toBeGreaterThan(1.2)
  })

  it('closes every line and gives finite points in all figures', () => {
    for (const figure of [0, 1, 2, 3]) {
      for (const line of orbLines({ ...base, figure, distort: 1, perspective: 1, wave: 2 }, wave, [square])) {
        const [a, b] = [line[0], line[line.length - 1]]
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05)
        expect(line.every((p) => Number.isFinite(p.x + p.y) && p.depth >= 0 && p.depth <= 1)).toBe(true)
      }
    }
  })

  it('repeats the same frame and falls back to the orbit with no SVG', () => {
    expect(orbLines(base, wave)).toEqual(orbLines(base, wave))
    expect(orbLines({ ...base, figure: 3 }, wave)).toEqual(orbLines(base, wave))
  })

  it('spreads one copy of the SVG per repeat', () => {
    expect(orbLines({ ...base, figure: 3, freqX: 3, freqY: 2 }, null, [square])).toHaveLength(6)
  })
})

describe('readWave', () => {
  it('starts on a rising zero, whatever the instant', () => {
    for (const t of [0.1, 0.1234, 0.377]) expect(Math.abs(readWave(song, song, rate, t, 0.02).left[0])).toBeLessThan(0.05)
  })

  it('is silent past the end and clips the gain', () => {
    expect(readWave(song, song, rate, 5, 0.02).left.every((v) => v === 0)).toBe(true)
    expect(Math.max(...readWave(song, song, rate, 0.1, 0.02, 9).left)).toBe(1)
  })
})
