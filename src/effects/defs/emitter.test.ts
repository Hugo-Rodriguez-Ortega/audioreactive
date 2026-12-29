import { describe, expect, it } from 'vitest'
import { GroupHistory } from '../../engine/groupHistory'
import { fitGroupEffects, defaultParamState, type GroupCopy } from '../types'
import { EMITTER_EFFECTS, FORMA, azar, elegirHijo } from './emitter'

const def = EMITTER_EFFECTS[0]
if (def.kind !== 'group') throw new Error('the emitter is a group effect')

const W = 1080
const H = 1920
const base = {
  ...Object.fromEntries(def.params.map((p) => [p.key, p.default])),
  // Of its own: the paths do not depend on what it is born with.
  ...{ rate: 8, life: 6, size: 20, speed: 35, spin: 40 },
}

function particles(
  patch: Record<string, number>,
  songTime: number,
  extra: { weights?: string; children?: number; seed?: number; valuesAt?: (i: number) => Record<string, number> } = {},
): GroupCopy[] {
  const values = { ...base, ...patch }
  const past = new GroupHistory(def.kind === 'group' && def.events ? def.events : null, 0.02, 12)
  for (let i = 0; i < 1000; i++) past.push({ ...values, ...extra.valuesAt?.(i) })
  return def.kind === 'group'
    ? def.place(
        values,
        {
          width: W,
          height: H,
          seed: extra.seed ?? 0.4,
          songTime,
          past,
          children: Array.from({ length: extra.children ?? 1 }, (_, i) => ({ id: `ly${i}`, radius: 100, x: 0, y: 0 })),
        },
        { ramp: () => [], text: () => extra.weights ?? '' },
      )
    : []
}

/** Follows the newest particle at `t` (born at `t`) by its fixed random numbers. */
const oldest = (list: GroupCopy[]) => list[0]

describe('trajectories', () => {
  it('point: from the centre, in every direction, further with age', () => {
    const list = particles({ rate: 100, life: 3 }, 8)
    const d = list.map((p) => Math.hypot(p.x, p.y))
    // Newest last.
    expect(d[d.length - 1]).toBeLessThan(10)
    expect(d[0]).toBeGreaterThan(500)
    const cuadrantes = new Set(list.map((p) => `${p.x > 0}${p.y > 0}`))
    expect(cuadrantes.size).toBe(4)
  })

  it('point with no spread: a jet towards its direction', () => {
    for (const p of particles({ spread: 0, direction: 90, rate: 30 }, 8)) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(Math.abs(p.y)).toBeLessThan(1e-6)
    }
  })

  it('top to bottom: enters above the edge and leaves below', () => {
    const list = particles({ shape: FORMA.bajar, rate: 60, life: 8 }, 10)
    expect(list[list.length - 1].y).toBeLessThan(-H / 2)
    expect(oldest(list).y).toBeGreaterThan(H / 2)
    expect(list.every((p) => Math.abs(p.x) <= W / 2 + 1)).toBe(true)
  })

  it('bottom to top is its mirror image', () => {
    const baja = particles({ shape: FORMA.bajar }, 6)
    const sube = particles({ shape: FORMA.subir }, 6)
    expect(sube).toHaveLength(baja.length)
    sube.forEach((p, i) => expect(p.y).toBeCloseTo(-baja[i].y, 5))
  })

  it('confetti: goes up, and gravity brings it down', () => {
    const list = particles({ shape: FORMA.confeti, rate: 100, life: 4 }, 8)
    expect(Math.min(...list.map((p) => p.y))).toBeLessThan(-200)
    expect(oldest(list).y).toBeGreaterThan(H / 4)
    const sin = particles({ shape: FORMA.confeti, rate: 100, life: 4, gravity: 0 }, 8)
    expect(oldest(sin).y).toBeLessThan(0)
  })
})

