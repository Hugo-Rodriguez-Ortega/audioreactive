import { ImageSource } from 'pixi.js'
import { familyStack } from '../fonts'
import {
  GLYPH_CELL,
  GLYPH_PAD,
  atlasGrid,
  glyphSignature,
  quantizeWeight,
  splitGlyphs,
} from './glyphLayout'

/**
 * The characters the Balls stamp with, drawn into a strip the shader samples.
 *
 * Sister to `RampLut` and under the same rules: it is redrawn ONLY when the
 * signature changes, and the same canvas and the same texture are reused
 * instead of creating new ones (a new texture per change leaves the previous
 * one orphaned on the GPU).
 *
 * **Why a strip and not one glyph per ball.** The shader decides each pixel's
 * colour by looking at textures; it cannot draw text. Each distinct character
 * is drawn ONCE into its cell, and each ball reads the cell it is assigned: it
 * makes no difference whether the grid has forty balls or four thousand.
 *
 * **A common size.** Every character is drawn at the same body size, the one
 * that makes the largest in the string fit its cell. Fitting them one by one
 * would make a full stop come out as big as an «M». Each one is centred by its
 * own box, though, so a «g» with a descender does not sit higher than the
 * «a».
 */
export class GlyphAtlas {
  readonly source: ImageSource
  private readonly lienzo: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private firma = ''
  /** How many characters are drawn. 0 = the string is empty. */
  count = 0
  /** Cells per side of the strip (see `atlasGrid`). */
  grid = 1

  constructor() {
    /*
      It is born tiny (with the shape set to «Esfera» the strip is unused and
      must not take up GPU memory), but 2 px and NOT 1: PixiJS decides whether
      this texture's sampler uses mipmaps when it creates it, looking at how
      many levels the texture has at that moment, and with 1 px it would have
      just one and would go without mipmaps forever.
    */
    this.lienzo = document.createElement('canvas')
    this.lienzo.width = 2
    this.lienzo.height = 2
    const ctx = this.lienzo.getContext('2d')
    if (!ctx) throw new Error('sin contexto 2D para los glifos')
    this.ctx = ctx
    this.source = new ImageSource({
      resource: this.lienzo,
      addressMode: 'clamp-to-edge',
      scaleMode: 'linear',
      /*
        Mipmap «nearest» on purpose, for two reasons that come from PixiJS:

        - In WebGL2 the sampler is cached by the COMBINATION of style
          parameters, not per texture. With the default style (clamp + linear)
          the strip would share a sampler with every ordinary texture — the
          gradient's lookup table, the images — and the mipmap mode would be
          fixed by whichever created it first: depending on load order, the
          letters came out with no mipmaps (thin, jagged) or passed their mode
          on to the others. A different style gives it a sampler of its own.
        - With «linear», PixiJS does not write the minification filter when
          creating the sampler and WebGL's default stands
          (NEAREST_MIPMAP_LINEAR). With «nearest» it does write it:
          LINEAR_MIPMAP_NEAREST, bilinear within each level.

        The blend BETWEEN levels is done by the shader reading two of them (see
        `sello` in the Balls), so the result is trilinear all the same.
      */
      mipmapFilter: 'nearest',
      // A 128 px letter read into a 20 px ball needs the reduced levels, or it
      // flickers as it moves. The strip is a power of two precisely so it can
      // have them.
      autoGenerateMipmaps: true,
    })
  }

  /** Redraws the strip if anything that defines it has changed. */
  sync(text: string, fontId: string, weight: number, fontGeneration: number) {
    const glyphs = splitGlyphs(text)
    const firma = glyphSignature(glyphs, fontId, weight, fontGeneration)
    if (firma === this.firma) return
    this.firma = firma
    this.count = glyphs.length
    // With no characters the shader draws nothing and does not even read the strip.
    if (glyphs.length === 0) return

    const grid = atlasGrid(glyphs.length)
    const lado = grid * GLYPH_CELL
    if (this.lienzo.width !== lado) {
      this.lienzo.width = lado
      this.lienzo.height = lado
      /*
        The mipmap levels, BEFORE resizing. PixiJS works them out just once,
        the first time it uploads the texture, and `resize` does not redo them:
        a strip uploaded at 1 px (a Balls that started on «Esfera») was stuck
        with a single level forever. Small letters came out thin and jagged,
        and after reloading the project — the strip was born large — they
        looked right. The side is a power of two, so the logarithm is exact.
      */
      this.source.mipLevelCount = Math.log2(lado) + 1
      // Without this the GPU texture keeps its previous size and the new strip
      // is uploaded cropped.
      this.source.resize(lado, lado)
    }
    this.grid = grid

    const ctx = this.ctx
    ctx.clearRect(0, 0, lado, lado)
    const familia = familyStack(fontId)
    const peso = quantizeWeight(weight)
    const interior = GLYPH_CELL - 2 * GLYPH_PAD
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = '#ffffff'

    // It is measured at a reference body size and scaled so the largest
    // character in the string fills the cell.
    ctx.font = `${peso} ${interior}px ${familia}`
    const mayor = Math.max(
      0,
      ...glyphs.map((g) => {
        const m = ctx.measureText(g)
        return Math.max(
          m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
        )
      }),
    )
    // A string of nothing but spaces has no box: it is drawn (blank) at the
    // reference body size.
    const cuerpo = mayor > 0 ? (interior * interior) / mayor : interior
    ctx.font = `${peso} ${cuerpo}px ${familia}`

    glyphs.forEach((g, i) => {
      const m = ctx.measureText(g)
      const cx = ((i % grid) + 0.5) * GLYPH_CELL
      const cy = (Math.floor(i / grid) + 0.5) * GLYPH_CELL
      ctx.fillText(
        g,
        cx + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
        cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
      )
    })
    // The canvas has changed, but nobody told the GPU to upload it again (nor
    // to rebuild the mipmaps).
    this.source.update()
  }
}
