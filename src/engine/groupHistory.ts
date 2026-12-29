/**
 * What a group effect needs to know about the past.
 *
 * A particle's position depends on when it was born and on everything the speed
 * did since. Counted live, that would be accumulated history: a scrub would have
 * no answer and the export would not match the preview. So the controls are
 * sampled over the whole song once, and the instant T reads them from here.
 *
 * It is fed sample by sample because live input has no song to go over
 * beforehand: there, the engine pushes each step as it happens and everything
 * else stays the same.
 *
 * PURE on purpose, like `shaping.ts`: no PixiJS and no store.
 */

import type { GroupEventRule, GroupPast } from '../effects/types'

/** Steps per second of a live history (the song's uses the time maps' own). */
export const LIVE_HISTORY_RATE = 50

/** A control crossing it upwards is one `'rise'` event. */
export const RISE_LEVEL = 0.5

/** How many of a sorted list of instants are at or before `t`. */
export function countAt(events: ArrayLike<number>, t: number): number {
  let lo = 0
  let hi = events.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (events[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

export class GroupHistory implements GroupPast {
  /** The events' instants, in order. An event's index never changes. */
  readonly events: number[] = []
  private samples = new Map<string, number[]>()
  private sums = new Map<string, number[]>()
  private steps = 0
  private emitted = 0
  private readonly source: { param: string; rule: GroupEventRule } | null
  private readonly dt: number
  private readonly start: number
  private readonly lead: number

  /**
   * `lead` is how many seconds before the start an `'integral'` effect was
   * already running, at its first value: at second 0 the stream is on stage
   * instead of an empty frame.
   */
  constructor(
    events: { param: string; rule: GroupEventRule } | null,
    dt: number,
    lead = 0,
    start = 0,
  ) {
    this.source = events
    this.dt = dt
    this.lead = lead
    this.start = start
  }

  /** The instant of the last sample; before the first one, a step short of the start. */
  get end(): number {
    return this.start + (this.steps - 1) * this.dt
  }

  /** The next step's values. The first call decides which controls are kept. */
  push(values: Readonly<Record<string, number>>) {
    const i = this.steps++
    const { param, rule } = this.source ?? { param: '', rule: null }
    const t = this.start + i * this.dt
    if (i === 0) {
      for (const key of Object.keys(values)) {
        this.samples.set(key, [values[key]])
        this.sums.set(key, [0])
      }
      if (rule === 'integral' && values[param] > 0) {
        for (let k = Math.floor(this.lead * values[param]); k >= 0; k--) {
          this.events.push(t - k / values[param])
        }
      }
      return
    }
    for (const [key, list] of this.samples) {
      const sum = this.sums.get(key)!
      // By trapezoid, for the same reason as `buildTimeMap`.
      sum.push(sum[i - 1] + ((list[i - 1] + values[key]) / 2) * this.dt)
      list.push(values[key])
    }
    if (!rule) return
    if (rule === 'rise') {
      const before = this.samples.get(param)![i - 1]
      if (before < RISE_LEVEL && values[param] >= RISE_LEVEL) this.events.push(t)
      return
    }
    // One event each time the integral reaches the next whole number, placed
    // inside the step so a fast stream does not come out in clumps.
    const sum = this.sums.get(param)!
    while (sum[i] >= this.emitted + 1) {
      this.emitted++
      const part = (this.emitted - sum[i - 1]) / (sum[i] - sum[i - 1])
      this.events.push(t - (1 - part) * this.dt)
    }
  }

  at(key: string, t: number): number {
    return this.read(this.samples.get(key), t)
  }

  integral(key: string, t: number): number {
    const sum = this.sums.get(key)
    if (!sum) return 0
    // Outside the samples it carries on at the value of that end.
    if (t < this.start) return (t - this.start) * this.at(key, t)
    if (t > this.end) return sum[sum.length - 1] + (t - this.end) * this.at(key, t)
    return this.read(sum, t)
  }

  private read(list: number[] | undefined, t: number): number {
    if (!list?.length) return 0
    const x = Math.max(0, Math.min(list.length - 1, (t - this.start) / this.dt))
    const i = Math.floor(x)
    const a = list[i]
    return i + 1 < list.length ? a + (list[i + 1] - a) * (x - i) : a
  }
}
