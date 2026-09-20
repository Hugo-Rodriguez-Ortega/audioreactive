/**
 * The state of the live audio input, as a pure state machine.
 *
 * Opening an input is asynchronous and can cross paths with everything: the tab
 * picker takes as long as the person takes to choose, they can press Stop in the
 * meantime, and the track can cut out on its own mid-session. With loose flags
 * those crossings ended in impossible states («running» with an error set, or a
 * stream arriving after it had already been stopped and staying open with
 * nobody the wiser). Here each event only changes something from the state
 * where it makes sense.
 */

export type LiveKind = 'display' | 'device'
export type LiveStatus = 'idle' | 'requesting' | 'on' | 'error'

export interface LiveState {
  status: LiveStatus
  kind: LiveKind
  /** The chosen device (only with `kind: 'device'`); `null` = the default one. */
  deviceId: string | null
  /** What is playing, so it can be shown: the tab or the device. */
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
      // Switching source while the input is running is handled by the caller
      // (stopping and opening again); here only the choice is recorded.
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
      // If Stop was pressed while it was opening, the incoming stream is
      // surplus: the state does not change, and the caller sees that and closes
      // it.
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
