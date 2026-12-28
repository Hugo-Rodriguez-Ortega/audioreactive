import { describe, expect, it } from 'vitest'
import { defaultParamState } from '../types'
import { SEQUENCE_EFFECTS } from './sequence'

const modOf = (st: ReturnType<typeof defaultParamState>) =>
  st.kind === 'number' && st.mod.kind === 'audio' ? st.mod : null

describe('sequence effect', () => {
  const [graves, agudos] = SEQUENCE_EFFECTS

  it('is a group effect with the trigger, the count and the order', () => {
    expect(graves.kind).toBe('sequence')
    expect(graves.category).toBe('Grupo')
    expect(graves.params.map((p) => p.key)).toEqual(['trigger', 'every', 'order'])
  })

  it('born on the kick in hit mode, and on the treble in the other entry', () => {
    const trigger = graves.params[0]
    const mod = defaultParamState(trigger)
    expect(modOf(mod)?.band).toEqual({ low: 20, high: 150 })
    expect(modOf(mod)?.shape.mode).toBe('trigger')
    const otro = defaultParamState(agudos.params[0])
    expect(modOf(otro)?.band.low).toBe(4000)
  })

  it('an old project completing the knob keeps it still', () => {
    const mod = defaultParamState(graves.params[0], true)
    expect(modOf(mod)?.amount).toBe(0)
  })
})
