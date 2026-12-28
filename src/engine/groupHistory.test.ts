import { describe, expect, it } from 'vitest'
import { GroupHistory, countAt } from './groupHistory'

const feed = (h: GroupHistory, steps: number, rate: (i: number) => number, speed = 10) => {
  for (let i = 0; i < steps; i++) h.push({ rate: rate(i), speed })
  return h
}

describe('births (integral)', () => {
  const births = (steps: number, rate: (i: number) => number, lead = 0) =>
    feed(new GroupHistory({ param: 'rate', rule: 'integral' }, 0.02, lead), steps, rate).events

  it('gives as many per second as the control says, evenly', () => {
    const e = births(501, () => 7)
    expect(countAt(e, 10) - countAt(e, 0)).toBe(70)
    for (let i = 1; i < e.length; i++) expect(e[i] - e[i - 1]).toBeCloseTo(1 / 7, 6)
  })

  it('a hit is a burst', () => {
    const e = births(501, (i) => (i >= 250 && i < 260 ? 200 : 5))
    expect(countAt(e, 5.3) - countAt(e, 4.9)).toBeGreaterThan(35)
    expect(countAt(e, 9) - countAt(e, 8)).toBeLessThanOrEqual(6)
  })

  it('stays sorted when it is faster than the steps', () => {
    const e = births(100, () => 200)
    expect(e.every((t, i) => i === 0 || t > e[i - 1])).toBe(true)
  })

  it('is already running at second 0, and empty if the control starts at 0', () => {
    expect(births(10, () => 10, 2).filter((t) => t < 0)).toHaveLength(20)
    expect(births(10, () => 0, 2)).toHaveLength(0)
  })

  it('what is born later does not change the index of the previous ones', () => {
    const a = births(200, () => 9, 3)
    const b = births(400, (i) => (i < 200 ? 9 : 50), 3)
    expect(b.slice(0, a.length)).toEqual(a)
  })
})

describe('events (rise)', () => {
  it('one per upward crossing, none while it stays above', () => {
    const h = new GroupHistory({ param: 'rate', rule: 'rise' }, 1)
    for (const rate of [0, 0.2, 0.9, 0.9, 0.3, 0.6]) h.push({ rate })
    expect(h.events).toEqual([2, 5])
  })
})

describe('past values', () => {
  const h = feed(new GroupHistory({ param: 'rate', rule: 'integral' }, 0.5), 5, (i) => i)

  it('interpolates, and clamps outside the song', () => {
    expect(h.at('rate', 0.75)).toBeCloseTo(1.5)
    expect(h.at('rate', -1)).toBe(0)
    expect(h.at('rate', 99)).toBe(4)
  })

  it('the integral carries on at both ends', () => {
    expect(h.integral('speed', 2)).toBeCloseTo(20)
    expect(h.integral('speed', -1)).toBeCloseTo(-10)
    expect(h.integral('speed', 3)).toBeCloseTo(30)
  })
})
