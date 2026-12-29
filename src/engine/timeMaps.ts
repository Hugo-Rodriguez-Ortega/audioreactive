import { audioEngine, energyOf } from './audio'
import { fluxOf } from './bands'
import { isNumberParam, type Tempo } from '../store/tree'
import {
  useStore,
  isGroup,
  type EffectInstance,
  type LayerNode,
} from '../store/useStore'
import { findLfo, lfoSignal } from './lfo'
import { isRandomizable, randomSignal, withRandom } from './randomizer'
import { baseAt } from '../store/keyframes'
import { buildTimeMap, mapLookup, shapedCurve } from './timeMap'
import { EFFECT_MAP } from '../effects/registry'
import {
  IDENTITY_TIME,
  type GroupEffectDef,
  type ParamDef,
} from '../effects/types'
import { GroupHistory } from './groupHistory'
import { spectrogramClient } from './spectrogramClient'
import { STEM_FPS, STEM_RATE, filaEn, stemFrames } from './stemFrames'
import {
  modulate,
} from './shaping'

/**
 * The videos' time map resolution, in steps per second.
 *
 * At 50, a 4-minute track's spectrogram is ~12,000 FFTs (a couple of seconds, in
 * chunks); at 100 it would be twice that to gain a precision an envelope with a
 * 20 ms attack does not have. The table interpolates between steps.
 */
const TIME_MAP_RATE = 50

/**
 * ONE node's time map, for nodes with speed effects.
 *
 * `table` is the accumulated integral of the speed (see `timeMap.ts`). The
 * PREVIOUS table is kept while the new one is computed: jumping to the identity
 * during the recomputation would make the video lurch every time a slider is
 * touched.
 */
interface TimeMapState {
  key: string
  rate: number
  table: Float64Array | null
  promise: Promise<void> | null
}

/** The time maps of every node with speed effects. */
export class TimeMaps {
  private maps = new Map<string, TimeMapState>()
  /** The same for each group effect's controls, keyed by the effect's id. */
  private histories = new Map<
    string,
    { key: string; history: GroupHistory; promise: Promise<void> | null }
  >()
  /**
   * The offline spectrogram, cached for the time maps.
   *
   * Rebuilding it costs seconds; rebuilding a map from it costs nothing. With
   * the cache, dragging the effect's slider recomputes only the envelope and the
   * integral, not the twelve thousand FFTs.
   */
  private specCache: {
    key: string
    promise: Promise<{ rows: Uint8Array[]; sampleRate: number }>
  } | null = null

