import { audioEngine } from '../engine/audio'
import { openAudioDevice, openDisplayAudio } from '../engine/mediaDevices'
import { LiveInputError, explainMediaError, type MediaKind } from '../engine/mediaErrors'
import { useStore } from '../store/useStore'
import type { LiveKind } from './liveAudioState'

/**
 * Activar, parar y cambiar la entrada de audio en directo.
 *
 * Hermano de `transport.ts`: une lo que pide la interfaz, lo que puede hacer el
 * navegador (`mediaDevices.ts`) y el motor de audio, y deja el resultado en el
 * store a través de la máquina de estados de `liveAudioState.ts`. Ni el panel ni
 * la barra de transporte abren streams por su cuenta: todos pasan por aquí.
 */

const tipo = (kind: LiveKind): MediaKind => (kind === 'display' ? 'display' : 'microphone')

let escuchandoCortes = false

/** La pista que se corta sola (dispositivo desenchufado, «Dejar de compartir»). */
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
 * Abre la entrada elegida y la conecta al análisis. **Desde un clic**: la
 * pestaña o la pantalla solo se pueden compartir justo después de un gesto.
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

  // Mientras se elegía en el selector se pulsó Parar o se volvió a Fichero: el
  // stream que llega sobra y hay que cerrarlo, o se quedaría capturando.
  const ahora = useStore.getState()
  if (ahora.live.status !== 'requesting' || ahora.audioSource !== 'live') {
    for (const pista of stream.getTracks()) pista.stop()
    return
  }

  const pista = stream.getAudioTracks()[0]
  const label = pista?.label || (kind === 'display' ? 'Pestaña o pantalla' : 'Entrada de audio')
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

/** Cambia entre el fichero y el directo. Pasar a Fichero cierra la entrada. */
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
 * Elige qué escuchar. Si ya estaba activa, un dispositivo se reabre al momento;
 * una pestaña no, porque el selector de Chrome tiene que volver a salir con otro clic.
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
