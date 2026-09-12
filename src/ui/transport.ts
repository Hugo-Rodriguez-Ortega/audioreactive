import { audioEngine } from '../engine/audio'
import { useStore } from '../store/useStore'

/**
 * Reproducir y pausar, desde cualquier sitio.
 *
 * Vivía dentro del botón de la línea de tiempo. Salió de ahí cuando Espacio pasó
 * a hacer lo mismo desde el lienzo: dos copias de esta lógica acabarían
 * divergiendo, y la que se quedara sin el `catch` volvería a dejar el botón en
 * ▶ sin decir por qué no suena.
 */

/**
 * Si ahora se puede reproducir: la fuente es el fichero, hay audio con duración
 * y no se está exportando. En directo no hay nada que reproducir ni pausar.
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
  // Si el navegador no deja reproducir, `play()` lo cuenta en un mensaje que
  // se puede enseñar. Sin este `catch`, la promesa rechazada se perdía y el
  // botón se quedaba en ▶ sin que pasara nada ni se dijera nada.
  try {
    await audioEngine.play()
    useStore.getState().setAudioError(null)
    useStore.getState().setPlaying(true)
  } catch (error) {
    useStore.getState().setPlaying(false)
    useStore
      .getState()
      .setAudioError(error instanceof Error ? error.message : 'No se ha podido reproducir el audio.')
  }
}
