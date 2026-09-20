import { useSyncExternalStore } from 'react'
import { engineRef, subscribeEngine } from '../engine/VisualEngine'

/** Fallback limit while the engine does not exist yet. */
const RESERVA = 4096

/**
 * Maximum pixels per side the graphics card allows.
 *
 * Reading it straight from `engineRef.current` in a component body does not
 * work, and that was the trap: the engine is created asynchronously well after
 * the first render, so on that first render it is `null`, the fallback value is
 * taken… and nothing ever triggers another render, so the notice kept showing
 * 4096 forever. On a 16384 card the user saw a limit four times lower than the
 * real one; on a 2048 card, one higher than the real one, which is the
 * dangerous case.
 *
 * With `useSyncExternalStore` the interface finds out as soon as the engine is
 * published.
 */
export function useMaxTextureSize(): number {
  return useSyncExternalStore(
    subscribeEngine,
    () => engineRef.current?.maxTextureSize ?? RESERVA,
    () => RESERVA,
  )
}
