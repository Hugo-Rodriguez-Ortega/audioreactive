import { t } from '../i18n'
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
import { svgListSignature } from '../shapes/svgStamp'

/**
 * Side of each cell when the strip holds SVGs. Double a letter's: a logo has
 * fine detail that a 128 px cell loses as soon as the ball is large. Still a
 * power of two, so the strip keeps its mipmaps (16 SVGs = 4 × 4 = 1024 px).
 */
const SVG_CELL = 256
const SVG_PAD = 28

/**
 * The SVGs already loaded as images, by their text. Shared by every Balls in
 * the project: two effects with the same logo decode it once.
 *
 * An SVG only draws through an `<img>`, and an `<img>` loads asynchronously.
 * That is why there is a generation (to redraw when one arrives) and a
 * `svgStampsReady` for the export to wait on, the same as the fonts.
 */
interface SvgCargado {
  img: HTMLImageElement
  /** null while it loads; true if it drew, false if the browser rejected it. */
  ok: boolean | null
  promesa: Promise<void>
}
const svgCargados = new Map<string, SvgCargado>()
let svgGeneracion = 0

function cargarSvg(markup: string): SvgCargado {
  const hecho = svgCargados.get(markup)
  if (hecho) return hecho
  const img = new Image()
  const entrada: SvgCargado = { img, ok: null, promesa: Promise.resolve() }
  entrada.promesa = new Promise<void>((resolve) => {
    img.onload = () => {
      entrada.ok = true
      svgGeneracion++
      resolve()
    }
    img.onerror = () => {
      entrada.ok = false
      svgGeneracion++
      resolve()
    }
  })
  // A data: URL and not a blob: one, so there is no URL to revoke and nothing
  // leaks when the list changes. Drawn this way, the canvas is not tainted and
  // can still be uploaded to the GPU.
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  svgCargados.set(markup, entrada)
  return entrada
}

/** Resolves once every SVG requested so far has loaded (or failed). */
export async function svgStampsReady(): Promise<void> {
  await Promise.all([...svgCargados.values()].map((c) => c.promesa))
}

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
    if (!ctx) throw new Error(t('sin contexto 2D para los glifos'))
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
    this.prepararLado(lado)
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

  /**
   * Redraws the strip with SVGs instead of characters (shape «SVG»).
   *
   * Only the alpha matters: the shader reads the silhouette and paints it with
   * the image's colour or the chosen one, exactly as with a letter. Until every
   * SVG in the list has loaded, `count` stays at 0 and nothing is stamped — a
   * strip drawn with half of them would put the rest in the wrong cells.
   * An SVG the browser rejects is left out, not drawn as a hole.
   */
  syncSvgs(list: readonly string[]) {
    const cargados = list.map(cargarSvg)
    const pendiente = cargados.some((c) => c.ok === null)
    const firma = `svg|${svgListSignature(list)}|${pendiente ? 'cargando' : svgGeneracion}`
    if (firma === this.firma) return
    this.firma = firma
    const validos = pendiente ? [] : cargados.filter((c) => c.ok)
    this.count = validos.length
    if (validos.length === 0) return

    const grid = atlasGrid(validos.length)
    const lado = grid * SVG_CELL
    this.prepararLado(lado)
    this.grid = grid

    const ctx = this.ctx
    ctx.clearRect(0, 0, lado, lado)
    const interior = SVG_CELL - 2 * SVG_PAD
    validos.forEach((c, i) => {
      // The image is square (see `sanitizeSvg`) and the drawing is fitted
      // inside it without deforming, so it comes out centred in its cell.
      ctx.drawImage(
        c.img,
        (i % grid) * SVG_CELL + SVG_PAD,
        Math.floor(i / grid) * SVG_CELL + SVG_PAD,
        interior,
        interior,
      )
    })
    this.source.update()
  }

  /** Resizes the canvas and the texture to a new side, if it has changed. */
  private prepararLado(lado: number) {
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
  }
}
