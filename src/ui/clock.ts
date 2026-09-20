import { useEffect, useRef } from 'react'

/**
 * ONE single `requestAnimationFrame` for the whole interface.
 *
 * The application's meters are drawn outside React on purpose — this is 60
 * writes per second per control, and putting them into state would repaint the
 * whole panel non-stop — but each component used to open its OWN loop. With ten
 * effect cards open that was more than twenty loops competing, each with its own
 * call to the browser and its own moment inside the frame.
 *
 * With a central clock there is a single call and every meter draws the SAME
 * instant, which also fixes a subtle defect: with separate loops, the spectrum
 * and the oscilloscope on the same card could end up one frame apart and show
 * two different moments of the same signal.
 *
 * The loop only runs while somebody is watching: with no subscribers it stops,
 * and it does not keep waking a background tab to draw nothing.
 */
type Tick = (ahora: number) => void

const suscriptores = new Set<Tick>()
let raf = 0

function latido(ahora: number) {
  // A COPY is iterated: a subscriber can unsubscribe from inside its own tick
  // (a component unmounting while drawing), and mutating the `Set` mid-iteration
  // would silently skip the next one.
  for (const cb of [...suscriptores]) cb(ahora)
  raf = suscriptores.size ? requestAnimationFrame(latido) : 0
}

/** Registers a drawer. It returns the unsubscribe. */
export function subscribeTick(cb: Tick): () => void {
  suscriptores.add(cb)
  if (!raf) raf = requestAnimationFrame(latido)
  return () => {
    suscriptores.delete(cb)
    if (!suscriptores.size && raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
}

/** How many drawers there are right now (used by the clock's test). */
export function tickCount(): number {
  return suscriptores.size
}

/**
 * The central clock, from a component.
 *
 * The function is kept in a ref and the subscription happens ONCE: passing it as
 * a dependency would subscribe and unsubscribe on every render, which is exactly
 * the churn this clock is here to remove.
 */
export function useTick(cb: Tick) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => subscribeTick((ahora) => ref.current(ahora)), [])
}
