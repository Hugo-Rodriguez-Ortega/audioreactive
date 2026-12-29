import { DEPTH_EFFECTS } from './defs/depth'
import type { EffectDef, ParamDef } from './types'
import { COLOR_EFFECTS } from './defs/color'
import { STYLE_EFFECTS } from './defs/style'
import { DISTORT_EFFECTS } from './defs/distort'
import { TRAIL_EFFECTS, ECHO_EFFECTS } from './defs/trail'
import { LENS_EFFECTS } from './defs/lens'
import { PATTERN_EFFECTS } from './defs/pattern'
import { BALL_EFFECTS } from './defs/balls'
import { TIME_EFFECTS } from './defs/time'
import { TIME_DISPLACE_EFFECTS } from './defs/timeDisplace'
import { CLONER_EFFECTS } from './defs/cloner'
import { SEQUENCE_EFFECTS } from './defs/sequence'
import { EMITTER_EFFECTS } from './defs/emitter'

/**
 * The effect catalogue.
 *
 * Adding an effect means writing one self-contained object in the file for its
 * category and nothing else: no engine change, no `switch` to extend, no
 * hardcoded name anywhere. That was the whole point of the refactor.
 */
export const EFFECTS: EffectDef[] = [
  ...COLOR_EFFECTS,
  ...STYLE_EFFECTS,
  ...DISTORT_EFFECTS,
  ...LENS_EFFECTS,
  ...PATTERN_EFFECTS,
  ...BALL_EFFECTS,
  ...TRAIL_EFFECTS,
  ...ECHO_EFFECTS,
  ...TIME_EFFECTS,
  ...TIME_DISPLACE_EFFECTS,
  ...DEPTH_EFFECTS,
  ...EMITTER_EFFECTS,
  ...SEQUENCE_EFFECTS,
  ...CLONER_EFFECTS,
]

export const EFFECT_MAP: Record<string, EffectDef | undefined> = Object.assign(
  // No prototype: a file asking for type "constructor" must get `undefined`.
  Object.create(null),
  Object.fromEntries(EFFECTS.map((e) => [e.type, e]),),
)

/** Effects that go in the group's own section and not in the chain. */
export const isGroupEffect = (type: string): boolean => EFFECT_MAP[type]?.kind === 'group'

/** Definition of a single param, or `undefined` if either is unknown. */
export function paramDef(type: string, key: string): ParamDef | undefined {
  return EFFECT_MAP[type]?.params.find((p) => p.key === key)
}

export type { EffectDef, ParamDef } from './types'
export { CATEGORIES, type Category } from './types'

/**
 * Stable 0..1 seed from an effect id (FNV-1a, 32 bits).
 *
 * Anything that needs randomness takes it from here. `Math.random()` would make
 * the same project render differently on every load, which both breaks
 * "export twice, get the same file" and makes visual regression tests
 * impossible.
 */
export function seedFromId(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return ((hash >>> 0) % 100000) / 100000
}
