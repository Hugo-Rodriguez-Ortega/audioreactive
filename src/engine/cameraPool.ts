/**
 * The cameras that are open, shared and with a breather before switching them
 * off.
 *
 * Opening a camera is neither free nor quiet: it takes time, it turns the green
 * light on and, with no remembered permission, it asks again. Several things
 * request and release it without agreeing with each other:
 *
 * - two layers on the same camera (a single track is shared);
 * - deleting a layer and undoing it (released and requested again right away);
 * - React's double mount in development;
 * - the button that asked for permission and already left the camera open
 *   (`adopt`).
 *
 * With a reference count and a grace period before stopping the tracks, all of
 * that reuses the same camera instead of switching it off and on in fits.
 *
 * The opening function is injected: that way it is checked with no browser.
 */

export interface CameraPool {
  /** The camera opened for `deviceId`, shared if it already was. */
  acquire(deviceId: string): Promise<MediaStream>
  /** Releases one reference; with none left, the camera goes off after the grace period. */
  release(deviceId: string): void
  /** Takes over a camera someone else already opened (the button that asked for permission). */
  adopt(deviceId: string, stream: MediaStream): void
  /** Switches everything off now (when the engine is destroyed). */
  stopAll(): void
  stats(): { entries: number; active: number }
}

interface Entrada {
  refs: number
  stream: Promise<MediaStream>
  timer: ReturnType<typeof setTimeout> | null
}

export function createCameraPool(opts: {
  open: (deviceId: string) => Promise<MediaStream>
  releaseDelayMs?: number
}): CameraPool {
  const margen = opts.releaseDelayMs ?? 1500
  const entradas = new Map<string, Entrada>()

  const apagar = (stream: MediaStream) => {
    for (const pista of stream.getTracks()) pista.stop()
  }

  // An unplugged camera ends on its own: it is forgotten, so next time it is
  // opened again instead of handing back a dead track.
  const vigilarFin = (deviceId: string, entrada: Entrada, stream: MediaStream) => {
    for (const pista of stream.getVideoTracks()) {
      pista.addEventListener?.('ended', () => {
        if (entradas.get(deviceId) === entrada) entradas.delete(deviceId)
      })
    }
  }

  const programarApagado = (deviceId: string, entrada: Entrada) => {
    if (entrada.timer) return
    entrada.timer = setTimeout(() => {
      entrada.timer = null
      if (entrada.refs > 0 || entradas.get(deviceId) !== entrada) return
      entradas.delete(deviceId)
      void entrada.stream.then(apagar, () => {})
    }, margen)
  }

  return {
    acquire(deviceId) {
      const existente = entradas.get(deviceId)
      if (existente) {
        existente.refs++
        if (existente.timer) {
          clearTimeout(existente.timer)
          existente.timer = null
        }
        return existente.stream
      }
      const entrada: Entrada = { refs: 1, stream: Promise.resolve(null as unknown as MediaStream), timer: null }
      entrada.stream = opts.open(deviceId).then(
        (stream) => {
          vigilarFin(deviceId, entrada, stream)
          return stream
        },
        (error: unknown) => {
          // A failure is not cached: the next request (after granting
          // permission or closing the other application) has to try again.
          if (entradas.get(deviceId) === entrada) entradas.delete(deviceId)
          throw error
        },
      )
      entradas.set(deviceId, entrada)
      return entrada.stream
    },

    release(deviceId) {
      const entrada = entradas.get(deviceId)
      if (!entrada) return
      entrada.refs = Math.max(0, entrada.refs - 1)
      if (entrada.refs === 0) programarApagado(deviceId, entrada)
    },

    adopt(deviceId, stream) {
      if (entradas.has(deviceId)) {
        // One was already open for that camera: the new one is surplus.
        apagar(stream)
        return
      }
      const entrada: Entrada = { refs: 0, stream: Promise.resolve(stream), timer: null }
      vigilarFin(deviceId, entrada, stream)
      entradas.set(deviceId, entrada)
      // If nobody claims it in time, it goes off like any other.
      programarApagado(deviceId, entrada)
    },

    stopAll() {
      for (const entrada of entradas.values()) {
        if (entrada.timer) clearTimeout(entrada.timer)
        void entrada.stream.then(apagar, () => {})
      }
      entradas.clear()
    },

    stats() {
      return {
        entries: entradas.size,
        active: [...entradas.values()].filter((e) => e.refs > 0).length,
      }
    },
  }
}
