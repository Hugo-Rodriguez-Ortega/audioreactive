/**
 * Estado de la entrada de audio en directo, como máquina de estados pura.
 *
 * Abrir una entrada es asíncrono y se puede cruzar con todo: el selector de
 * pestaña tarda lo que la persona tarde en elegir, en ese rato puede pulsar
 * Parar, y la pista puede cortarse sola a mitad de sesión. Con banderas sueltas
 * esos cruces acababan en estados imposibles («activo» con un error puesto, o un
 * stream que llega cuando ya se había parado y se queda abierto sin que nadie lo
 * sepa). Aquí cada evento solo cambia algo desde el estado en el que tiene sentido.
 */

export type LiveKind = 'display' | 'device'
export type LiveStatus = 'idle' | 'requesting' | 'on' | 'error'

export interface LiveState {
  status: LiveStatus
  kind: LiveKind
  /** Dispositivo elegido (solo con `kind: 'device'`); `null` = el predeterminado. */
  deviceId: string | null
  /** Qué está sonando, para enseñarlo: la pestaña o el dispositivo. */
  label: string | null
  error: string | null
}

export type LiveEvent =
  | { type: 'select'; kind: LiveKind; deviceId: string | null }
  | { type: 'request' }
  | { type: 'started'; label: string }
  | { type: 'failed'; error: string }
  | { type: 'ended'; error: string }
  | { type: 'stop' }

export const INITIAL_LIVE: LiveState = {
  status: 'idle',
  kind: 'display',
  deviceId: null,
  label: null,
  error: null,
}

export function liveReducer(s: LiveState, e: LiveEvent): LiveState {
  switch (e.type) {
    case 'select':
      // Cambiar de fuente con la entrada activa lo resuelve quien llama
      // (parando y volviendo a abrir); aquí solo se anota la elección.
      return {
        ...s,
        kind: e.kind,
        deviceId: e.kind === 'device' ? e.deviceId : null,
        status: s.status === 'error' ? 'idle' : s.status,
        error: s.status === 'error' ? null : s.error,
      }
    case 'request':
      if (s.status === 'requesting' || s.status === 'on') return s
      return { ...s, status: 'requesting', error: null }
    case 'started':
      // Si mientras se abría se pulsó Parar, el stream que llega sobra: el
      // estado no cambia, y quien llama lo ve y lo cierra.
      if (s.status !== 'requesting') return s
      return { ...s, status: 'on', label: e.label, error: null }
    case 'failed':
      if (s.status !== 'requesting') return s
      return { ...s, status: 'error', label: null, error: e.error }
    case 'ended':
      if (s.status !== 'on') return s
      return { ...s, status: 'error', error: e.error }
    case 'stop':
      return { ...s, status: 'idle', label: null, error: null }
  }
}