describe('reacting without jumping', () => {
  it('a hit in the speed does not teleport anything', () => {
    const golpe = { valuesAt: (i: number) => ({ speed: i >= 300 && i < 310 ? 300 : 35 }) }
    const antes = particles({ rate: 20 }, 6, golpe)
    const despues = particles({ rate: 20 }, 6.02, golpe)
    // Neither is there one born or dead in between, so they line up.
    expect(despues).toHaveLength(antes.length)
    for (const [i, p] of antes.entries())
      expect(Math.hypot(p.x - despues[i].x, p.y - despues[i].y)).toBeLessThan(110)
  })

  it('size is the current one, shared by all', () => {
    const a = particles({ size: 20 }, 6)
    const b = particles({ size: 40 }, 6)
    a.forEach((p, i) => expect(b[i].scaleY).toBeCloseTo(p.scaleY * 2))
  })
})

describe('sharing out', () => {
  const cuenta = (weights: string) => {
    const n = [0, 0, 0]
    for (const p of particles({ rate: 200, life: 10 }, 15, { children: 3, weights })) n[p.child]++
    return n.map((v) => v / (n[0] + n[1] + n[2]))
  }

  it('evenly by default', () => {
    for (const parte of cuenta('')) expect(parte).toBeCloseTo(1 / 3, 1)
  })

  it('by weight, and never one that weighs 0', () => {
    const [a, b, c] = cuenta('{"ly0":3,"ly1":0,"ly2":1}')
    expect(a).toBeCloseTo(0.75, 1)
    expect(b).toBe(0)
    expect(c).toBeCloseTo(0.25, 1)
  })

  it('nothing with every weight at 0 or no children; a broken text is ignored', () => {
    expect(particles({}, 5, { weights: '{"ly0":0}' })).toEqual([])
    expect(particles({}, 5, { children: 0 })).toEqual([])
    expect(particles({}, 5, { weights: 'x' }).length).toBeGreaterThan(0)
  })

  it('elegirHijo covers both ends', () => {
    expect(elegirHijo([0, 1, 1, 0], 0)).toBe(1)
    expect(elegirHijo([0, 1, 1, 0], 0.999999)).toBe(2)
    expect(elegirHijo([0, 0], 0.5)).toBe(-1)
  })
})

describe('determinism', () => {
  it('same seed, same picture; another seed, another one', () => {
    expect(particles({}, 7)).toEqual(particles({}, 7))
    expect(particles({}, 7, { seed: 0.9 })).not.toEqual(particles({}, 7))
  })

  it('azar is spread over 0..1 and its uses are independent', () => {
    const v = Array.from({ length: 4000 }, (_, i) => azar(0.4, i, 0))
    const w = Array.from({ length: 4000 }, (_, i) => azar(0.4, i, 1))
    const media = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
    expect(media(v)).toBeCloseTo(0.5, 1)
    expect(Math.min(...v)).toBeLessThan(0.01)
    expect(Math.max(...v)).toBeGreaterThan(0.99)
    const cov = media(v.map((x, i) => (x - 0.5) * (w[i] - 0.5)))
    expect(Math.abs(cov)).toBeLessThan(0.006)
  })
})

describe('contract', () => {
  it('every control the past needs exists', () => {
    const keys = def.params.map((p) => p.key)
    if (def.kind === 'group') for (const k of [def.events!.param, ...def.past]) expect(keys).toContain(k)
  })

  it('what shows a hit is born on the kick', () => {
    for (const key of ['rate', 'size', 'speed', 'spin']) {
      const { mod } = defaultParamState(def.params.find((p) => p.key === key)!) as { mod: { amount: number; shape: { mode: string } } }
      expect(mod.shape.mode).toBe('trigger')
      expect(mod.amount).toBeGreaterThan(0)
    }
  })

  it('one per group, the first; none on a layer', () => {
    const esGrupo = (type: string) => type !== 'blur'
    const cadena = [{ type: 'blur' }, { type: 'emitter' }, { type: 'cloner' }]
    expect(fitGroupEffects(cadena, true, esGrupo)).toEqual([{ type: 'blur' }, { type: 'emitter' }])
    expect(fitGroupEffects(cadena, false, esGrupo)).toEqual([{ type: 'blur' }])
    const limpia = [{ type: 'blur' }]
    expect(fitGroupEffects(limpia, true, esGrupo)).toBe(limpia)
  })
})