  /**
   * Keeps every video-with-speed-effects' time map up to date.
   *
   * The key sums up EVERYTHING that changes the integral: the time effects with
   * their controls, the beat, the REFERENCED LFOs (only those: touching an LFO
   * that is not used here must rebuild nothing), the loaded track and its
   * duration. If the key does not change, nothing happens — this runs on every
   * store change.
   *
   * While it recomputes, the previous table is kept: jumping to natural speed
   * during the computation would make the video lurch with every touch of a
   * slider.
   */
  sync(nodes: LayerNode[]) {
    const { tempo, lfos, duration } = useStore.getState()
    const audioUrl = audioEngine.sourceUrl ?? ''
    const vivos = new Set<string>()
    const historiasVivas = new Set<string>()

    const walk = (list: LayerNode[]) => {
      for (const node of list) {
        if (isGroup(node)) {
          // A speed effect on a group does nothing: the group has no video of
          // its own. The panel already says so.
          this.syncHistory(node, historiasVivas)
          walk(node.children)
          continue
        }
        if (node.mediaType !== 'video') continue
        const activos = node.effects.filter(
          (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'time',
        )
        if (activos.length === 0) continue
        vivos.add(node.id)

        const usados = new Set(
          activos.flatMap((e) =>
            Object.values(e.params)
              .filter((p) => isNumberParam(p) && p.mod.kind === 'lfo')
              .map((p) => (isNumberParam(p) && p.mod.kind === 'lfo' ? p.mod.lfoId : '')),
          ),
        )
        const key = JSON.stringify([
          // With a randomizer, it and the effect's id go in too: the id is the
          // randomness's seed, so two identical effects do not give the same
          // map.
          activos.map((e) => ({ t: e.type, p: e.params, r: e.random, i: e.random ? e.id : null })),
          tempo,
          lfos.filter((l) => usados.has(l.id)),
          audioUrl,
          Math.round(duration * 100),
          TIME_MAP_RATE,
          // Same reason as in `spectrogramFor`: the map was built over rows
          // carrying a specific correction.
          audioEngine.autoGainDb.toFixed(2),
        ])

        const previo = this.maps.get(node.id)
        if (previo?.key === key) continue

        const state: TimeMapState = {
          key,
          rate: TIME_MAP_RATE,
          table: previo?.table ?? null,
          promise: null,
        }
        state.promise = this.computeTimeMap(activos)
          .then((table) => {
            // If a newer key arrived while it was computing, this result
            // describes nothing any more: it is thrown away without touching the
            // state.
            if (this.maps.get(node.id) !== state) return
            state.table = table
            state.promise = null
          })
          .catch((error) => {
            console.error('No se pudo calcular el mapa de tiempo:', error)
            if (this.maps.get(node.id) === state) state.promise = null
          })
        this.maps.set(node.id, state)
      }
    }
    walk(nodes)

    // Out go the maps of nodes that no longer need them.
    for (const id of [...this.maps.keys()]) {
      if (!vivos.has(id)) this.maps.delete(id)
    }
    for (const id of [...this.histories.keys()]) {
      if (!historiasVivas.has(id)) this.histories.delete(id)
    }
  }

  /**
   * Keeps the history of a group's effect up to date (see `groupHistory.ts`).
   *
   * Only the controls it reads from the past count: size or opacity are read
   * live, so dragging them rebuilds nothing.
   */
  private syncHistory(grupo: LayerNode, vivas: Set<string>) {
    const fx = grupo.effects.find((e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'group')
    const def = fx && EFFECT_MAP[fx.type]
    if (!fx || def?.kind !== 'group') return
    vivas.add(fx.id)

    const { tempo, lfos, duration } = useStore.getState()
    const usados = def.params.filter((p) => p.key === def.events?.param || def.past.includes(p.key))
    const mandos = Object.fromEntries(usados.map((p) => [p.key, fx.params[p.key]]))
    const recortado: EffectInstance = { ...fx, params: mandos }
    const key = JSON.stringify([
      fx.type,
      mandos,
      fx.random,
      tempo,
      lfos.filter((l) =>
        Object.values(mandos).some(
          (p) => p && isNumberParam(p) && p.mod.kind === 'lfo' && p.mod.lfoId === l.id,
        ),
      ),
      audioEngine.sourceUrl ?? '',
      Math.round(duration * 100),
      audioEngine.autoGainDb.toFixed(2),
    ])
    const previo = this.histories.get(fx.id)
    if (previo?.key === key) return

    const seconds = duration > 0 ? duration + 1 : 600
    const steps = Math.max(2, Math.round(seconds * TIME_MAP_RATE))
    const dt = 1 / TIME_MAP_RATE
    const state = {
      key,
      // Until the sound is analysed (seconds, the first time) the controls are
      // at their base: better than an empty group.
      history: previo?.history ?? this.buildHistory(recortado, def, usados, steps, dt, new Map()),
      promise: null as Promise<void> | null,
    }
    state.promise = this.signalsFor([recortado], steps, dt, seconds)
      .then((señales) => {
        if (this.histories.get(fx.id) !== state) return
        state.history = this.buildHistory(recortado, def, usados, steps, dt, señales)
        state.promise = null
      })
      .catch((error) => {
        console.error('No se pudo calcular el efecto de grupo:', error)
        if (this.histories.get(fx.id) === state) state.promise = null
      })
    this.histories.set(fx.id, state)
  }

  private buildHistory(
    fx: EffectInstance,
    def: GroupEffectDef,
    params: readonly ParamDef[],
    steps: number,
    dt: number,
    señales: Map<string, Float32Array | null>,
  ): GroupHistory {
    const { tempo } = useStore.getState()
    const history = new GroupHistory(def.events ?? null, dt, def.lead)
    for (let i = 0; i < steps; i++) history.push(this.valuesAt(fx, params, i, dt, señales, tempo))
    return history
  }

  /** The history of a group's effect, or nothing if the engine has not seen it yet. */
  historyOf(effectId: string): GroupHistory | undefined {
    return this.histories.get(effectId)?.history
  }

  /**
   * Builds the table: the integral of the speed over the whole song.
   *
   * Each control contributes its signal step by step — analytically if it comes
   * from an LFO, measured over the spectrogram if it comes from the sound — and
   * at each step the effect is evaluated EXACTLY as `animate` would, with
   * `modulate` and `applyTime`. That is what guarantees the table and the live
   * run tell the same story.
   */
  private async computeTimeMap(efectos: EffectInstance[]): Promise<Float64Array> {
    const { tempo, duration } = useStore.getState()
    const rate = TIME_MAP_RATE
    // With no audio there is no clock advancing, but the offline render can ask
    // for any instant: 10 minutes of table cover any reasonable use.
    const seconds = duration > 0 ? duration + 1 : 600
    const steps = Math.max(2, Math.round(seconds * rate))
    const dt = 1 / rate
    const señales = await this.signalsFor(efectos, steps, dt, seconds)

    // The speed at each step: every effect evaluated as `animate` would.
    const speedAt = (i: number): number => {
      const delta = IDENTITY_TIME()
      for (const fx of efectos) {
        const def = EFFECT_MAP[fx.type]
        if (def?.kind !== 'time') continue
        const values = this.valuesAt(fx, def.params, i, dt, señales, tempo)
        def.applyTime(values, delta)
      }
      return Math.max(1 / 16, Math.min(16, delta.speed))
    }

    return buildTimeMap(speedAt, steps, rate)
  }

  /**
   * One effect's already modulated numeric values at step `i`, with the same
   * maths as `animate` (`modulate`, keyframes, randomiser).
   */
  private valuesAt(
    fx: EffectInstance,
    params: readonly ParamDef[],
    i: number,
    dt: number,
    señales: Map<string, Float32Array | null>,
    tempo: Tempo,
  ): Record<string, number> {
    const values: Record<string, number> = {}
    for (const p of params) {
      const state = fx.params[p.key]
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const curva = señales.get(`${fx.id}:${p.key}`)
      const señal = curva ? curva[Math.min(i, curva.length - 1)] : 0
      // With keyframes, the base is also read at THIS step's instant.
      values[p.key] = modulate(baseAt(state, i * dt), señal, state.mod.amount, p.min, p.max)
      // The randomizer moves «Velocidad» too: the map has to see it or the
      // exported video's position would not be the preview's.
      const azar = fx.random
      if (azar && azar.amount !== 0 && isRandomizable(p)) {
        const r = randomSignal(fx.id, p.key, azar, tempo, i * dt)
        values[p.key] = withRandom(values[p.key], r, azar.amount, p.min, p.max)
      }
    }
    return values
  }

  /**
   * Every signal the given effects' controls need, step by step over `steps`
   * instants: LFOs analytically, instruments and the mix measured on the
   * spectrogram, then the same shaping as the live path.
   */
  private async signalsFor(
    efectos: EffectInstance[],
    steps: number,
    dt: number,
    seconds: number,
  ): Promise<Map<string, Float32Array | null>> {
    const { tempo, lfos } = useStore.getState()
    const rate = TIME_MAP_RATE
    // Is the spectrogram needed? Only if some control hangs from the sound.
    const necesitaAudio = efectos.some((e) =>
      Object.values(e.params).some(
        (p) => isNumberParam(p) && p.mod.kind === 'audio' && p.mod.amount !== 0 && !p.mod.stem,
      ),
    )
    const spec =
      necesitaAudio && audioEngine.sourceUrl
        ? await this.spectrogramFor(audioEngine.sourceUrl, seconds, rate)
        : null

    // Each control's signal, precomputed step by step.
    const señales = new Map<string, Float32Array | null>()
    for (const fx of efectos) {
      const def = EFFECT_MAP[fx.type]
      if (!def) continue
      for (const p of def.params) {
        const state = fx.params[p.key]
        // A control that is not a number has no signal: it is not modulated.
        const mod = state && isNumberParam(state) ? state.mod : null
        if (!mod || mod.amount === 0) {
          señales.set(`${fx.id}:${p.key}`, null)
          continue
        }
        if (mod.kind === 'lfo') {
          const lfo = findLfo(lfos, mod.lfoId)
          if (!lfo) {
            señales.set(`${fx.id}:${p.key}`, null)
            continue
          }
          const curva = new Float32Array(steps)
          for (let i = 0; i < steps; i++) curva[i] = lfoSignal(lfo, tempo, i * dt)
          señales.set(`${fx.id}:${p.key}`, curva)
        } else if (mod.stem) {
          // One instrument: its table, read at each step's instant. Nothing
          // else changes — the same shaping over the same kind of rows.
          const filas = await stemFrames.tabla(mod.stem)
          if (!filas) {
            señales.set(`${fx.id}:${p.key}`, null)
            continue
          }
          const { low, high } = mod.band
          const energia = (i: number) => {
            const fila = filaEn(filas, i * dt)
            return fila ? energyOf(fila, STEM_RATE, low, high) : 0
          }
          const flujo = (i: number) => {
            const fila = filaEn(filas, i * dt)
            const prev = filaEn(filas, i * dt - 1 / STEM_FPS)
            return i < 1 || !fila || !prev || prev === fila ? 0 : fluxOf(fila, prev, STEM_RATE, low, high)
          }
          señales.set(`${fx.id}:${p.key}`, shapedCurve(energia, mod.shape, steps, dt, flujo))
        } else if (spec) {
          // The band's energy per step, with the SAME calculation as the live
          // analyser, and then the same shaping.
          const ultimo = spec.rows.length - 1
          const energia = (i: number) =>
            ultimo < 0
              ? 0
              : // The loudness correction is already applied in the rows: the
                // worker computed them with the window shifted.
                energyOf(spec.rows[Math.min(i, ultimo)], spec.sampleRate, mod.band.low, mod.band.high)
          // And the flux, which is what fires beat mode: the rise against the
          // previous row. Without this, a control in beat mode driving a video's
          // speed would never fire in the export while it did in the preview —
          // the divergence this project does not allow.
          const flujo = (i: number) =>
            ultimo < 1 || i < 1
              ? 0
              : fluxOf(
                  spec.rows[Math.min(i, ultimo)],
                  spec.rows[Math.min(i - 1, ultimo)],
                  spec.sampleRate,
                  mod.band.low,
                  mod.band.high,
                )
          señales.set(`${fx.id}:${p.key}`, shapedCurve(energia, mod.shape, steps, dt, flujo))
        } else {
          // It hangs from the sound but there is no audio loaded: signal 0, control still.
          señales.set(`${fx.id}:${p.key}`, null)
        }
      }
    }

    return señales
  }

  /**
   * The offline spectrogram for the time maps, cached.
   *
   * This used to come in 15 s chunks with half a second of PRE-ROLL discarded
   * per chunk. That was not a whim: in one go it was seconds of frozen main
   * thread right after letting go of a slider, and since the temporal smoothing
   * did not travel between calls, without the warm-up the seam between chunks
   * showed up as a bump of energy that was not in the music.
   *
   * In the worker none of that is needed: the whole range is asked for at once,
   * the smoothing is genuinely continuous — not an approximation with pre-roll —
   * and the main thread never notices. The chunking disappears, and its seams
   * with it.
   */
  private spectrogramFor(
    url: string,
    seconds: number,
    rate: number,
  ): Promise<{ rows: Uint8Array[]; sampleRate: number }> {
    // The loudness correction is part of the key: the rows are computed with
    // the decibel window already shifted, so when the switch is turned off the
    // stored ones stop being valid. Without this, the setting had no effect on
    // the video's speed until the track changed.
    const key = `${url}|${Math.round(seconds)}|${rate}|${audioEngine.autoGainDb.toFixed(2)}`
    if (this.specCache?.key === key) return this.specCache.promise

    const promise = (async () => {
      // `decode()` is cached; the buffer is only needed for its sample rate,
      // which is what turns bins into hertz. It has to be the file's (the same
      // one the worker analysed with) and not the AudioContext's, which may not
      // match.
      const buffer = await audioEngine.decode()
      const rows = await spectrogramClient.rows(0, seconds, rate)
      return { rows, sampleRate: buffer.sampleRate }
    })()

    this.specCache = { key, promise }
    return promise
  }

  /**
   * Waits for every time map to be built.
   *
   * The exporter calls it BEFORE drawing the first frame: otherwise the first
   * ones would come out with the old table (or with none) and the rest with the
   * new one, and the cut would be baked into the file.
   */
  async ready(): Promise<void> {
    // An edit may still be waiting for the debounce.
    this.sync(useStore.getState().layers)
    for (let ronda = 0; ronda < 10; ronda++) {
      const pendientes = [...this.maps.values(), ...this.histories.values()]
        .map((s) => s.promise)
        .filter((p): p is Promise<void> => p !== null)
      if (pendientes.length === 0) return
      await Promise.all(pendientes)
    }
  }

  /**
   * Song time → "consumed" time according to the node's map.
   *
   * With no map (or one still being built for the first time) it returns the
   * identity, which is natural speed. Both the instant AND the loop's origin are
   * converted: the stretch repeats over consumed time, so both ends have to be
   * on the same scale.
   */
  times(nodeId: string, time: number, base: number): { t: number; b: number } {
    const st = this.maps.get(nodeId)
    if (!st?.table) return { t: time, b: base }
    return {
      t: mapLookup(st.table, time, st.rate),
      b: mapLookup(st.table, base, st.rate),
    }
  }
}
