import { describe, expect, it } from 'vitest'
import { GroupHistory } from '../../engine/groupHistory'
import { normalizeStops } from '../../store/tree'
import { CLONER_EFFECTS, REPARTO, slots } from './cloner'

const def = CLONER_EFFECTS[0]
if (def.kind !== 'group') throw new Error('the cloner is a group effect')
const place = def.place
const base = Object.fromEntries(def.params.map((p) => [p.key, p.default]))

function copies(patch: Record<string, number>, songTime = 5, children = 2, at: (t: number) => Record<string, number> = () => ({})) {
  const values = { ...base, ...patch }
  const past = new GroupHistory(null, 0.02)
  for (let i = 0; i < 500; i++) past.push({ ...values, ...at(i * 0.02) })
  return place(
    values,
    {
      width: 1000,
      height: 2000,
      seed: 0,
      songTime,
      past,
      children: Array.from({ length: children }, (_, i) => ({ id: `ly${i}`, radius: 10, x: 0, y: 0 })),
    },
    { ramp: () => normalizeStops([{ at: 0, color: 0xff0000 }, { at: 1, color: 0x0000ff }]), text: () => '' },
  )
}

describe('layouts', () => {
  it('grid: square, centred, and the children take turns', () => {
    const list = copies({ count: 25, spread: 100 })
    expect(new Set(list.map((c) => Math.round(c.x)))).toEqual(new Set([-500, -250, 0, 250, 500]))
    expect(list[12]).toMatchObject({ x: 0, child: 0 })
    expect(list.map((c) => c.child).slice(0, 4)).toEqual([0, 1, 0, 1])
  })

  it('grid: a short last row stays centred', () => {
    const last = slots(REPARTO.rejilla, 5).slice(3)
    expect(last[0].x).toBeCloseTo(-last[1].x)
  })

  it('radial: all at the same distance', () => {
    for (const c of copies({ layout: REPARTO.radial, count: 7, spread: 60 }))
      expect(Math.hypot(c.x, c.y)).toBeCloseTo(300)
  })

  it('line: from side to side, and a single copy in the middle', () => {
    const l = copies({ layout: REPARTO.linea, count: 3, spread: 80 })
    expect(l.map((c) => Math.round(c.x))).toEqual([-400, 0, 400])
    expect(copies({ layout: REPARTO.linea, count: 1 })[0].x).toBe(0)
  })
})

describe('delay', () => {
  // The size jumps at second 4.
  const golpe = (t: number) => ({ size: t >= 4 ? 40 : 10 })

  it('the hit reaches each copy one delay later', () => {
    const l = copies({ layout: REPARTO.linea, count: 10, delay: 100 }, 4.45, 1, golpe)
    expect(l.map((c) => Math.round(c.scaleX * 100))).toEqual([40, 40, 40, 40, 40, 10, 10, 10, 10, 10])
  })

  it('without delay they all move together', () => {
    const l = copies({ layout: REPARTO.linea, count: 10, delay: 0 }, 4.45, 1, golpe)
    expect(new Set(l.map((c) => c.scaleX)).size).toBe(1)
  })
})

describe('tint', () => {
  it('leaves the layer alone at 0 and runs along the ramp at 100', () => {
    expect(copies({ mix: 0 }).every((c) => c.tint === 0xffffff)).toBe(true)
    const l = copies({ mix: 100, layout: REPARTO.linea, count: 5 })
    expect(l[0].tint).toBe(0xff0000)
    expect(l[4].tint).toBe(0x0000ff)
  })
})

it('nothing without children', () => expect(copies({}, 5, 0)).toEqual([]))
