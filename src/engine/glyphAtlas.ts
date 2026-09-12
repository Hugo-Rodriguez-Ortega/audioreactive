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
 * Los caracteres que sellan las Bolas, dibujados en una tira que muestrea el
 * shader.
 *
 * Hermana de `RampLut` y con las mismas reglas: se redibuja SOLO cuando cambia
 * la firma, y se reutiliza el mismo lienzo y la misma textura en vez de crear
 * otros (una textura nueva por cambio deja la anterior huérfana en la GPU).
 *
 * **Por qué una tira y no un glifo por bola.** El shader decide el color de
 * cada píxel mirando texturas; no puede dibujar texto. Cada carácter distinto
 * se dibuja UNA vez en su hueco, y cada bola lee el hueco que le toca: da igual
 * que la rejilla tenga cuarenta bolas o cuatro mil.
 *
 * **Tamaño común.** Todos los caracteres se dibujan al mismo cuerpo, el que
 * hace caber al más grande de la cadena en su hueco. Ajustarlos uno a uno haría
 * que un punto saliera tan grande como una «M». Cada uno sí se centra por su
 * propia caja, para que una «g» con descendente no quede más alta que la «a».
 */
export class GlyphAtlas {
  readonly source: ImageSource
  private readonly lienzo: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private firma = ''
  /** Cuántos caracteres hay dibujados. 0 = la cadena está vacía. */
  count = 0
  /** Huecos por lado de la tira (ver `atlasGrid`). */
  grid = 1

  constructor() {
    /*
      Nace diminuta (con la forma en «Esfera» la tira no se usa y no debe ocupar
      memoria de la GPU), pero de 2 px y NO de 1: PixiJS decide si el sampler de
      esta textura usa mipmaps al crearlo, mirando cuántos niveles tiene la
      textura en ese momento, y con 1 px tendría uno solo y se quedaría sin
      mipmaps para siempre.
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
        Mipmap «nearest» a propósito, por dos motivos que vienen de PixiJS:

        - En WebGL2 el sampler se cachea por la COMBINACIÓN de parámetros del
          estilo, no por textura. Con el estilo por defecto (clamp + lineal) la
          tira compartiría sampler con todas las texturas corrientes —la tabla
          del degradado, las imágenes— y el modo de mipmap lo fijaría la primera
          que lo creara: según el orden de carga, las letras salían sin mipmaps
          (finas, con dientes) o contagiaban su modo a las demás. Un estilo
          distinto le da un sampler propio.
        - Con «linear», PixiJS no escribe el filtro de reducción al crear el
          sampler y se queda el de WebGL por defecto (NEAREST_MIPMAP_LINEAR).
          Con «nearest» lo escribe: LINEAR_MIPMAP_NEAREST, bilineal dentro de
          cada nivel.

        La mezcla ENTRE niveles la hace el shader leyendo dos (ver `sello` en
        las Bolas), así que el resultado es trilineal igualmente.
      */
      mipmapFilter: 'nearest',
      // Una letra de 128 px leída en una bola de 20 px necesita los niveles
      // reducidos, o parpadea al moverse. La tira mide potencia de dos justo
      // para poder tenerlos.
      autoGenerateMipmaps: true,
    })
  }

  /** Redibuja la tira si ha cambiado algo de lo que la define. */
  sync(text: string, fontId: string, weight: number, fontGeneration: number) {
    const glyphs = splitGlyphs(text)
    const firma = glyphSignature(glyphs, fontId, weight, fontGeneration)
    if (firma === this.firma) return
    this.firma = firma
    this.count = glyphs.length
    // Sin caracteres el shader no dibuja nada y ni siquiera lee la tira.
    if (glyphs.length === 0) return

    const grid = atlasGrid(glyphs.length)
    const lado = grid * GLYPH_CELL
    if (this.lienzo.width !== lado) {
      this.lienzo.width = lado
      this.lienzo.height = lado
      /*
        Los niveles de mipmap, ANTES de redimensionar. PixiJS los calcula una
        sola vez, la primera vez que sube la textura, y `resize` no los rehace:
        una tira que se subió con 1 px (un Bolas que empezó en «Esfera») se
        quedaba con un único nivel para siempre. Las letras pequeñas salían
        finas y con dientes, y tras recargar el proyecto —la tira nacía ya
        grande— se veían bien. El lado es potencia de dos, así que el
        logaritmo es exacto.
      */
      this.source.mipLevelCount = Math.log2(lado) + 1
      // Sin esto la textura de la GPU conserva su tamaño anterior y la tira
      // nueva se sube recortada.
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

    // Se mide a un cuerpo de referencia y se escala para que el carácter más
    // grande de la cadena llene el hueco.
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
    // Una cadena de solo espacios no tiene caja: se dibuja (en blanco) al
    // cuerpo de referencia.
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
    // El lienzo ha cambiado, pero nadie le ha dicho a la GPU que lo vuelva a
    // subir (ni que rehaga los mipmaps).
    this.source.update()
  }
}
