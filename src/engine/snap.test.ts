import { describe, expect, it } from 'vitest'
import { DEFAULT_GUIDES, normalizeGuides } from '../store/guides'
import { alignMoves, distributeMoves, gridLines, snapBox, tracks } from './snap'

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })

describe('grid', () => {
  it('splits the side inside the margin, with gutters', () => {
    expect(tracks(1000, 100, 2, 20)).toEqual([[100, 490], [510, 900]])
  })
  it('draws nothing when it does not fit', () => {
    expect(tracks(100, 60, 3, 0)).toEqual([])
    expect(gridLines(100, 100, { ...DEFAULT_GUIDES(), margin: 60 })).toEqual({ x: [], y: [] })
  })
})

describe('magnet', () => {
  const targets = { x: [0, 500, 1000], y: [0, 500] }
  it('takes the centre or an edge to the nearest line, per axis', () => {
    const s = snapBox(box(446, 7, 546, 107), targets, 8)
    expect(s.x).toEqual({ delta: 4, line: 500 })
    expect(s.y).toEqual({ delta: -7, line: 0 })
  })
  it('leaves it alone beyond the threshold', () => {
    expect(snapBox(box(100, 100, 200, 200), targets, 8).x).toEqual({ delta: 0, line: null })
  })
})

describe('align and distribute', () => {
  const items = [
    { id: 'a', box: box(0, 0, 10, 10) },
    { id: 'c', box: box(90, 40, 100, 50) },
    { id: 'b', box: box(20, 10, 50, 20) },
  ]
  it('aligns to the reference', () => {
    expect(alignMoves(items, 'right', box(0, 0, 100, 100)).map((m) => m.dx)).toEqual([90, 0, 50])
    expect(alignMoves(items, 'vcenter', box(0, 0, 100, 100))[0]).toEqual({ id: 'a', dx: 0, dy: 45 })
  })
  it('leaves equal gaps, keeping the ends', () => {
    // 100 wide, 50 occupied: two gaps of 25.
    expect(distributeMoves(items, 'x')).toEqual([
      { id: 'a', dx: 0, dy: 0 },
      { id: 'b', dx: 15, dy: 0 },
      { id: 'c', dx: 0, dy: 0 },
    ])
    expect(distributeMoves(items.slice(0, 2), 'x')).toEqual([])
  })
})

describe('saved aids', () => {
  it('an old project opens with everything off', () => {
    expect(normalizeGuides(undefined)).toEqual(DEFAULT_GUIDES())
    expect(normalizeGuides({ snap: 'yes', columns: 1e9, gutter: -3 })).toMatchObject({
      snap: false,
      columns: 48,
      gutter: 0,
    })
  })
})
