import { t } from '../i18n'
/** Loading and drawing helpers that need no engine state. */
import { Texture, VideoSource } from 'pixi.js'
import { positiveMod } from './videoTime'
import { type CameraStatus } from './cameras'

/**
 * The placeholder that takes the place of a camera that is not there, with the
 * reason.
 *
 * 16:9 like a normal camera, so the layer takes up roughly the same room when it
 * finally connects and does not have to be repositioned.
 */
export function cameraPlaceholder(status: CameraStatus): Texture {
  const lienzo = document.createElement('canvas')
  lienzo.width = 1280
  lienzo.height = 720
  const ctx = lienzo.getContext('2d')!
  ctx.fillStyle = '#16161f'
  ctx.fillRect(0, 0, 1280, 720)
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 6
  ctx.setLineDash([24, 18])
  ctx.strokeRect(24, 24, 1232, 672)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.textAlign = 'center'
  ctx.font = '600 64px sans-serif'
  ctx.fillText(t('Cámara desconectada'), 640, 340)
  ctx.font = '40px sans-serif'
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  const motivo: Record<CameraStatus, string> = {
    connecting: t('Conectando…'),
    on: '',
    'needs-permission': t('Pulsa «Activar» en el panel de la capa'),
    denied: t('El permiso de la cámara está bloqueado'),
    missing: t('No encuentro esta cámara: elige otra'),
    'in-use': t('La está usando otra aplicación'),
    error: t('No se ha podido abrir'),
  }
  ctx.fillText(motivo[status], 640, 420)
  return Texture.from(lienzo)
}

/**
 * Scales the supersampled canvas down to its final size.
 *
 * The browser interpolates while drawing, which is exactly the averaging that
 * makes the edges come out smooth instead of jagged.
 */
export function downscale(
  source: HTMLCanvasElement,
  size: { width: number; height: number },
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = size.width
  out.height = size.height
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, size.width, size.height)
  return out
}

/** The same difference, but measured by the loop's short way round. */
export function wrapDiff(diff: number, size: number): number {
  const d = positiveMod(diff, size)
  return d > size / 2 ? d - size : d
}

/**
 * Prepares a layer's video element.
 *
 * It is ALWAYS muted: the piece's sound is the transport bar's MP3, and the
 * video's audio would only get in the way (and would also keep it from playing
 * without the user interacting).
 */
export function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.src = url
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'
    video.onloadeddata = () => resolve(video)
    video.onerror = () => reject(new Error(t('No se pudo cargar el vídeo')))
  })
}

/**
 * The video's live texture. `updateFPS: 0` refreshes it on every render.
 * `dynamic` lets its sprite follow a camera that changes resolution.
 */
export function videoTexture(video: HTMLVideoElement): Texture {
  return new Texture({
    source: new VideoSource({
      resource: video,
      autoPlay: false,
      loop: true,
      muted: true,
      updateFPS: 0,
    }),
    dynamic: true,
  })
}

/** Loads a local image as a PixiJS Texture through the browser's decoder. */
export function loadTextureFromUrl(url: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(Texture.from(img))
    img.onerror = () => reject(new Error(t('No se pudo cargar la imagen')))
    img.src = url
  })
}
