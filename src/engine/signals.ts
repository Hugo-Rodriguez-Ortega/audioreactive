import { audioEngine, energyOf } from './audio'
import { fluxOf } from './bands'
import { isNumberParam } from '../store/tree'
import {
  isGroup,
  type AudioModulation,
  type LayerNode,
  type Lfo,
  type Modulation,
  type Shape,
  type Tempo,
} from '../store/useStore'
import { findLfo, lfoSignal } from './lfo'
import { TRANSFORM_PARAMS } from '../store/transform'
import { STEM_FPS, STEM_RATE, stemFrames } from './stemFrames'
import { effectLevels, effectRaw, gradientOwner, shapeOwner, signalKey, textOwner } from './levels'
import {
  decayStep,
  envelopeStep,
  isOnset,
  shapeOutput,
  slowAverageStep,
} from './shaping'

/** The engine's clocks and modulators, read at the moment of use. */
export interface SignalClock {
  t: () => number
  songTime: () => number
  stemClock: () => number | null
  tempo: () => Tempo
  lfos: () => readonly Lfo[]
}

/** What moves each control: the sound's envelope or an LFO. */
export class Signals {
  // Each effect's envelope (smoothed value), between frames.
  private envelopes = new Map<string, number>()
  // For beat mode only: the slow average to compare against, and the instant of
  // the last trigger (so it does not fire a hundred times on the same kick).
  private slowAverages = new Map<string, number>()
  private lastOnsets = new Map<string, number>()
  private clock: SignalClock

  constructor(clock: SignalClock) {
    this.clock = clock
  }

  /** Every per-control state, for releasing what no longer exists. */
  get states(): Map<string, number>[] {
    return [this.envelopes, this.slowAverages, this.lastOnsets]
  }

  clear() {
    for (const state of this.states) state.clear()
  }

