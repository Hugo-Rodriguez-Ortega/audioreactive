/**
 * Listening to one separated instrument on its own.
 *
 * It exists so Hugo can judge the separation with his own songs before the
 * modulation is built on top of it (the "pending" in `docs/SPIKE-STEMS.md`).
 * It is deliberately small: one stem at a time, from wherever the playhead is,
 * with the song paused while it sounds. Two things playing at once would make
 * it impossible to tell what is leaking from where, which is the whole point
 * of listening.
 *
 * It has its own `AudioContext` at the model's rate instead of borrowing the
 * engine's. The tracks come out of the model at 44.1 kHz; a context at that
 * rate plays them as they are, and the engine's graph — analyser, delay line,
 * recording tap — stays out of it, so auditioning cannot disturb anything the
 * visuals depend on.
 */

import { useStore } from '../store/useStore'
import { audioEngine } from './audio'
import { RATE_MODELO, type Stem } from './stemModels'

let ctx: AudioContext | null = null
let sonando: { stem: Stem; nodo: AudioBufferSourceNode } | null = null
const oyentes = new Set<(stem: Stem | null) => void>()

const avisar = () => {
  const stem = sonando?.stem ?? null
  for (const cb of oyentes) cb(stem)
}

/** Which stem is sounding, for the button that shows it. */
export function onAudicion(cb: (stem: Stem | null) => void): () => void {
  oyentes.add(cb)
  return () => oyentes.delete(cb)
}

export function pararAudicion() {
  if (!sonando) return
  const { nodo } = sonando
  sonando = null
  // `onended` fires on `stop()` too; clearing it first keeps it from
  // announcing a stop that has already been announced.
  nodo.onended = null
  nodo.stop()
  avisar()
}

/**
 * Plays `pista` from the song's current position.
 *
 * The song is paused through the store, the same way the transport does it, so
 * the play button does not keep showing ⏸ over silence.
 */
export async function escuchar(stem: Stem, pista: Float32Array) {
  pararAudicion()

  const s = useStore.getState()
  if (s.isPlaying) {
    audioEngine.pause()
    s.setPlaying(false)
  }

  ctx ??= new AudioContext({ sampleRate: RATE_MODELO })
  if (ctx.state === 'suspended') await ctx.resume()

  const buffer = ctx.createBuffer(1, pista.length, RATE_MODELO)
  buffer.copyToChannel(pista as Float32Array<ArrayBuffer>, 0)
  const nodo = ctx.createBufferSource()
  nodo.buffer = buffer
  nodo.connect(ctx.destination)
  nodo.onended = () => {
    if (sonando?.nodo !== nodo) return
    sonando = null
    avisar()
  }
  const desde = Math.min(Math.max(0, audioEngine.currentTime), buffer.duration)
  nodo.start(0, desde)
  sonando = { stem, nodo }
  avisar()
}

/** Pressing play on the song means listening to the song. */
useStore.subscribe((s, antes) => {
  if (s.isPlaying && !antes.isPlaying) pararAudicion()
})

/** Another song's tracks are no longer the ones loaded. */
audioEngine.onTrackChanged(pararAudicion)
