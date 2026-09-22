import { describe, expect, it } from 'vitest'
import {
  MAX_SVGS,
  decodeSvgList,
  encodeSvgList,
  svgLength,
  svgListSignature,
  viewBoxFor,
} from './svgStamp'

/**
 * The SVGs of «Bolas», with no browser. The list lives inside a text knob, so
 * whatever is in it — a project from before, a hand-edited `.arproj` — must
 * read as a list and never throw.
 */
describe('svg list in the knob', () => {
  it('round-trips', () => {
    const l = ['<svg a/>', '<svg b/>']
    expect(decodeSvgList(encodeSvgList(l))).toEqual(l)
  })

  it('an empty list is an empty string, and back', () => {
    expect(encodeSvgList([])).toBe('')
    expect(decodeSvgList('')).toEqual([])
  })

  it('garbage reads as an empty list', () => {
    expect(decodeSvgList('no es json')).toEqual([])
    expect(decodeSvgList('{"a":1}')).toEqual([])
    expect(decodeSvgList('[1, null, "", "<svg/>"]')).toEqual(['<svg/>'])
  })

  it('caps the count', () => {
    const muchos = Array.from({ length: MAX_SVGS + 5 }, (_, i) => `<svg ${i}/>`)
    expect(decodeSvgList(JSON.stringify(muchos))).toHaveLength(MAX_SVGS)
    expect(decodeSvgList(encodeSvgList(muchos))).toHaveLength(MAX_SVGS)
  })
})

describe('viewBox', () => {
  it('keeps a valid one', () => {
    expect(viewBoxFor('0 0 24 24', '100', '50')).toBe('0 0 24 24')
    expect(viewBoxFor('0,0,24,24', null, null)).toBe('0,0,24,24')
  })

  it('derives it from width and height, with units', () => {
    expect(viewBoxFor(null, '40', '20px')).toBe('0 0 40 20')
    expect(viewBoxFor('', '1in', '96')).toBe('0 0 96 96')
  })

  it('falls back to 100 × 100 when there is nothing usable', () => {
    expect(viewBoxFor(null, '100%', null)).toBe('0 0 100 100')
    expect(svgLength('50%')).toBeNull()
    expect(svgLength('0')).toBeNull()
  })
})

describe('signature', () => {
  it('is stable and tells lists apart', () => {
    const a = ['<svg a/>']
    expect(svgListSignature(a)).toBe(svgListSignature(['<svg a/>']))
    expect(svgListSignature(a)).not.toBe(svgListSignature(['<svg b/>']))
    // The same text split differently is a different list.
    expect(svgListSignature(['ab', 'c'])).not.toBe(svgListSignature(['a', 'bc']))
    expect(svgListSignature(['<svg a/>', '<svg b/>'])).not.toBe(
      svgListSignature(['<svg b/>', '<svg a/>']),
    )
  })
})
