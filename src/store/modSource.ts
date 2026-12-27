/** Where a control takes its movement from, and how to address one. */
import { DEFAULT_MODULATION, type AudioStem, isNumberParam, type LayerTransform, type NumberParam, type ParamState } from './tree'

/**
 * What a control hooks to. It is what the panel's source picker chooses: the
 * sound (with its band and its response) or one of the project's LFOs.
 */
/**
 * Where a control's signal comes from. `stem` narrows the sound down to one
 * instrument; without it, the whole mix.
 */
export type ModSource = { kind: 'audio'; stem?: AudioStem } | { kind: 'lfo'; lfoId: string }

/**
 * Wraps a tweak that only makes sense on a NUMERIC control.
 *
 * On a ramp or a text nothing is done and the control is returned untouched,
 * rather than raising an error or leaving a bulk write half done. It is not
 * tolerance for its own sake: the «all the controls on this card» shortcut and
 * the presets write over the whole card without looking at each control's type,
 * and with the discriminated union that is exactly the call that would start
 * arriving.
 */
/** Which control an action that works on all four types refers to. */
export type ParamTarget =
  | { kind: 'fx'; id: string; key: string }
  | { kind: 'tr'; channel: keyof LayerTransform }
  | { kind: 'sh'; key: string }
  | { kind: 'tx'; key: string }
  | { kind: 'gr'; key: string }

/** Each paste gets its own history key, so two pastes in a row are two ⌘Z. */

export const soloNumero =
  (fn: (p: NumberParam) => ParamState) =>
  (p: ParamState): ParamState =>
    isNumberParam(p) ? fn(p) : p

/**
 * Changes a control's source while keeping the SENSITIVITY.
 *
 * That `amount` survives the change is not a detail: it is what makes trying
 * "what if this went on the bar instead of the kick?" a single click instead of
 * tuning the range by eye all over again. What does not survive is the
 * configuration of the source being abandoned (see `Modulation` in
 * `tree.ts`).
 */
export const withSourceNum = (p: NumberParam, source: ModSource): NumberParam => {
  const ya =
    p.mod.kind === source.kind &&
    (source.kind === 'audio'
      ? p.mod.kind === 'audio' && p.mod.stem === source.stem
      : p.mod.kind === 'lfo' && p.mod.lfoId === source.lfoId)
  if (ya) return p
  const amount = p.mod.amount
  // From the mix to an instrument, or between instruments, the band and the
  // response STAY: «the kick, but only the drums» is the same 40-120 Hz as
  // before, and retuning it by eye after every switch is what would stop anyone
  // from trying.
  if (source.kind === 'audio' && p.mod.kind === 'audio') {
    const { stem: _viejo, ...resto } = p.mod
    return { ...p, mod: source.stem ? { ...resto, stem: source.stem } : resto }
  }
  return {
    ...p,
    mod:
      source.kind === 'lfo'
        ? { kind: 'lfo', amount, lfoId: source.lfoId }
        : source.stem
          ? { ...DEFAULT_MODULATION(amount), stem: source.stem }
          : DEFAULT_MODULATION(amount),
  }
}

/**
 * The same on any control. One that is not a number has no source to change and
 * is returned untouched, rather than raising an error: the «all the controls on
 * this card» shortcut writes to all of them at once and has no business knowing
 * what type each one is.
 */
export const withSource = (p: ParamState, source: ModSource): ParamState =>
  isNumberParam(p) ? withSourceNum(p, source) : p
