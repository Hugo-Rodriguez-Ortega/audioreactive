/**
 * A REVERSED copy of a video stretch, for the ping-pong's way back in the
 * preview (item 2b of the plan, 2026-09-19).
 *
 * A <video> does not play backwards, so the way back (B→A) used to seek every
 * frame by hand: with a normal 1080p H.264 MP4 that is ~96 ms per seek and the
 * return leg ran at about 10 fps. With this copy, the way back is playing the
 * copy FORWARDS, which the browser does smoothly.
 *
 * Only the preview uses it. The export still seeks the exact frame in the
 * original, which is what guarantees it matches what is on screen.
 *
 * It is decoded in chunks FROM THE END, and each chunk is re-encoded reversed as
 * soon as it is ready: that way the whole stretch never has to be decoded in
 * memory (4 s of 1080p would be close to a gigabyte of loose frames).
 */

/** Longest side of the copy: it is for looking at, not for exporting. */
const LADO_MAX = 960
/** Seconds decoded in one go. */
const TROZO = 1
/** Longer stretches are not prepared: the cost does not pay off and it seeks by hand. */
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
    // Even sides: H.264 does not take odd ones.
    const ancho = Math.max(2, Math.round((pista.displayWidth * escala) / 2) * 2)
    const alto = Math.max(2, Math.round((pista.displayHeight * escala) / 2) * 2)

    const sink = new CanvasSink(pista, { width: ancho, height: alto, fit: 'fill' })
    const lienzo = new OffscreenCanvas(ancho, alto)
    const ctx = lienzo.getContext('2d')!
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
    // Frequent keyframes: the preview corrects drift by seeking, and seeking
    // in a video with keyframes every 2 s is exactly the slowness this was
    // meant to avoid.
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
      // Reversed: the stretch's last frame is the copy's first one.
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
