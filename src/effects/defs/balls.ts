import { t } from '../../i18n'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { GlyphAtlas } from '../../engine/glyphAtlas'
import { decodeSvgList } from '../../shapes/svgStamp'
import { bundledProjectFont, DEFAULT_BUNDLED_ID, fontGeneration } from '../../fonts'
import {
  colorParam,
  fontParam,
  optionParam,
  param,
  svgListParam,
  textParam,
  unpackRgb,
  type EffectDef,
} from '../types'

/**
 * Balls — the equivalent of After Effects' «CC Ball Action».
 *
 * It splits the canvas into a grid and replaces each cell with a SPHERE that
 * takes the colour of the image underneath. What sets it apart from «Semitono»
 * (which already exists and also makes dots) are three things: the spherical
 * relief, the grid's scatter and that the size can depend on the brightness.
 *
 * With the shape set to «Carácter», each cell stamps a character from a string
 * instead of the sphere, in whichever project font is chosen. The letters are
 * drawn once into a strip (`GlyphAtlas`) and the shader reads them; everything
 * else — image colour, size by brightness, scatter, rotation — works just as it
 * does with the sphere. The relief does not: a sphere's shading means nothing
 * over a letter, and for volume there is already the «Relieve» effect, which
 * works on any silhouette.
 *
 * With the shape set to «SVG» (Hugo's idea, 2026-09-22) the stamp is one or
 * several imported SVGs instead of characters. They go into the same strip —
 * rasterised instead of typed — so the shader does not tell them apart from a
 * letter, and with several of them «Reparto» spreads them across the grid.
 *
 * «Color» decides what each ball is painted with, whatever its shape: the image
 * underneath (as it always was) or a colour picked by hand. The alpha is still
 * the image's, so where the image is transparent there are no balls either.
 *
 * WHAT IT DOES NOT DO, so as not to oversell it: the original CC Ball can flip
 * the grid in 3D (its *Rotation Axis* and *Rotation* controls), with some balls
 * covering others. That is real geometry — each ball is a sphere in space — and
 * it does not fit in a single-pass shader, which can only decide each pixel's
 * colour by looking at the input texture. Here the grid turns in the plane and
 * the relief is a faked shading from a spherical normal.
 */
