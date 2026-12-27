import { t } from '../i18n'
import { ImageSource } from 'pixi.js'
import type { RampStop } from '../store/tree'

/**
 * How many steps the table has. 256 is one byte of brightness: more adds
 * nothing because the input colour itself cannot tell more apart, and fewer
 * shows up as banding on a smooth gradient.
 */
const PASOS = 256

/**
 * A colour ramp, turned into the texture the shader samples.
 *
 * **Why a table and not the stops as uniforms.** With uniforms the shader would
 * have to walk the list for every pixel looking for which two stops it falls
 * between, with a fixed-bound loop — that is, a maximum number of stops baked
 * into the shader — and one comparison per stop per pixel. With the table it is
 * ONE texture read, the number of stops stops mattering, and the hardware does
 * the interpolation between steps.
 *
 * The table is redrawn ONLY when the stops change. They are compared by a text
 * signature rather than by object identity because the store hands back a new
 * array on every edit: comparing references would rebuild the texture on every
 * frame, which is exactly what has to be avoided.
 *
 * And the SAME canvas and the SAME texture are reused instead of creating new
 * ones: a new texture per change leaves the previous one orphaned on the GPU,
 * and dragging a stop is sixty changes per second.
 */
export class RampLut {
  readonly source: ImageSource
  private readonly ctx: CanvasRenderingContext2D
  private firma = ''

  constructor() {
    const lienzo = document.createElement('canvas')
    lienzo.width = PASOS
    lienzo.height = 1
    const ctx = lienzo.getContext('2d')
    if (!ctx) throw new Error(t('sin contexto 2D para la rampa'))
    this.ctx = ctx
    this.source = new ImageSource({
      resource: lienzo,
      // No repeat: a brightness of 0 or 1 has to give the colour at the end,
      // not wrap around to the other side of the ramp.
      addressMode: 'clamp-to-edge',
      // Linear so the 256 steps do not look like steps.
      scaleMode: 'linear',
    })
  }

  /** Redraws the table if the stops changed. It returns the texture. */
  sync(stops: readonly RampStop[]): ImageSource {
    const firma = stops.map((s) => `${s.at.toFixed(4)}:${s.color}`).join('|')
    if (firma === this.firma) return this.source
    this.firma = firma

    const grad = this.ctx.createLinearGradient(0, 0, PASOS, 0)
    for (const s of stops) grad.addColorStop(Math.max(0, Math.min(1, s.at)), hex(s.color))
    this.ctx.fillStyle = grad
    this.ctx.fillRect(0, 0, PASOS, 1)
    // Without this the GPU texture keeps the previous drawing: the canvas
    // changes, but nobody said it had to be uploaded again.
    this.source.update()
    return this.source
  }
}

const hex = (packed: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(packed))).toString(16).padStart(6, '0')}`
