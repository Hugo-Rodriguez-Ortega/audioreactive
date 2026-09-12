/**
 * El reloj de CANCIÓN: qué instante se está dibujando y si las señales corren.
 *
 * Es lo que leen los LFOs, los vídeos y los shaders animados. Hasta la entrada en
 * directo solo había dos casos —el render offline, donde manda el exportador, y
 * el fichero sonando o en pausa—, y la cuenta vivía dentro de `VisualEngine.step`.
 * Con el directo aparece un tercero, y es el que más fácil se rompe en silencio:
 * sin fichero la posición del reproductor es 0 para siempre, y todo lo que se
 * anima con el tiempo de canción se quedaba quieto aunque la música entrara.
 *
 * Pura, para comprobar la tabla entera sin navegador.
 */

export interface SongClockInput {
  /** Render offline: el instante lo dicta el exportador. */
  offline: boolean
  offlineTime: number
  /** Entrada en directo activa. */
  live: boolean
  /** Segundos desde que se activó el directo, por el reloj del contexto de audio. */
  liveElapsed: number
  /** El fichero está sonando. */
  playing: boolean
  /** Posición del reproductor del fichero. */
  fileTime: number
  /** Retardo entre lo que se analiza y lo que se oye (ver `audio.visualLatency`). */
  latency: number
}

export interface SongClock {
  songTime: number
  /** Señales quietas y estelas sin componer: el fichero en pausa. */
  frozen: boolean
  /** Quién coloca los vídeos: el reloj del fichero, el directo o nadie (offline). */
  videos: 'file' | 'live' | 'none'
}

export function songClock(i: SongClockInput): SongClock {
  // Offline no se toca ningún vídeo: los coloca el exportador fotograma a fotograma.
  if (i.offline) return { songTime: i.offlineTime, frozen: false, videos: 'none' }

  /*
    En directo el tiempo SIEMPRE avanza: no hay pausa ni posición a la que volver.
    Tampoco se resta latencia: el sonido de la sala no se puede retrasar para
    igualarlo con la imagen, así que la imagen va por detrás lo que tarde el
    análisis, y fingir otra cosa desplazaría los LFOs respecto al pulso marcado.
  */
  if (i.live) return { songTime: Math.max(0, i.liveElapsed), frozen: false, videos: 'live' }

  // Con fichero, el instante que se OYE: la posición menos el retardo de salida
  // que iguala sonido e imagen. En pausa, todo se congela.
  return {
    songTime: Math.max(0, i.fileTime - i.latency),
    frozen: !i.playing,
    videos: 'file',
  }
}
