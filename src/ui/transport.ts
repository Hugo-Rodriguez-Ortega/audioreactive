import { t } from '../i18n'
import { audioEngine } from '../engine/audio'
import { useStore } from '../store/useStore'

/**
 * Play and pause, from anywhere.
 *
 * It used to live inside the timeline button. It moved out when Space started
 * doing the same thing from the canvas: two copies of this logic would end up
 * diverging, and whichever one lost the `catch` would again leave the button on
 * ▶ without saying why there is no sound.
 */

/**
 * Whether playback is possible right now: the source is the file, there is
 * audio with a duration, and no export is running. Live input has nothing to
 * play or pause.
 */
export function canTogglePlayback(): boolean {
  const s = useStore.getState()
  return s.audioSource === 'file' && !!s.audioName && s.duration > 0 && !s.isExporting
}

export async function togglePlayback() {
  const s = useStore.getState()
  if (s.isPlaying) {
    audioEngine.pause()
    s.setPlaying(false)
    return
  }
  // If the browser refuses to play, `play()` reports it in a message that can
  // be shown. Without this `catch` the rejected promise was lost and the button
  // stayed on ▶ with nothing happening and nothing said.
  try {
    await audioEngine.play()
    useStore.getState().setAudioError(null)
    useStore.getState().setPlaying(true)
  } catch (error) {
    useStore.getState().setPlaying(false)
    useStore
      .getState()
      .setAudioError(error instanceof Error ? error.message : t('No se ha podido reproducir el audio.'))
  }
}