  /** Advances ALL the controls' envelopes by one step (for the preview). */
  warm(nodes: LayerNode[], dt: number) {
    for (const node of nodes) {
      // The placement reacts to the audio too: without warming up, releasing
      // the playhead while paused would make the layer jump into place with a
      // jerk. Only the SOUND's signal has an envelope to warm up. The LFO's
      // carries no state — it is computed in full from song time — so it lands
      // in place without ever passing through here.
      for (const { key } of TRANSFORM_PARAMS) {
        const state = node.transform[key]
        if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
          this.shapedSignal(signalKey(`tr:${node.id}`, key), state.mod, dt)
        }
      }
      for (const fx of node.effects) {
        if (!fx.enabled) continue
        for (const [key, state] of Object.entries(fx.params)) {
          // Controls that are not numbers are not modulated, so they have no
          // signal to warm up.
          if (!isNumberParam(state)) continue
          if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
            this.shapedSignal(signalKey(fx.id, key), state.mod, dt)
          }
        }
      }
      if (isGroup(node)) {
        this.warm(node.children, dt)
        continue
      }
      // What the layer itself is made of reacts too.
      for (const [owner, own] of [
        [shapeOwner(node.id), node.shape],
        [textOwner(node.id), node.text],
        [gradientOwner(node.id), node.gradient],
      ] as const) {
        for (const [key, state] of Object.entries(own?.params ?? {})) {
          if (isNumberParam(state) && state.mod.kind === 'audio' && state.mod.amount !== 0) {
            this.shapedSignal(signalKey(owner, key), state.mod, dt)
          }
        }
      }
    }
  }

  /**
   * ONE control's signal, wherever it comes from. It is the only place where
   * the engine decides what moves a param.
   *
   * The two sources behave very differently with playback stopped, and both are
   * correct:
   *
   *  - The SOUND's is frozen by hand at its last value. The analyser only hears
   *    what is playing now, so while paused it would fall to zero and everything
   *    would return to its base: the frame you see would stop being the one you
   *    would export.
   *  - The LFO's does not need freezing: it is a function of song time, which
   *    does not advance while paused. And since it does change when dragging the
   *    playhead, scrubbing repositions the movement where it belongs, for
   *    free.
   */
  signalOf(key: string, mod: Modulation, dt: number, frozen: boolean): number {
    if (mod.amount === 0) return 0

    if (mod.kind === 'lfo') {
      const lfo = findLfo(this.clock.lfos(), mod.lfoId)
      // Hooked to a deleted LFO: still, and breaking nothing. The setting stays
      // in the document in case the user reassigns it.
      if (!lfo) return 0
      const signal = lfoSignal(lfo, this.clock.tempo(), this.clock.songTime())
      effectLevels.set(key, signal)
      return signal
    }

    return frozen ? (effectLevels.get(key) ?? 0) : this.shapedSignal(key, mod, dt)
  }

  /**
   * ONE control's shaped signal: its band's energy → gain → envelope with
   * attack/decay → threshold → curve. The result (0..1) is what multiplies the
   * sensitivity, and it is published for the card's meter.
   *
   * `key` identifies the effect+param pair: each control carries its own
   * envelope, because each can follow a different band.
   */
  private shapedSignal(key: string, mod: AudioModulation, dtSeconds: number): number {
    const { shape } = mod
    const { energia, flujo } = this.bandSignal(mod)
    // The gain makes up for however quiet or compressed the track is; it
    // saturates at 1 so the rest of the chain keeps working in 0..1.
    const raw = Math.min(1, energia * shape.gain)
    effectRaw.set(key, raw)
    const previous = this.envelopes.get(key) ?? 0

    const level =
      shape.mode === 'trigger'
        ? // Beat mode does NOT look at the energy but at the spectral flux: how
          // much energy APPEARS against the previous instant. Plain energy
          // confuses a beat with a sustained loud passage.
          this.triggerLevel(key, shape, flujo(), previous, dtSeconds)
        : envelopeStep(raw, previous, shape.attack, shape.release, dtSeconds)
    this.envelopes.set(key, level)

    const signal = shapeOutput(level, shape.mode, shape.threshold, shape.curve)
    effectLevels.set(key, signal)
    return signal
  }

  /**
   * What a sound control hears: its band's energy, and a way to ask for the
   * flux only if beat mode needs it.
   *
   * The whole mix comes from the analyser (or the spectrum the export imposes
   * on it). A STEM comes from its precomputed table, read at the song instant
   * being drawn — `stemClock` while the paused scrub warms the envelopes up,
   * `songTime` otherwise — so preview, scrub and export read the same numbers.
   * While the table is still being built the control stays still; with a live
   * input there is no song to separate, so it stays still too.
   */
  private bandSignal(mod: AudioModulation): { energia: number; flujo: () => number } {
    const { low, high } = mod.band
    if (!mod.stem) {
      return { energia: audioEngine.getEnergy(low, high), flujo: () => audioEngine.getFlux(low, high) }
    }
    if (audioEngine.liveActive) return { energia: 0, flujo: () => 0 }
    const t = this.clock.stemClock() ?? this.clock.songTime()
    const stem = mod.stem
    const fila = stemFrames.fila(stem, t)
    if (!fila) return { energia: 0, flujo: () => 0 }
    return {
      energia: energyOf(fila, STEM_RATE, low, high),
      flujo: () => {
        const prev = stemFrames.fila(stem, t - 1 / STEM_FPS)
        return prev && prev !== fila ? fluxOf(fila, prev, STEM_RATE, low, high) : 0
      },
    }
  }

  /**
   * Beat mode: it fires to 1 when the energy JUMPS above its own recent
   * average, and falls with the "decay" time.
   *
   * Only the STATE lives here (the slow average and the instant of the last
   * trigger); the criteria are in `shaping.ts`, where they can be checked with
   * no browser.
   */
  private triggerLevel(
    key: string,
    shape: Shape,
    flux: number,
    previous: number,
    dt: number,
  ): number {
    const slow = this.slowAverages.get(key) ?? flux
    this.slowAverages.set(key, slowAverageStep(slow, flux, dt))

    const sinceLast = this.clock.t() - (this.lastOnsets.get(key) ?? -1)
    if (isOnset(flux, slow, shape.threshold, sinceLast)) {
      this.lastOnsets.set(key, this.clock.t())
      return 1
    }
    return decayStep(previous, shape.release, dt)
  }
}
