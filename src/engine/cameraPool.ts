/**
 * Las cámaras abiertas, compartidas y con un respiro antes de apagarlas.
 *
 * Abrir una cámara no es gratis ni silencioso: tarda, enciende la luz verde y,
 * sin permiso recordado, vuelve a preguntar. Varias cosas la piden y la sueltan
 * sin ponerse de acuerdo:
 *
 * - dos capas con la misma cámara (se comparte una sola pista);
 * - borrar una capa y deshacerlo (se suelta y se vuelve a pedir enseguida);
 * - el doble montaje de React en desarrollo;
 * - el botón que pidió permiso y ya dejó la cámara abierta (`adopt`).
 *
 * Con una cuenta de referencias y un margen antes de parar las pistas, todo eso
 * reutiliza la misma cámara en vez de apagarla y encenderla a golpes.
 *
 * La función que abre se inyecta: así se comprueba sin navegador.
 */

export interface CameraPool {
  /** La cámara abierta para `deviceId`, compartida si ya lo estaba. */
  acquire(deviceId: string): Promise<MediaStream>
  /** Suelta una referencia; sin ninguna, la cámara se apaga tras el margen. */
  release(deviceId: string): void
  /** Se queda con una cámara que ya abrió otro (el botón que pidió permiso). */
  adopt(deviceId: string, stream: MediaStream): void
  /** Apaga todo ya (al destruir el motor). */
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

  // Una cámara desenchufada termina sola: se olvida, para que la próxima vez se
  // vuelva a abrir en vez de devolver una pista muerta.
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
          // Un fallo no se guarda: la siguiente petición (tras dar permiso o
          // cerrar la otra aplicación) tiene que volver a intentarlo.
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
        // Ya había una abierta para esa cámara: la nueva sobra.
        apagar(stream)
        return
      }
      const entrada: Entrada = { refs: 0, stream: Promise.resolve(stream), timer: null }
      vigilarFin(deviceId, entrada, stream)
      entradas.set(deviceId, entrada)
      // Si nadie la reclama a tiempo, se apaga como cualquier otra.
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
