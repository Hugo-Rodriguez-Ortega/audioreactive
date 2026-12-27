import { t } from '../i18n'
import { audioEngine } from '../engine/audio'
import { openAudioDevice, openDisplayAudio } from '../engine/mediaDevices'
import { LiveInputError, explainMediaError, type MediaKind } from '../engine/mediaErrors'
import { useStore } from '../store/useStore'
import type { LiveKind } from './liveAudioState'

/**
 * Starting, stopping and switching the live audio input.
 *
 * Sibling of `transport.ts`: it joins what the interface asks for, what the
 * browser can do (`mediaDevices.ts`) and the audio engine, and leaves the result
 * in the store through the state machine in `liveAudioState.ts`. Neither the
 * panel nor the transport bar opens streams on its own: they all come through
 * here.
 */

const tipo = (kind: LiveKind): MediaKind => (kind === 'display' ? 'display' : 'microphone')

let escuchandoCortes = false

/** The track cutting out on its own (device unplugged, «Stop sharing»). */
function escucharCortes() {
  if (escuchandoCortes) return
  escuchandoCortes = true
  audioEngine.onLiveEnded(() => {
    const { kind } = useStore.getState().live
    useStore.getState().dispatchLive({
      type: 'ended',
      error: explainMediaError(new LiveInputError('ended'), tipo(kind)),
    })
  })
}

/**
 * Opens the chosen input and connects it to the analysis. **From a click**: a
 * tab or the screen can only be shared right after a gesture.
 */
export async function startLiveAudio() {
  escucharCortes()
  const inicio = useStore.getState()
  if (inicio.live.status === 'requesting' || inicio.live.status === 'on') return
  inicio.dispatchLive({ type: 'request' })
  const { kind, deviceId } = useStore.getState().live

  let stream: MediaStream
  try {
    stream = kind === 'display' ? await openDisplayAudio() : await openAudioDevice(deviceId)
  } catch (error) {
    useStore.getState().dispatchLive({ type: 'failed', error: explainMediaError(error, tipo(kind)) })
    return
  }

  // While the picker was open, Stop was pressed or the source went back to
  // File: the incoming stream is surplus and has to be closed, or it would keep
  // capturing.
  const ahora = useStore.getState()
  if (ahora.live.status !== 'requesting' || ahora.audioSource !== 'live') {
    for (const pista of stream.getTracks()) pista.stop()
    return
  }

  const pista = stream.getAudioTracks()[0]
  const label = pista?.label || (kind === 'display' ? t('Pestaña o pantalla') : t('Entrada de audio'))
  if (ahora.isPlaying) ahora.setPlaying(false)
  audioEngine.setLiveTrimDb(ahora.liveTrimDb)
  audioEngine.startLive(stream, {
    kind,
    label,
    deviceId: kind === 'device' ? (pista?.getSettings().deviceId ?? deviceId) : null,
  })
  ahora.dispatchLive({ type: 'started', label })
  if (kind === 'device') ahora.setLiveDeviceLabel(label)
}

export function stopLiveAudio() {
  audioEngine.stopLive()
  useStore.getState().dispatchLive({ type: 'stop' })
}

/** Switches between file and live. Going back to File closes the input. */
export function setAudioSource(source: 'file' | 'live') {
  const s = useStore.getState()
  if (source === 'file') {
    stopLiveAudio()
  } else if (s.isPlaying) {
    audioEngine.pause()
    s.setPlaying(false)
  }
  s.setAudioSource(source)
}

/**
 * Chooses what to listen to. If it was already running, a device is reopened
 * right away; a tab is not, because Chrome's picker has to come up again from
 * another click.
 */
export function selectLiveInput(kind: LiveKind, deviceId: string | null) {
  const { status } = useStore.getState().live
  const activa = status === 'on' || status === 'requesting'
  if (activa) stopLiveAudio()
  useStore.getState().dispatchLive({ type: 'select', kind, deviceId })
  if (activa && kind === 'device') void startLiveAudio()
}

export function setLiveSensitivity(db: number) {
  useStore.getState().setLiveTrimDb(db)
  audioEngine.setLiveTrimDb(db)
}
