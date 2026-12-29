import { t } from '../i18n'
import type { Graphics } from 'pixi.js'
import { colorParam, optionParam, param, type ParamDef, type ParamValues } from '../effects/types'
import type { PathPoint, ShapeKind } from '../store/tree'
import { distortPath, samplePath, trimPath } from './path'

/**
 * The SHAPE registry: the layers that are drawn instead of loaded.
 *
 * It is the effect registry's sibling and follows the same idea — each shape is
 * a self-contained object that declares its controls and what it does with them,
 * and the engine knows no shape's name — but it lives apart on purpose: an
 * effect TRANSFORMS pixels that already exist and a shape CREATES them.
 * Confusing them was the mistake to avoid; putting this into `EffectDef` would
 * force the whole filter engine to know about a case that is not a filter.
 *
 * The controls are `ParamDef` (the same ones the effects and the placement use),
 * so the panel paints them with the usual controls and they inherit audio
 * sensitivity, the band, the response and the LFOs for free.
 */

/** What the shape needs to know about the stage in order to draw itself. */
export interface ShapeContext {
  width: number
  height: number
  /** The path's points (only the `path` shape uses them). */
  points?: readonly PathPoint[]
}

export interface ShapeDef {
  kind: ShapeKind
  label: string
  params: ParamDef[]
  /**
   * Draws the shape with this frame's ALREADY modulated values.
   *
   * It is drawn centred on the origin: what places it is the node's
   * «Colocación» block, just as with an image. If the shape were drawn in the
   * corner, rotating or scaling it would happen around a point that is not its
   * centre and it would have to be compensated from outside.
   */
  draw(g: Graphics, values: ParamValues, ctx: ShapeContext): void
}

/**
 * The sizes go as a % of the stage's SHORT SIDE.
 *
 * It is the same decision already taken with the axis offset in «Simetría»:
 * against the short side, the control's travel means the same in 16:9 as in
 * 9:16, and a circle at 50 % is equally large in both. Against the width,
 * changing format would shrink or inflate every shape in the project.
 */
const unidad = (ctx: ShapeContext) => Math.min(ctx.width, ctx.height) / 100

/** The controls every shape has: fill and stroke. */
const PINTURA: ParamDef[] = [
  colorParam('fill', t('Relleno'), 0xff2d55),
  // 0 = no fill, stroke only. It is what allows «line» shapes with no separate
  // switch, and it can be modulated on top of that.
  param('fillAlpha', t('Opacidad del relleno'), {
    min: 0,
    max: 1,
    step: 0.01,
    default: 1,
    amount: 40,
  }),
  param('stroke', t('Grosor del contorno'), { min: 0, max: 40, step: 0.5, default: 0, amount: 50 }),
  colorParam('strokeColor', t('Color del contorno'), 0xffffff),
  /*
    Where the stroke is painted relative to the figure's edge. It is not a whim:
    it changes the shape's effective SIZE. With the stroke outside, a circle of
    60 with a 10 border measures 70; with the stroke inside it still measures 60
    and what it eats is the fill. When aligning shapes or fitting them inside a
    mask, that difference is precisely what throws the montage out.

    CENTRE by default, which is what it did before this control existed
    (PixiJS's factory value) and what keeps any already saved project the
    same.
  */
  optionParam('strokeAlign', t('Posición del contorno'), [t('Interior'), t('Centro'), t('Exterior')], 1),
]

/**
 * From the chosen option to the number PixiJS wants.
 *
 * It runs backwards on purpose: in PixiJS `alignment` 1 is INSIDE and 0 is
 * OUTSIDE, which is the opposite of how the list reads. Translating it here, in
 * one place, saves having to remember it in every shape.
 */
const ALINEACION = [1, 0.5, 0]

/** Applies fill and stroke. The four shapes share it. */
function pintar(g: Graphics, v: ParamValues, ctx: ShapeContext) {
  if (v.fillAlpha > 0) g.fill({ color: v.fill, alpha: v.fillAlpha })
  // The width also goes as a % of the short side: were it in canvas pixels, the
  // same project exported at 4K would have a stroke four times thinner.
  if (v.stroke > 0) {
    g.stroke({
      color: v.strokeColor,
      width: v.stroke * unidad(ctx),
      // The index can arrive out of range if a saved project carries a value
      // from a version with more options: it falls back to centre, which is the
      // usual behaviour.
      alignment: ALINEACION[Math.round(v.strokeAlign)] ?? 0.5,
    })
  }
}

