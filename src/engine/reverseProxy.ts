/**
 * Una copia AL REVÉS de un tramo de vídeo, para la vuelta del ping-pong en la
 * vista previa (punto 2b del plan, 2026-09-19).
 *
 * Un <video> no se reproduce hacia atrás, así que la vuelta (B→A) buscaba cada
 * fotograma a mano: con un MP4 H.264 1080p normal eso son ~96 ms por búsqueda
 * y la vuelta se veía a unos 10 fps. Con esta copia, la vuelta es reproducir
 * la copia HACIA DELANTE, que el navegador hace fluido.
 *
 * Solo la vista previa la usa. El export sigue buscando el fotograma exacto en
 * el original, que es lo que garantiza que coincida con lo que se ve.
 *
 * Se decodifica por trozos DESDE EL FINAL y cada trozo se recodifica al revés
 * en cuanto se tiene: así no hace falta tener el tramo entero decodificado en
 * memoria (4 s de 1080p serían cerca de un giga de fotogramas sueltos).
 */

/** Lado mayor de la copia: es para mirar, no para exportar. */
const LADO_MAX = 960
/** Segundos que se decodifican de una vez. */
const TROZO = 1
/** Tramos más largos no se preparan: el coste no compensa y se busca a mano. */
export const REVERSE_MAX_SECONDS = 120

export async function buildReverseProxy(
  url: string,
  start: number,
  length: number,
  cancelado: () => boolean,
): Promise<string | null> {
  if (!(length > 0) || length > REVERSE_MAX_SECONDS) return null
  const { Input, ALL_FORMATS, UrlSource, CanvasSink, Output, Mp4OutputFormat, BufferTarget, CanvasSource } =
    await import('mediabunny')

  const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS })
  try {
    const pista = await input.getPrimaryVideoTrack()
    if (!pista) return null
    const escala = Math.min(1, LADO_MAX / Math.max(pista.displayWidth, pista.displayHeight))
    // Lados pares: H.264 no admite impares.
    const ancho = Math.max(2, Math.round((pista.displayWidth * escala) / 2) * 2)
    const alto = Math.max(2, Math.round((pista.displayHeight * escala) / 2) * 2)

    const sink = new CanvasSink(pista, { width: ancho, height: alto, fit: 'fill' })
    const lienzo = new OffscreenCanvas(ancho, alto)
    const ctx = lienzo.getContext('2d')!
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
    // Keyframes a menudo: la vista previa corrige la deriva buscando, y buscar
    // en un vídeo con keyframes cada 2 s es justo lo lento que se quería evitar.
    const fuente = new CanvasSource(lienzo, { codec: 'avc', bitrate: 6e6, keyFrameInterval: 0.25 })
    output.addVideoTrack(fuente)
    await output.start()

    const fin = start + length
    let cursor = fin
    while (cursor > start + 1e-6) {
      if (cancelado()) {
        await output.cancel()
        return null
      }
      const desde = Math.max(start, cursor - TROZO)
      const fotos: { t: number; d: number; imagen: ImageBitmap }[] = []
      for await (const f of sink.canvases(desde, cursor)) {
        fotos.push({ t: f.timestamp, d: f.duration, imagen: await createImageBitmap(f.canvas) })
      }
      // Al revés: el último fotograma del tramo es el primero de la copia.
      for (let i = fotos.length - 1; i >= 0; i--) {
        const f = fotos[i]
        ctx.drawImage(f.imagen, 0, 0)
        f.imagen.close()
        await fuente.add(Math.max(0, fin - (f.t + f.d)), f.d)
      }
      cursor = desde
    }
    await output.finalize()
    const bytes = output.target.buffer
    return bytes ? URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })) : null
  } finally {
    input.dispose?.()
  }
}
