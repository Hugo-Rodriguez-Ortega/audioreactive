/**
 * Adónde van los fotogramas del render offline (punto 12 del plan).
 *
 * El bucle que dibuja fotograma a fotograma —espectrograma precalculado,
 * instantes de canción exactos, vídeos buscados, pre-roll del eco— es UNO
 * (`renderOffline`, en el exportador). Lo que cambia es qué se hace con cada
 * fotograma: codificarlo en un MP4/WebM, escribirlo como PNG en una carpeta
 * o, el día que haya versión de escritorio, mandárselo a un codificador nativo
 * (ProRes, H.265, vídeo con alfa) que el navegador no tiene.
 *
 * Separarlo ahora es barato; hacerlo con Tauri encima habría obligado a tocar
 * el bucle, que es justo lo que garantiza que el export coincida con la vista
 * previa. Un destino nuevo es implementar esta interfaz y nada más.
 */
export interface FrameSinkInfo {
  /** El lienzo con el fotograma ya dibujado, al tamaño FINAL (ya reducido si hubo supermuestreo). */
  canvas: HTMLCanvasElement
  width: number
  height: number
  fps: number
  /** Cuántos fotogramas van a llegar. */
  frames: number
  /**
   * El audio del fragmento, para quien lo quiera meter en el fichero. Es una
   * función y no el buffer: recortarlo cuesta memoria (cinco minutos en estéreo
   * son ~100 MB), y una secuencia de PNG no lo necesita.
   */
  audio: () => AudioBuffer
}

export interface FrameSink {
  /** Antes del primer fotograma: abrir el codificador, el fichero… */
  begin(info: FrameSinkInfo): Promise<void>
  /** El fotograma `index` ya está en el lienzo; `time` en segundos desde el inicio del fragmento. */
  frame(index: number, time: number, duration: number): Promise<void>
  /** Ya no llegan más: cerrar lo abierto. */
  finish(): Promise<void>
  /** Cancelado o fallido: soltar lo abierto sin dejar nada a medias. */
  cancel(): Promise<void>
}
