import { t } from '../../i18n'
import { NoiseFilter } from 'pixi.js'
import {
  PixelateFilter,
  DotFilter,
  DropShadowFilter,
  AdvancedBloomFilter,
  GlowFilter,
  OldFilmFilter,
  AsciiFilter,
  KawaseBlurFilter,
  EmbossFilter,
} from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { colorParam, param, unpackRgb, type EffectDef } from '../types'

/** Texture and grain. */
export const STYLE_EFFECTS: EffectDef[] = [
  {
    type: 'pixelate',
    label: t('Pixelar'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('size', t('Tamaño'), { min: 1, max: 200, step: 1, default: 1 })],
    isNeutral: (v) => v.size <= 1,
    create: () => new PixelateFilter(),
    apply: (f, v) => {
      ;(f as PixelateFilter).size = v.size
    },
  },
  {
    type: 'noise',
    label: t('Granulado'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('amount', t('Intensidad'), { min: 0, max: 1, step: 0.01, default: 0, amount: 50 }),
    ],
    // The seed is fixed per effect so the grain stays still instead of boiling
    // like a detuned TV — and, being derived from the effect id, it is the same
    // on every load, which is what makes the project render identically twice.
    isNeutral: (v) => v.amount === 0,
    create: (ctx) => {
      const f = new NoiseFilter()
      f.seed = ctx.seed
      return f
    },
    apply: (f, v) => {
      ;(f as NoiseFilter).noise = v.amount
    },
  },
  {
    /**
     * Median: for each pixel, the MEDIAN of its nine neighbours.
     *
     * It is not a blur, and the difference is exactly what is asked of it. A
     * blur averages, so it melts everything alike and takes the edges with it.
     * The median CHOOSES a value that already existed in the neighbourhood: it
     * unifies similar areas into flat patches and leaves the edges in place.
     * Hence the finish between paint and plastic, and hence its use for cleaning
     * up the noise or the grain of another effect without blurring the image.
     *
     * It is computed with a SORTING NETWORK, not by sorting the nine values:
     * only the comparisons that lead to the middle one are needed, and each
     * GLSL `min`/`max` works on all four channels at once. Really sorting would
     * cost three times as much in order to throw eight of the nine results
     * away.
     *
     * «Extensión» spreads the sampled points apart instead of adding more: the
     * effect grows without going past nine texture reads per pixel, which is
     * what really costs here. In exchange, opened wide it stops looking like a
     * median and starts looking like a broken mosaic — which is also useful.
     */
    type: 'median',
    label: t('Median'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('spread', t('Extensión'), { min: 1, max: 12, step: 0.5, default: 1, amount: 30 }),
    ],
    create: () =>
      makeShader({
        name: 'median',
        uniforms: { uSpread: 1 },
        fragment: `
uniform float uSpread;

/** Leaves the smaller in \`a\` and the larger in \`b\`, channel by channel. */
void orden(inout vec4 a, inout vec4 b) {
    vec4 t = min(a, b);
    b = max(a, b);
    a = t;
}

void main(void) {
    vec2 paso = pixelSize() * max(1.0, uSpread);

    // The nine neighbours, UNROLLED by hand. Not out of preference: filling
    // them with a loop and a counter of our own does not compile — an array's
    // index can only be a constant or a loop variable ("Index expression can
    // only contain const or loop symbols"), and the failure arrives as a "Could
    // not initialize shader" that does not say where the problem is.
    vec4 v[9];
    v[0] = sampleAt(vTextureCoord + vec2(-1.0, -1.0) * paso);
    v[1] = sampleAt(vTextureCoord + vec2( 0.0, -1.0) * paso);
    v[2] = sampleAt(vTextureCoord + vec2( 1.0, -1.0) * paso);
    v[3] = sampleAt(vTextureCoord + vec2(-1.0,  0.0) * paso);
    v[4] = sampleAt(vTextureCoord);
    v[5] = sampleAt(vTextureCoord + vec2( 1.0,  0.0) * paso);
    v[6] = sampleAt(vTextureCoord + vec2(-1.0,  1.0) * paso);
    v[7] = sampleAt(vTextureCoord + vec2( 0.0,  1.0) * paso);
    v[8] = sampleAt(vTextureCoord + vec2( 1.0,  1.0) * paso);

    // A partial sorting network over nine elements: each block discards the
    // extremes that can no longer be the median, until v[4] holds it. That is 19
    // comparisons instead of the ~36 of sorting all nine to throw eight away.
    //
    // It is McGuire's classic construction and it CANNOT be reordered by eye: it
    // gives a plausible but wrong result, and at a glance it looks a lot like a
    // median. It is checked against a real median, pixel by pixel.
    orden(v[0], v[3]); orden(v[1], v[4]); orden(v[2], v[5]);
    orden(v[0], v[1]); orden(v[0], v[2]);
    orden(v[4], v[5]); orden(v[3], v[5]);

    orden(v[1], v[2]); orden(v[3], v[4]);
    orden(v[1], v[3]); orden(v[1], v[6]);
    orden(v[4], v[6]); orden(v[2], v[6]);

    orden(v[2], v[3]); orden(v[4], v[7]);
    orden(v[2], v[4]); orden(v[3], v[7]);

    orden(v[4], v[8]); orden(v[3], v[8]);
    orden(v[3], v[4]);

    finalColor = v[4];
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uSpread', v.spread)
    },
  },
  {
    type: 'edges',
    label: t('Buscar trazados'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('strength', t('Intensidad'), { min: 0, max: 8, step: 0.05, default: 1 })],
    // Sobel: it leaves the outlines (edges) white on black.
    create: () =>
      makeShader({
        name: 'edges',
        uniforms: { uStrength: 1 },
        fragment: `
uniform float uStrength;

float lumaAt(vec2 uv) { return lumaOf(texture(uTexture, uv)); }

void main(void) {
    vec2 px = pixelSize();
    float tl = lumaAt(vTextureCoord + vec2(-px.x, -px.y));
    float t  = lumaAt(vTextureCoord + vec2( 0.0,  -px.y));
    float tr = lumaAt(vTextureCoord + vec2( px.x, -px.y));
    float l  = lumaAt(vTextureCoord + vec2(-px.x,  0.0));
    float r  = lumaAt(vTextureCoord + vec2( px.x,  0.0));
    float bl = lumaAt(vTextureCoord + vec2(-px.x,  px.y));
    float b  = lumaAt(vTextureCoord + vec2( 0.0,   px.y));
    float br = lumaAt(vTextureCoord + vec2( px.x,  px.y));

    float gx = (tl + 2.0 * l + bl) - (tr + 2.0 * r + br);
    float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
    float g = clamp(sqrt(gx * gx + gy * gy) * uStrength, 0.0, 1.0);

    float a = texture(uTexture, vTextureCoord).a;
    finalColor = vec4(vec3(g) * a, a);
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uStrength', v.strength)
    },
  },
  {
    type: 'dot',
    label: t('Semitono'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('grain', t('Grano'), { min: 0.3, max: 4, step: 0.01, default: 1 }),
      // Second knob, unreachable under the old one-param-per-effect model: the
      // screen angle is what separates a print halftone from a plain dot grid.
      param('angle', t('Ángulo de trama'), { min: 0, max: 90, step: 0.5, default: 5 }),
    ],
    create: () => new DotFilter(),
    apply: (f, v) => {
      const dot = f as DotFilter
      dot.scale = v.grain
      dot.angle = v.angle
    },
  },
  {
    /**
     * Relief: a bevel and lighting over the layer's CONTENT, not over its
     * rectangle. The image is treated as terrain whose height is the alpha (plus
     * the brightness, if «Interior» is raised), the slope is derived and it is
     * lit with a directional light: the face looking at the light lightens, the
     * opposite one darkens. On a cut-out PNG the bevel is born on the SILHOUETTE
     * — which is exactly what was asked for: the relief follows the drawing, not
     * the canvas.
     *
     * And since the height comes from what ARRIVES through the chain, a «Quitar
     * blancos» or an «Umbral» below change where the edge is: the bevel
     * repositions itself over the new cut. With «Interior» above 0, the texture
     * inside bulges too — that is the effect's "emboss" part.
     *
     * The slope is measured with a Sobel whose points are spread apart by
     * «Tamaño», the same trick as Median's «Extensión»: the bevel widens
     * without going past eight extra reads. Its honest limit: it is not a
     * distance-field bevel, so past ~20 px of size the edge softens instead of
     * going on growing as in Photoshop.
     *
     * «Luz» is the direction the light COMES FROM: 0° right, 90° up, 120°
     * Photoshop's top-left corner. It comes in static, but turning it with a
     * slow LFO is a light source circling the content.
     *
     * The relief's COLOUR is chosen, as in Photoshop's bevel: one for the lit
     * face and another for the shadow. With white and black (the default) it is
     * the classic relief; with a gold and a dark blue, heated metal. The
     * defaults reproduce exactly what the effect did before it had colour, so a
     * saved project does not change.
     */
    type: 'bevel',
    label: t('Relieve'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('size', t('Tamaño'), { min: 1, max: 24, step: 0.5, default: 6, amount: 30 }),
      param('strength', t('Intensidad'), { min: 0, max: 2, step: 0.01, default: 1, amount: 50 }),
      param('angle', t('Luz'), { min: 0, max: 360, step: 1, default: 120, amount: 0 }),
      param('interior', t('Interior'), { min: 0, max: 1, step: 0.01, default: 0.35, amount: 30 }),
      colorParam('light', t('Color luz'), 0xffffff),
      colorParam('shadow', t('Color sombra'), 0x000000),
    ],
    create: () =>
      makeShader({
        name: 'bevel',
        uniforms: {
          uSize: 6,
          uStrength: 1,
          uLx: -0.5,
          uLy: -0.866,
          uInterior: 0.35,
          uHr: 1,
          uHg: 1,
          uHb: 1,
          uSr: 0,
          uSg: 0,
          uSb: 0,
        },
        fragment: `
uniform float uSize;
uniform float uStrength;
uniform float uLx;
uniform float uLy;
uniform float uInterior;
uniform float uHr;
uniform float uHg;
uniform float uHb;
uniform float uSr;
uniform float uSg;
uniform float uSb;

/**
 * The terrain's height at a point: the alpha rules, and the brightness adds the
 * interior relief. Premultiplied colour works IN OUR FAVOUR: c.rgb already comes
 * multiplied by the alpha, so outside the silhouette the height is 0 with no
 * special case, and \`sampleAt\` returns 0 outside the texture's slice.
 */
float altura(vec2 uv) {
    vec4 c = sampleAt(uv);
    return c.a + uInterior * dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
}

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    vec2 d = pixelSize() * uSize;

    // The height's gradient by Sobel, with the eight neighbours spread uSize
    // pixels apart. Unrolled as in Median: indexing an array with a counter of
    // our own does not compile in GLSL.
    float h00 = altura(vTextureCoord + vec2(-d.x, -d.y));
    float h10 = altura(vTextureCoord + vec2( 0.0, -d.y));
    float h20 = altura(vTextureCoord + vec2( d.x, -d.y));
    float h01 = altura(vTextureCoord + vec2(-d.x,  0.0));
    float h21 = altura(vTextureCoord + vec2( d.x,  0.0));
    float h02 = altura(vTextureCoord + vec2(-d.x,  d.y));
    float h12 = altura(vTextureCoord + vec2( 0.0,  d.y));
    float h22 = altura(vTextureCoord + vec2( d.x,  d.y));
    vec2 g = vec2(
        (h20 + 2.0 * h21 + h22) - (h00 + 2.0 * h01 + h02),
        (h02 + 2.0 * h12 + h22) - (h00 + 2.0 * h10 + h20)
    );

    // The face whose terrain RISES towards the light is the one looking at it.
    // With the light on the left (uLx = −1), on a silhouette's left edge the
    // height grows to the right (g.x > 0) and −g·L = +g.x lights it — which is
    // what you see in the real world. The 0.5 scales the Sobel (weights summing
    // 4) to a ramp that saturates right at hard edges with the intensity at
    // 1.
    float shade = -dot(g, vec2(uLx, uLy)) * uStrength * 0.5;

    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : vec3(0.0);
    // The lit face blends towards the light colour; the opposite one towards
    // the shadow colour. With the defaults (white and black) the second mix
    // degenerates into multiplying towards black, which darkens while keeping
    // the colour.
    vec3 salida = mix(rgb, vec3(uHr, uHg, uHb), clamp(shade, 0.0, 1.0));
    salida = mix(salida, vec3(uSr, uSg, uSb), clamp(-shade, 0.0, 1.0));
    finalColor = vec4(clamp(salida, 0.0, 1.0) * a, a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uSize', v.size)
      s.set('uStrength', v.strength)
      const rad = (v.angle * Math.PI) / 180
      // A vector TOWARDS the light source. The Y is negated because on screen Y
      // grows downwards and the angle is thought of as a compass (90° up).
      s.set('uLx', Math.cos(rad))
      s.set('uLy', -Math.sin(rad))
      s.set('uInterior', v.interior)
      const luz = unpackRgb(v.light)
      s.set('uHr', luz.r)
      s.set('uHg', luz.g)
      s.set('uHb', luz.b)
      const sombra = unpackRgb(v.shadow)
      s.set('uSr', sombra.r)
      s.set('uSg', sombra.g)
      s.set('uSb', sombra.b)
    },
  },

  {
    type: 'dropShadow',
    label: t('Sombra paralela'),
    category: 'Luz y sombra',
    kind: 'filter',
    /**
     * A shadow cast from the layer's SILHOUETTE.
     *
     * Like any shadow, it needs to know where the figure ends, and that is what
     * the alpha channel says. Over an opaque video there is no silhouette to
     * cast: the whole rectangle is the figure and the shadow stays hidden
     * behind. For that you put a «Quitar blancos» or «Quitar negros» BELOW
     * (which is what is applied first), just as the Fill effect does.
     *
     * The distance goes in pixels and the angle in degrees instead of an X and Y
     * displacement: moving a shadow is thought of as «where the light comes
     * from», and with two axes you have to solve a bit of trigonometry by hand
     * every time you want to turn it without changing the distance.
     */
    params: [
      param('distance', t('Distancia'), { min: 0, max: 200, step: 1, default: 12 }),
      param('angle', t('Ángulo'), { min: 0, max: 360, step: 1, default: 315 }),
      param('size', t('Tamaño'), { min: 0, max: 60, step: 0.5, default: 6 }),
      param('opacity', t('Opacidad'), { min: 0, max: 100, step: 1, default: 70 }),
      colorParam('color', t('Color'), 0x000000),
    ],
    create: () => new DropShadowFilter(),
    apply: (f, v) => {
      const s = f as DropShadowFilter
      // The angle reads as a compass (0° right, 90° up), so the Y is negated:
      // on screen it grows downwards.
      const rad = (v.angle * Math.PI) / 180
      s.offset = { x: Math.cos(rad) * v.distance, y: -Math.sin(rad) * v.distance }
      s.blur = v.size
      s.alpha = v.opacity / 100
      s.color = v.color
    },
  },

  /**
   * Bloom: the highlights overflow and bleed into what is around them.
   *
   * «Umbral» is the control to modulate, not the intensity: it moves WHICH
   * parts of the image count as light, so with the kick the glow springs from
   * the places that were already shining instead of raising everything's
   * brightness alike — which is what makes it look like light and not like an
   * exposure bump.
   */
  {
    type: 'bloom',
    label: t('Bloom'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('threshold', t('Umbral'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      param('intensity', t('Intensidad'), { min: 0, max: 3, step: 0.01, default: 1, amount: 40 }),
      param('radius', t('Radio'), { min: 1, max: 20, step: 0.5, default: 8, amount: 30 }),
    ],
    create: () => new AdvancedBloomFilter(),
    apply: (f, v) => {
      const s = f as AdvancedBloomFilter
      s.threshold = v.threshold
      s.bloomScale = v.intensity
      s.blur = v.radius
    },
  },

  /**
   * Glow: a halo around the SILHOUETTE, not around the highlights.
   *
   * That is what sets it apart from Bloom, and why both exist: bloom looks at
   * each pixel's brightness; this looks at the alpha's edge. Over an opaque
   * video there is no silhouette to surround — the whole rectangle is the figure
   * — so it goes on top of a «Quitar blancos/negros», just like the Drop
   * shadow.
   *
   * «Alcance» is NOT a control: `GlowFilter` bakes it into the shader and
   * changing it forces the program to be recompiled, so modulating it would
   * recompile sixty times a second. It is set generously at creation and what
   * moves is the strength.
   */
  {
    type: 'glow',
    label: t('Resplandor'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('outer', t('Fuera'), { min: 0, max: 10, step: 0.1, default: 3, amount: 70 }),
      param('inner', t('Dentro'), { min: 0, max: 10, step: 0.1, default: 0, amount: 30 }),
      colorParam('color', t('Color'), 0xffffff),
    ],
    create: () => new GlowFilter({ distance: 20, quality: 0.2 }),
    apply: (f, v) => {
      const s = f as GlowFilter
      s.outerStrength = v.outer
      s.innerStrength = v.inner
      s.color = v.color
    },
  },

  /**
   * The cheap glow: the silhouette blurred, tinted and laid behind. About the
   * look of «Resplandor» for a fraction of its cost, since that one samples
   * hundreds of points per pixel. It is a separate effect so that existing
   * projects keep their picture. No inner glow.
   */
  {
    type: 'fastGlow',
    label: t('Resplandor rápido'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('strength', t('Intensidad'), { min: 0, max: 4, step: 0.1, default: 2, amount: 70 }),
      param('size', t('Tamaño'), { min: 1, max: 60, step: 0.5, default: 12, amount: 30 }),
      colorParam('color', t('Color'), 0xffffff),
    ],
    isNeutral: (v) => v.strength === 0,
    create: () => new DropShadowFilter({ offset: { x: 0, y: 0 }, quality: 4 }),
    apply: (f, v) => {
      const s = f as DropShadowFilter
      s.alpha = v.strength
      s.blur = v.size
      s.color = v.color
    },
  },

  /**
   * Old film: grain, scratches, sepia and vignette.
   *
   * Two things make it reproducible, and both are project rules already written
   * down: the seed comes from the effect's id (`ctx.seed`) and not from
   * `Math.random()`, and the clock is `songTime` — the LFOs' own — so the
   * scratch lands on the same frame in the preview and in the export, and
   * exporting twice gives the same file. The price, as always: while paused the
   * grain freezes.
   */
  {
    type: 'oldFilm',
    label: t('Película antigua'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('noise', t('Grano'), { min: 0, max: 1, step: 0.01, default: 0.3, amount: 40 }),
      param('scratch', t('Arañazos'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 50 }),
      param('sepia', t('Sepia'), { min: 0, max: 1, step: 0.01, default: 0.3, amount: 20 }),
      param('vignette', t('Viñeta'), { min: 0, max: 1, step: 0.01, default: 0.3, amount: 20 }),
    ],
    create: () => new OldFilmFilter(),
    apply: (f, v, ctx) => {
      const s = f as OldFilmFilter
      s.noise = v.noise
      s.scratch = v.scratch * 2 - 1
      s.sepia = v.sepia
      s.vignetting = v.vignette
      // The scratch is repositioned by the seed; advancing it with the song
      // instant is what makes it jump from frame to frame.
      s.seed = ctx.seed + ctx.songTime
    },
  },

  /**
   * ASCII: the image redrawn with characters.
   *
   * Careful about what can be asked of it: the character set is FIXED and chosen
   * by brightness. It does not let you supply your own — that is what the Balls
   * with a character commission is for, which is another thing and needs a glyph
   * rasterised.
   */
  {
    type: 'ascii',
    label: t('ASCII'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('size', t('Tamaño'), { min: 2, max: 40, step: 1, default: 10, amount: 50 }),
      colorParam('color', t('Color'), 0xffffff),
      // At 0 each character keeps the colour of the image slice it replaces; at
      // 1 they are all painted in the chosen colour.
      param('tint', t('Teñir'), { min: 0, max: 1, step: 1, default: 0, amount: 0 }),
    ],
    create: () => new AsciiFilter(),
    apply: (f, v) => {
      const s = f as AsciiFilter
      s.size = v.size
      s.color = v.color
      s.replaceColor = v.tint >= 0.5
    },
  },

  /**
   * Fast blur (Kawase): the same look as «Difuminar» for a fraction of the
   * cost.
   *
   * It is not a purist's whim. 2.7's benchmark measured Difuminar at **37 ms per
   * frame at 1080×1080** — more than twice a whole frame's budget at 60 fps —
   * so a single layer with a blur already eats the refresh rate. Kawase
   * approximates the gaussian with several cheap passes: when what you want is
   * "make this blurry", it is the one to use.
   */
  {
    type: 'fastBlur',
    label: t('Desenfoque rápido'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', t('Fuerza'), { min: 0, max: 30, step: 0.5, default: 4, amount: 60 }),
    ],
    isNeutral: (v) => v.strength === 0,
    create: () => new KawaseBlurFilter(),
    apply: (f, v) => {
      ;(f as KawaseBlurFilter).strength = v.strength
    },
  },
  {
    /**
     * Emboss: the image as if stamped into metal. It is an edge enhancement with
     * side lighting, so with the strength modulated the relief «breathes» with
     * the music without changing the framing.
     */
    type: 'emboss',
    label: t('Repujado'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('strength', t('Fuerza'), { min: 0, max: 20, step: 0.5, default: 5, amount: 60 })],
    create: () => new EmbossFilter(),
    apply: (f, v) => {
      ;(f as EmbossFilter).strength = v.strength
    },
  },
]
