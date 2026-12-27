import { t } from '../../i18n'
import { BulgePinchFilter, RadialBlurFilter } from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { param, type EffectDef } from '../types'

/**
 * Lens: what a piece of glass in front of the camera would do.
 *
 * Fisheye and radial blur come from `pixi-filters`, which was already installed
 * and barely used — 38 filters shipped, 8 wired up. Now that an effect is a
 * ~20-line object, wiring one costs almost nothing.
 */
export const LENS_EFFECTS: EffectDef[] = [
  {
    type: 'fisheye',
    label: t('Ojo de pez'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      // Negative sinks the image (concave); positive bulges it (fish eye).
      param('strength', t('Curvatura'), { min: -1, max: 1, step: 0.01, default: 0.4 }),
      param('radius', t('Radio'), { min: 5, max: 100, step: 1, default: 60, amount: 30 }),
    ],
    create: () => new BulgePinchFilter(),
    apply: (f, v, ctx) => {
      const lens = f as BulgePinchFilter
      lens.strength = v.strength
      // The radius goes as a % of the short side: that way the effect looks the
      // same in 16:9 as in 9:16, instead of depending on the format's pixels.
      lens.radius = (Math.min(ctx.width, ctx.height) * v.radius) / 100
      // CAREFUL: this filter wants the centre NORMALISED (0..1), not in pixels
      // — the other way round from Twist or Zoom blur. Passing it in pixels sent
      // it off the canvas and the deformation was invisible.
      lens.center = { x: 0.5, y: 0.5 }
    },
  },
  {
    type: 'radialBlur',
    label: t('Desenfoque de giro'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('angle', t('Ángulo'), { min: 0, max: 60, step: 0.5, default: 0, amount: 50 }),
      // How far the twist reaches, as a % of the short side. 100 = the whole canvas.
      param('radius', t('Alcance'), { min: 5, max: 100, step: 1, default: 100, amount: 30 }),
    ],
    create: () => new RadialBlurFilter(),
    apply: (f, v, ctx) => {
      const blur = f as RadialBlurFilter
      blur.angle = v.angle
      blur.radius = (Math.min(ctx.width, ctx.height) * v.radius) / 100
      blur.center = { x: ctx.width / 2, y: ctx.height / 2 }
      blur.kernelSize = 15
    },
  },
  {
    /**
     * RADIAL chromatic aberration: the channels separate fanning out from the
     * centre, which is what a cheap lens really does.
     *
     * It is not the same as «Separación RGB», which shifts the three channels
     * in a straight line: that one is the digital glitch look, this one the
     * optical one.
     */
    type: 'chromatic',
    label: t('Aberración cromática'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('amount', t('Cantidad'), { min: 0, max: 8, step: 0.05, default: 1, amount: 60 }),
      // How fast it grows towards the edges: 1 = linear, 2 = corners only.
      param('falloff', t('Caída'), { min: 0.5, max: 4, step: 0.05, default: 2, amount: 20 }),
    ],
    create: () =>
      makeShader({
        name: 'chromatic',
        uniforms: { uAmount: 1, uFalloff: 2 },
        fragment: `
uniform float uAmount;
uniform float uFalloff;

void main(void) {
    // In STAGE coordinates, so the centre is the canvas's centre and not that
    // of some arbitrary slice of the pooled texture.
    vec2 p = uvToCanvas(vTextureCoord);
    vec2 desdeCentro = p - 0.5;
    // The separation grows towards the edges: at the centre there is no
    // aberration, just as in a real lens.
    float caida = pow(clamp(length(desdeCentro) * 2.0, 0.0, 1.0), uFalloff);
    vec2 empuje = desdeCentro * caida * uAmount * 0.02;

    // Red inwards, blue outwards; green stays as the reference.
    float r = sampleAt(canvasToUv(p - empuje)).r;
    vec4  g = sampleAt(vTextureCoord);
    float b = sampleAt(canvasToUv(p + empuje)).b;
    finalColor = vec4(r, g.g, b, g.a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uAmount', v.amount)
      s.set('uFalloff', v.falloff)
    },
  },
  {
    /**
     * Glass grid: a grid of bevelled panels in front of the layer, with the
     * image REFRACTED inside each one.
     *
     * How it works, which is what makes it look like glass and not like a grid
     * drawn on top: for each pixel it works out which cell it falls in and how
     * inclined the panel's surface is there (flat in the centre, sloped on the
     * edges' bevel). That inclination does three things at once, just like real
     * glass:
     *
     *  1. it shifts where the pixel is read from (refraction), and each panel
     *     also acts as a magnifier around its own centre (hence each cell's
     *     slice of image coming out displaced and independent of its
     *     neighbour's);
     *  2. it separates the colour channels ONLY where it is sloped, so the
     *     chromatic aberration concentrates on the edges and does not dirty the
     *     cell's centre;
     *  3. it receives light from a fixed source at the top left, which gives the
     *     bright edge and the dark edge that separate one panel from the next.
     *
     * It is all ONE pass and in screen space: there is no geometry, no
     * displacement map to load, no second sampling of the background. The
     * "background" seen through the glass is the layer itself — if what you want
     * is a video behind the grid, the grid goes on that video's layer (or on the
     * group containing it, and then it refracts the whole mix).
     */
    type: 'glassGrid',
    label: t('Rejilla de cristal'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('columns', t('Columnas'), { min: 1, max: 24, step: 1, default: 6, amount: 25 }),
      param('rows', t('Filas'), { min: 1, max: 24, step: 1, default: 4, amount: 25 }),
      param('refraction', t('Refracción'), { min: 0, max: 2, step: 0.01, default: 0.6 }),
      // How much each panel magnifies what is behind it. 1 = no magnification.
      param('magnify', t('Aumento'), { min: 0.5, max: 2, step: 0.01, default: 1.15, amount: 30 }),
      // How much of the cell the sloped edge takes, from border to centre.
      param('bevel', t('Bisel'), { min: 0.02, max: 0.6, step: 0.01, default: 0.18, amount: 20 }),
      param('highlight', t('Brillo del canto'), { min: 0, max: 2, step: 0.01, default: 0.7 }),
      param('dispersion', t('Aberración'), { min: 0, max: 4, step: 0.05, default: 1, amount: 30 }),
    ],
    create: () =>
      makeShader({
        name: 'glass-grid',
        uniforms: {
          uCols: 6,
          uRows: 4,
          uRefraction: 0.6,
          uMagnify: 1.15,
          uBevel: 0.18,
          uHighlight: 0.7,
          uDispersion: 1,
        },
        fragment: `
uniform float uCols;
uniform float uRows;
uniform float uRefraction;
uniform float uMagnify;
uniform float uBevel;
uniform float uHighlight;
uniform float uDispersion;

void main(void) {
    // In STAGE coordinates: the grid has to be nailed to the canvas, not to
    // whichever slice of the pooled texture this filter happened to get.
    vec2 p = uvToCanvas(vTextureCoord);
    vec2 celdas = vec2(max(1.0, floor(uCols)), max(1.0, floor(uRows)));

    vec2 rejilla = p * celdas;
    vec2 id = floor(rejilla);
    // -1..1 from ITS cell's centre: that way the bevel measures the same in all
    // four corners with no special cases.
    vec2 dentro = fract(rejilla) * 2.0 - 1.0;

    // The panel surface's inclination. Flat at the centre (0) and growing
    // towards the edge: it is the glass's "normal", flattened to 2D.
    float b = clamp(uBevel, 0.001, 0.9);
    vec2 pendiente = vec2(
        smoothstep(1.0 - b, 1.0, abs(dentro.x)) * sign(dentro.x),
        smoothstep(1.0 - b, 1.0, abs(dentro.y)) * sign(dentro.y)
    );
    float canto = max(abs(pendiente.x), abs(pendiente.y));

    // Each panel acts as a magnifier around its own centre. This is what makes
    // each cell's slice of image go its own way.
    vec2 centro = (id + 0.5) / celdas;
    vec2 leido = centro + (p - centro) / max(0.05, uMagnify);

    // Refraction: where the surface is sloped, the light bends. The bend is
    // measured as a fraction of a CELL, so the grid behaves the same with 3
    // columns as with 20, and in 16:9 as in 9:16.
    leido -= pendiente * uRefraction * 0.35 / celdas;

    // Chromatic aberration ONLY on the edge: it is multiplied by "canto", which
    // is 0 at the panel's centre. The channels separate along the inclination
    // itself, which is the direction the glass refracts in.
    vec2 dispersion = pendiente * uDispersion * 0.004 * canto;
    float r = sampleAt(canvasToUv(leido + dispersion)).r;
    vec4  g = sampleAt(canvasToUv(leido));
    float azul = sampleAt(canvasToUv(leido - dispersion)).b;
    vec4 color = vec4(r, g.g, azul, g.a);

    // A fixed light at the top left. The edge facing the light brightens and
    // the opposite one dims: without this the grid reads as a flat mosaic.
    vec2 luz = normalize(vec2(-0.55, -0.83));
    float lambert = dot(pendiente, luz) * canto;
    color.rgb += lambert * uHighlight * 0.6 * color.a;
    // A bright sliver on the ridge itself, which is what separates one panel from its neighbour.
    color.rgb += pow(canto, 6.0) * uHighlight * 0.25 * color.a;

    // Premultiplied: the colour can never exceed its own alpha.
    finalColor = vec4(min(max(color.rgb, 0.0), vec3(color.a)), color.a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uCols', Math.max(1, Math.round(v.columns)))
      s.set('uRows', Math.max(1, Math.round(v.rows)))
      s.set('uRefraction', v.refraction)
      s.set('uMagnify', v.magnify)
      s.set('uBevel', v.bevel)
      s.set('uHighlight', v.highlight)
      s.set('uDispersion', v.dispersion)
    },
  },
]
