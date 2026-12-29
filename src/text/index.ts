import { t } from '../i18n'
import type { TextStyleOptions } from 'pixi.js'
import {
  colorParam,
  optionParam,
  param,
  textParam,
  type ParamDef,
  type ParamValues,
} from '../effects/types'

/**
 * A TEXT layer's controls and how they translate into the engine's style.
 *
 * It is the shape registry's sibling (`src/shapes/`) and shares its idea: a
 * drawn layer declares its controls as `ParamDef`, so the panel paints them with
 * the usual controls and they inherit sensitivity, band, response, LFO and bar
 * for free. A headline that fattens with the kick costs nothing specific.
 *
 * It lives apart from the shapes — and not as a fifth primitive — because text
 * is not drawn with `Graphics`: the browser rasterises it with a typeface, and
 * that brings the fonts, their licences, their asynchronous loading and their
 * re-rasterisation cost along behind it. Putting it into `ShapeDef` would force
 * the four primitives to know about all of that.
 */

/** What the text needs to know about the stage in order to size itself. */
export interface TextContext {
  width: number
  height: number
}

/**
 * The sizes go as a % of the stage's SHORT SIDE, just as with the shapes.
 *
 * Same reason: the control's travel means the same in 16:9 as in 9:16, changing
 * format neither inflates nor shrinks the montage, and exporting at 4K does not
 * thin the outline. A size in canvas pixels would have all three drawbacks.
 */
const unidad = (ctx: TextContext) => Math.min(ctx.width, ctx.height) / 100

export const TEXT_ALIGNS = [t('Izquierda'), t('Centro'), t('Derecha')] as const
const ALIGN_CSS = ['left', 'center', 'right'] as const

export const TEXT_PARAMS: ParamDef[] = [
  textParam('content', t('Texto'), t('TEXTO'), true),
  param('size', t('Tamaño'), { min: 1, max: 120, step: 0.5, default: 14, amount: 40 }),
  /*
    The weight is the control that justifies four of the five factory fonts
    being VARIABLE. With a continuous axis, fattening a headline with the kick is
    one more slider; with fixed-weight files you would have to jump between two,
    which is not modulating, it is flickering.

    Careful about what can be promised: a system font with NO weight axis ignores
    this control entirely (see `EXTERNAL_WEIGHT` in `fonts/local.ts`). It is not
    a bug, it is that the typeface only has one weight.
  */
  param('weight', t('Grosor'), { min: 1, max: 1000, step: 1, default: 400, amount: 30 }),
  // Letter spacing as a % of the letter's size, not in pixels: that way opening
  // the spacing of a big headline and of a small one feels the same, and
  // modulating the size does not throw the spacing out.
  param('tracking', t('Interletraje'), { min: -20, max: 100, step: 0.5, default: 0, amount: 30 }),
  param('lineHeight', t('Interlineado'), { min: 0.5, max: 3, step: 0.01, default: 1.15, amount: 25 }),
  /*
    The maximum width before wrapping, as a % of the stage's width. At 0 it
    never wraps and the hand-typed line breaks rule, which is what you expect
    when typing a headline. With a value set, the text reflows — and being an
    ordinary control, it can be modulated: a paragraph narrowing with the music
    rearranges itself.
  */
  param('wrap', t('Ancho de caja'), { min: 0, max: 100, step: 0.5, default: 0, amount: 0 }),
  optionParam('align', t('Alineación'), [...TEXT_ALIGNS], 1),
  colorParam('fill', t('Color'), 0xffffff),
  param('fillAlpha', t('Opacidad del color'), { min: 0, max: 1, step: 0.01, default: 1, amount: 40 }),
  param('stroke', t('Grosor del contorno'), { min: 0, max: 20, step: 0.1, default: 0, amount: 50 }),
  colorParam('strokeColor', t('Color del contorno'), 0x000000),
]

export const TEXT_PARAM_MAP: Record<string, ParamDef | undefined> = Object.fromEntries(
  TEXT_PARAMS.map((p) => [p.key, p]),
)

/**
 * From this frame's ALREADY modulated values to the style PixiJS wants.
 *
 * A pure function with no PixiJS inside (only its type), so the conversions — %
 * of the short side to pixels, letter spacing relative to the size, line height
 * as a multiplier — can be checked without starting WebGL.
 */
export function buildTextStyle(
  values: ParamValues,
  family: string,
  ctx: TextContext,
): TextStyleOptions {
  const u = unidad(ctx)
  const fontSize = Math.max(1, values.size * u)
  const wrapWidth = values.wrap * (ctx.width / 100)
  const style: TextStyleOptions = {
    fontFamily: family,
    fontSize,
    // The EXACT number is passed, not rounded to hundreds: with a variable font
    // the browser interpolates the axis, so the weight rises continuously
    // instead of jumping from weight to weight.
    fontWeight: String(Math.round(values.weight)) as TextStyleOptions['fontWeight'],
    fill: { color: values.fill, alpha: Math.max(0, Math.min(1, values.fillAlpha)) },
    letterSpacing: (values.tracking / 100) * fontSize,
    // PixiJS wants the line height in PIXELS; the control is a multiplier of
    // the size, which is how it is thought about («one and a half lines»).
    lineHeight: values.lineHeight * fontSize,
    align: ALIGN_CSS[Math.round(values.align)] ?? 'center',
    // At 0 there is no box: the text takes up whatever it takes up and only the
    // written line breaks split it.
    wordWrap: wrapWidth > 0,
    wordWrapWidth: Math.max(1, wrapWidth),
    // Without this, a word longer than the box overflows instead of breaking.
    breakWords: true,
  }
  if (values.stroke > 0) {
    style.stroke = { color: values.strokeColor, width: values.stroke * u, join: 'round' }
  }
  return style
}

/**
 * The drawn text's signature: if it does not change, there is no need to
 * rasterise again.
 *
 * This is NOT an optional optimisation. Rasterising text means drawing it on a
 * 2D canvas and uploading it to the GPU as a texture; doing it every frame «just
 * in case» would cost milliseconds per layer, and a text layer's controls are
 * born static, so almost always nothing would have changed.
 *
 * Three things go into the signature and it is worth knowing why:
 *
 * - **The format**, because the sizes are relative to the stage's short side.
 * - **The font generation**: a font finishing its load AFTER the first draw
 *   would leave the text in the fallback typeface forever, and no error would
 *   show anywhere.
 * - **The rounded values**: they are quantised on purpose (the size to half a
 *   tenth, the weight to a whole number) so a modulated control's jitter does
 *   not trigger a re-rasterisation per frame without showing on screen.
 */
export function textSignature(
  content: string,
  values: ParamValues,
  family: string,
  ctx: TextContext,
  fontGeneration: number,
): string {
  const redondeado = TEXT_PARAMS.filter((p) => p.control !== 'text')
    .map((p) => (values[p.key] ?? 0).toFixed(p.key === 'lineHeight' ? 3 : 1))
    .join(',')
  return `${family}|${fontGeneration}|${ctx.width}x${ctx.height}|${redondeado}|${content}`
}