export const BALL_EFFECTS: EffectDef[] = [
  {
    type: 'balls',
    label: t('Bolas'),
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      // First, because it changes what the controls below mean. Sphere by
      // default: a project saved before the character existed still looks
      // exactly the same.
      optionParam('shape', t('Forma'), [t('Esfera'), t('Carácter'), 'SVG'], 0),
      // The grid's spacing in stage pixels: it rules how many balls there are.
      param('spacing', t('Separación'), { min: 4, max: 160, step: 1, default: 28, amount: 40 }),
      // How much of its cell each ball takes. Above 1 they touch.
      param('size', t('Tamaño'), { min: 0.05, max: 1.4, step: 0.01, default: 0.85, amount: 50 }),
      // 0 = all alike; 1 = the pixel's brightness rules the size (dark parts
      // almost disappear). It is the "they change size according to the
      // image".
      param('byLuma', t('Tamaño por brillo'), { min: 0, max: 1, step: 0.01, default: 0, amount: 60 }),
      // Spherical shading: 0 = flat discs, 1 = balls with volume. Only with the
      // shape set to «Esfera».
      param('relief', t('Relieve'), { min: 0, max: 1, step: 0.01, default: 0.7, amount: 25 }),
      // The grid's scatter. Each cell is always displaced by the same amount
      // (the randomness comes from its position, not from the clock), so it does
      // not jitter.
      param('scatter', t('Dispersión'), { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('spin', t('Giro de rejilla'), { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // «Imagen» keeps what it always did, so an old project looks the same.
      optionParam('colorMode', t('Color'), [t('Imagen'), t('A elegir')], 0),
      colorParam('tint', t('Color elegido'), 0xffffff),
      // What follows only counts with the shape set to «Carácter».
      textParam('chars', t('Caracteres'), 'AUDIO'),
      fontParam('font', t('Fuente'), bundledProjectFont(DEFAULT_BUNDLED_ID).id),
      // Only with the shape set to «SVG». Imported from the panel.
      svgListParam('svgs', 'SVG'),
      // «En orden» reads the string left to right and top to bottom across the
      // grid; «Al azar» gives each cell a fixed character, which does not
      // jitter for the same reason as the scatter.
      optionParam('order', t('Reparto'), [t('En orden'), t('Al azar')], 0),
      // The same range as a text layer's weight. It can be modulated: with a
      // variable font the letters fatten with the kick. The strip is redrawn in
      // steps of 10 (see `quantizeWeight`), not on every frame.
      param('weight', t('Grosor'), { min: 1, max: 1000, step: 1, default: 400, amount: 30 }),
    ],
    create: () => {
      const glyphs = new GlyphAtlas()
      const filtro = makeShader({
        name: 'balls',
        uniforms: {
          uSpacing: 28,
          uSize: 0.85,
          uByLuma: 0,
          uRelief: 0.7,
          uScatter: 0,
          uSpin: 0,
          uAspect: 1,
          uShape: 0,
          uCount: 0,
          uGrid: 1,
          uOrder: 0,
          uColorMode: 0,
          uTintR: 1,
          uTintG: 1,
          uTintB: 1,
        },
        textures: { uGlyphs: glyphs.source },
        // `textureLod` and `textureSize` (see `sello`) only exist in GLSL ES 3.00.
        es300: true,
        fragment: `
uniform sampler2D uGlyphs;
uniform float uSpacing;
uniform float uSize;
uniform float uByLuma;
uniform float uRelief;
uniform float uScatter;
uniform float uSpin;
uniform float uAspect;
uniform float uShape;
uniform float uCount;
uniform float uGrid;
uniform float uOrder;
uniform float uColorMode;
uniform float uTintR;
uniform float uTintG;
uniform float uTintB;

// The colour a ball is painted with: the image's (straight, not premultiplied)
// or the one picked by hand.
vec3 tono(vec4 color) {
    if (uColorMode > 0.5) return vec3(uTintR, uTintG, uTintB);
    return color.a > 0.0 ? color.rgb / color.a : color.rgb;
}

/*
  A character stamped into the cell. It receives the same the sphere has already
  worked out (position within the cell, radius and colour) so both shapes respond
  alike to the scatter, the rotation and the size by brightness.
*/
vec4 sello(vec2 dentro, vec2 celda, float radio, float paso, vec4 color) {
    if (uCount < 0.5 || radio <= 0.0) return vec4(0.0);

    // The character's box is the square that encloses the ball.
    vec2 g = dentro / (2.0 * radio) + 0.5;
    if (g.x < 0.0 || g.y < 0.0 || g.x > 1.0 || g.y > 1.0) return vec4(0.0);

    // Which character it is due. In order: the cell's reading position (row
    // times the grid's columns, plus the column). It is rounded before the
    // modulo: a float that should be 3 and is worth 2.9999 would pick another
    // letter.
    float indice;
    if (uOrder > 0.5) {
        indice = floor(hash21(celda + 71.3) * uCount);
    } else {
        float columnas = ceil(uAspect / paso);
        indice = mod(floor(celda.y * columnas + celda.x + 0.5), uCount);
    }
    indice = floor(indice + 0.5);
    if (indice >= uCount) indice = 0.0;

    vec2 hueco = vec2(floor(mod(indice, uGrid) + 0.5), floor(indice / uGrid));
    vec2 uv = (hueco + g) / uGrid;

    // The mipmap level is computed by hand instead of letting the GPU deduce
    // it: between two neighbouring cells the coordinate jumps from cell to cell,
    // the automatic derivative shoots up and the letter's edge would be read at
    // the wrong level. One stage pixel is worth 1/height, and the character's
    // box measures 2·radius cells; multiplied by the strip's side, texels per
    // pixel.
    float d = (1.0 / uOutputTexture.y) / paso / (2.0 * radio) / uGrid;
    float lado = float(textureSize(uGlyphs, 0).x);
    float nivel = max(0.0, log2(max(d * lado, 0.000001)));
    float piso = floor(nivel);
    // Two levels and the blend between them: the sampler only filters WITHIN a
    // level (see GlyphAtlas), and without this a letter growing with the kick
    // would jump in sharpness at every level change.
    float tinta = mix(
        textureLod(uGlyphs, uv, piso).a,
        textureLod(uGlyphs, uv, piso + 1.0).a,
        nivel - piso);

    vec3 rgb = tono(color);
    float a = color.a * tinta;
    return vec4(rgb * a, a);
}

void main(void) {
    // Work happens in STAGE coordinates and in square units: using the texture
    // coordinate as it comes, the balls would come out oval in any format that
    // was not square.
    vec2 mesa = uvToCanvas(vTextureCoord);
    vec2 cuadrado = vec2(mesa.x * uAspect, mesa.y);

    // The grid turned around the centre.
    vec2 centro = vec2(0.5 * uAspect, 0.5);
    vec2 girado = rotate2d(cuadrado - centro, radians(uSpin)) + centro;

    float paso = max(0.002, uSpacing / 1000.0);
    vec2 celda = floor(girado / paso);
    vec2 dentro = fract(girado / paso) - 0.5;

    // A stable scatter: it depends ONLY on which cell it is, so it does not boil.
    vec2 empuje = vec2(hash21(celda), hash21(celda + 37.7)) - 0.5;
    dentro -= empuje * uScatter;

    // The ball's colour is its cell's, not the pixel's: that is why it is read
    // at the cell's CENTRE and not where we happen to be painting.
    vec2 centroCelda = (celda + 0.5 + empuje * uScatter) * paso;
    vec2 desgirado = rotate2d(centroCelda - centro, radians(-uSpin)) + centro;
    vec2 lectura = vec2(desgirado.x / uAspect, desgirado.y);
    vec4 color = sampleAt(canvasToUv(lectura));

    // Radius: fixed, or ruled by the cell's brightness.
    float brillo = lumaOf(color);
    float radio = 0.5 * uSize * mix(1.0, brillo, uByLuma);

    if (uShape > 0.5) {
        finalColor = sello(dentro, celda, radio, paso, color);
        return;
    }

    float d = length(dentro);
    if (d > radio || radio <= 0.0) {
        finalColor = vec4(0.0);
        return;
    }

    // A one-pixel soft edge. It is computed by hand and not with fwidth(),
    // which is not available in this GLSL profile. One stage pixel is worth
    // 1/height, and the local coordinate goes in cell units, so it has to be
    // divided.
    float px = max(0.0015, (1.0 / uOutputTexture.y) / paso);
    float dentroBola = 1.0 - smoothstep(radio - px, radio, d);

    // Relief: a sphere's normal is reconstructed from the distance to the
    // centre and it is lit from the top left. That is what makes it look like a
    // ball and not a disc.
    float z = sqrt(max(0.0, 1.0 - pow(d / max(radio, 0.0001), 2.0)));
    vec3 normal = normalize(vec3(dentro / max(radio, 0.0001), z));
    vec3 luz = normalize(vec3(-0.4, -0.5, 0.75));
    float difusa = clamp(dot(normal, luz), 0.0, 1.0);
    float brilloEspecular = pow(difusa, 24.0);
    float sombreado = mix(1.0, 0.35 + 0.85 * difusa, uRelief);

    vec3 rgb = tono(color);
    rgb = rgb * sombreado + brilloEspecular * uRelief * 0.5;

    float a = color.a * dentroBola;
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * a, a);
}`,
      })
      // The strip hangs off the filter: `apply` receives it there so it can be
      // redrawn when the characters, the font or the weight change.
      ;(filtro as ShaderFilter & { glyphs?: GlyphAtlas }).glyphs = glyphs
      return filtro
    },
    apply: (f, v, ctx, statics) => {
      const s = f as ShaderFilter & { glyphs?: GlyphAtlas }
      s.set('uSpacing', v.spacing)
      s.set('uSize', v.size)
      s.set('uByLuma', v.byLuma)
      s.set('uRelief', v.relief)
      s.set('uScatter', v.scatter)
      s.set('uSpin', v.spin)
      s.set('uAspect', ctx.width / Math.max(1, ctx.height))

      s.set('uColorMode', Math.round(v.colorMode) === 1 ? 1 : 0)
      const { r, g, b } = unpackRgb(v.tint)
      s.set('uTintR', r)
      s.set('uTintG', g)
      s.set('uTintB', b)

      const forma = Math.round(v.shape)
      // Character and SVG share the shader's path: both are a stamp in the strip.
      s.set('uShape', forma >= 1 ? 1 : 0)
      // With the sphere the strip is not touched: no text is measured or drawn.
      if (forma < 1 || !s.glyphs) return
      if (forma === 2) s.glyphs.syncSvgs(decodeSvgList(statics.text('svgs')))
      else s.glyphs.sync(statics.text('chars'), statics.text('font'), v.weight, fontGeneration())
      s.set('uCount', s.glyphs.count)
      s.set('uGrid', s.glyphs.grid)
      s.set('uOrder', Math.round(v.order) === 1 ? 1 : 0)
    },
  },
]