export const SHAPES: ShapeDef[] = [
  {
    kind: 'rect',
    label: t('Rectángulo'),
    params: [
      param('width', t('Ancho'), { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      param('height', t('Alto'), { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      // The rounding goes as a % of the rectangle's OWN shorter side, not the
      // stage's: at 100 % a long bar ends up with semicircular ends — a pill —
      // instead of deforming.
      param('radius', t('Esquinas'), { min: 0, max: 100, step: 1, default: 0, amount: 60 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      const w = v.width * u
      const h = v.height * u
      const r = (Math.min(w, h) / 2) * (v.radius / 100)
      if (r > 0) g.roundRect(-w / 2, -h / 2, w, h, r)
      else g.rect(-w / 2, -h / 2, w, h)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'ellipse',
    label: t('Elipse'),
    params: [
      param('width', t('Ancho'), { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      param('height', t('Alto'), { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      g.ellipse(0, 0, (v.width * u) / 2, (v.height * u) / 2)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'polygon',
    label: t('Polígono'),
    params: [
      // The sides are rounded when drawing: modulating them with the audio
      // makes the figure change shape in steps with the music, which is exactly
      // the point.
      param('sides', t('Lados'), { min: 3, max: 16, step: 1, default: 6, amount: 50 }),
      param('radius', t('Tamaño'), { min: 0, max: 120, step: 0.5, default: 35, amount: 45 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      // `regularPoly` starts its first vertex to the right; it is turned a
      // quarter turn so it points UP, which is how a polygon is drawn in any
      // editor.
      g.regularPoly(0, 0, v.radius * unidad(ctx), Math.round(v.sides), -Math.PI / 2)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'star',
    label: t('Estrella'),
    params: [
      param('sides', t('Puntas'), { min: 3, max: 16, step: 1, default: 5, amount: 50 }),
      param('radius', t('Tamaño'), { min: 0, max: 120, step: 0.5, default: 35, amount: 45 }),
      // How deep the valleys sink against the points. Near 1 the star becomes a
      // polygon; near 0, a burst of needles.
      param('inner', t('Hundido'), { min: 0.05, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const r = v.radius * unidad(ctx)
      g.star(0, 0, Math.round(v.sides), r, r * v.inner, -Math.PI / 2)
      pintar(g, v, ctx)
    },
  },
  {
    /**
     * Path: a line through the points marked with the pen (2026-09-19).
     *
     * What makes it audio-reactive is the TRIMMING: «Inicio», «Fin» and
     * «Desplazamiento» say which stretch of the line is visible, so with the
     * sound the line draws itself, erases itself or runs along the path. It is
     * After Effects' «trim paths», and the smoothing saves having to handle
     * Bézier handles: the curve passes through the points.
     */
    kind: 'path',
    label: t('Trazado'),
    params: [
      param('smooth', t('Suavizado'), { min: 0, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      optionParam('closed', t('Forma'), [t('Abierto'), t('Cerrado')], 0),
      /*
        «Distorsión» (2026-09-23) is the strong sibling of «Suavizado»: it does
        not decide how the line curves, it throws it off course. Up to 100 % of
        the stage's short side, which is enough to leave the path
        unrecognisable — Hugo's own measure: with a low ceiling, once it is
        hooked to the sound it falls short.
      */
      param('distort', t('Distorsión'), { min: 0, max: 100, step: 0.5, default: 0, amount: 60 }),
      param('distortDetail', t('Detalle'), { min: 1, max: 24, step: 0.5, default: 4, amount: 40 }),
      optionParam('distortType', t('Tipo de distorsión'), [t('Suave'), t('Angular')], 0),
      // A whole loop of the noise goes from 0 to 100: hooked to an LFO, the
      // wobble travels along the path and comes back without a jump.
      param('distortPhase', t('Fase'), { min: 0, max: 100, step: 0.5, default: 0, amount: 50 }),
      // Another shape with the same amount. It is not modulated: jumping seed
      // with the sound is not a wobble, it is a flicker.
      param('distortSeed', t('Semilla'), { min: 0, max: 99, step: 1, default: 0 }),
      param('trimStart', t('Inicio'), { min: 0, max: 100, step: 0.5, default: 0, amount: 50 }),
      param('trimEnd', t('Fin'), { min: 0, max: 100, step: 0.5, default: 100, amount: 50 }),
      param('trimOffset', t('Desplazamiento'), { min: -100, max: 100, step: 0.5, default: 0, amount: 50 }),
      colorParam('fill', t('Relleno'), 0xff2d55),
      param('fillAlpha', t('Opacidad del relleno'), { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('stroke', t('Grosor'), { min: 0, max: 40, step: 0.5, default: 2, amount: 50 }),
      colorParam('strokeColor', t('Color de la línea'), 0xffffff),
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      // The handles scale with the point: they are stored relative, so leaving
      // them out here drew the path straight while the editor showed it curved.
      const puntos = (ctx.points ?? []).map((p) => ({
        x: p.x * u,
        y: p.y * u,
        hIn: p.hIn && { x: p.hIn.x * u, y: p.hIn.y * u },
        hOut: p.hOut && { x: p.hOut.x * u, y: p.hOut.y * u },
      }))
      if (puntos.length < 2) return
      const cerrado = Math.round(v.closed) === 1
      // The distortion goes on the sampled line and BEFORE the trimming, so the
      // fill and the visible stretch travel with it.
      const linea = distortPath(samplePath(puntos, cerrado, v.smooth), cerrado, {
        amplitud: (v.distort / 100) * Math.min(ctx.width, ctx.height),
        detalle: v.distortDetail,
        fase: v.distortPhase / 100,
        semilla: Math.round(v.distortSeed),
        angular: Math.round(v.distortType) === 1,
      })
      // The fill belongs to the WHOLE figure (the trimming is the line's): only
      // if it is closed, since open it encloses nothing.
      if (cerrado && v.fillAlpha > 0 && puntos.length >= 3) {
        g.poly(linea.flatMap((p) => [p.x, p.y]))
        g.fill({ color: v.fill, alpha: v.fillAlpha })
      }
      if (v.stroke > 0) {
        for (const trozo of trimPath(linea, cerrado, v.trimStart, v.trimEnd, v.trimOffset)) {
          g.moveTo(trozo[0].x, trozo[0].y)
          for (let i = 1; i < trozo.length; i++) g.lineTo(trozo[i].x, trozo[i].y)
          g.stroke({ color: v.strokeColor, width: v.stroke * u, cap: 'round', join: 'round' })
        }
      }
    },
  },
]

export const SHAPE_MAP: Record<string, ShapeDef | undefined> = Object.assign(
  // No prototype: a file asking for type "constructor" must get `undefined`.
  Object.create(null),
  Object.fromEntries(SHAPES.map((s) => [s.kind, s]),),
)
