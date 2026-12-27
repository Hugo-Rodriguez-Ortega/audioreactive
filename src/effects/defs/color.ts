import { t } from '../../i18n'
import { AdjustmentFilter, HslAdjustmentFilter, ColorReplaceFilter } from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { RampLut } from '../../engine/rampLut'
import { colorParam, param, rampParam, unpackRgb, type EffectDef } from '../types'

/**
 * Colour and tone.
 *
 * Brightness, contrast and saturation all ride on the same `AdjustmentFilter`,
 * one instance each, so they can be stacked and reordered independently.
 */
export const COLOR_EFFECTS: EffectDef[] = [
  {
    type: 'brightness',
    label: t('Brillo'),
    category: 'Color',
    kind: 'filter',
    params: [param('brightness', t('Brillo'), { min: 0, max: 3, step: 0.01, default: 1 })],
    isNeutral: (v) => v.brightness === 1,
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).brightness = v.brightness
    },
  },
  {
    type: 'contrast',
    label: t('Contraste'),
    category: 'Color',
    kind: 'filter',
    params: [param('contrast', t('Contraste'), { min: 0, max: 3, step: 0.01, default: 1 })],
    isNeutral: (v) => v.contrast === 1,
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).contrast = v.contrast
    },
  },
  {
    type: 'saturation',
    label: t('Saturación'),
    category: 'Color',
    kind: 'filter',
    params: [param('saturation', t('Saturación'), { min: 0, max: 3, step: 0.01, default: 1 })],
    isNeutral: (v) => v.saturation === 1,
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).saturation = v.saturation
    },
  },
  {
    /**
     * Pure black or white depending on whether the brightness passes the
     * cutoff — with input LEVELS in front, which are what decide which
     * brightness counts as what.
     *
     * The cutoff on its own, over a low-contrast image, is a jittery control:
     * the whole drawing lives in two cents of the slider. The levels (black,
     * white and gamma, like Photoshop's) stretch the histogram first, so the
     * cutoff works over its whole travel and the silhouette is TUNED instead of
     * chased. And «Suavidad» opens the ramp between black and white: at 0 it is
     * a real threshold; open, a black and white of brutal contrast with a
     * blended edge.
     *
     * The point of the chain: whatever is ABOVE this card is applied AFTERWARDS
     * (see the effect order), so an outline, a duplicate or a glitch on top work
     * on this black-and-white silhouette, not on the original image. It is the
     * way to build the "threshold + effect" look.
     *
     * The new controls come in at their NEUTRAL value (black 0, white 1, gamma
     * 1, smoothness 0.02 — the value that used to be sewn into the shader): a
     * project saved with the old threshold looks exactly the same, with no
     * migration.
     */
    type: 'threshold',
    label: t('Umbral'),
    category: 'Color',
    kind: 'filter',
    params: [
      param('cut', t('Corte'), { min: 0, max: 1, step: 0.01, default: 0.5 }),
      param('softness', t('Suavidad'), { min: 0, max: 0.5, step: 0.005, default: 0.02, amount: 30 }),
      param('black', t('Negro'), { min: 0, max: 1, step: 0.01, default: 0, amount: 25 }),
      param('white', t('Blanco'), { min: 0, max: 1, step: 0.01, default: 1, amount: 25 }),
      param('gamma', t('Gamma'), { min: 0.2, max: 3, step: 0.01, default: 1, amount: 25 }),
    ],
    create: () =>
      makeShader({
        name: 'threshold',
        uniforms: { uCut: 0.5, uSoft: 0.02, uBlack: 0, uWhite: 1, uExp: 1 },
        fragment: `
uniform float uCut;
uniform float uSoft;
uniform float uBlack;
uniform float uWhite;
uniform float uExp;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    float l = lumaOf(c);
    // Input levels: they rescale the brightness so uBlack lands on 0 and uWhite
    // on 1, and the gamma bends the midtones. The divisor never drops below a
    // minimum: if the modulation takes the white below the black, this
    // degenerates into a hard cutoff instead of dividing by zero.
    l = clamp((l - uBlack) / max(uWhite - uBlack, 1e-3), 0.0, 1.0);
    // pow(l, 1.0) need not return l EXACTLY on every driver; with a neutral
    // gamma it is skipped, so an old project does not change by a single bit.
    if (abs(uExp - 1.0) > 1e-4) l = pow(l, uExp);
    // The minimum smoothness avoids a smoothstep with both edges equal, which
    // in GLSL is undefined behaviour.
    float s = max(uSoft, 1e-4);
    float v = smoothstep(uCut - s, uCut + s, l);
    finalColor = vec4(vec3(v) * c.a, c.a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uCut', v.cut)
      s.set('uSoft', v.softness)
      s.set('uBlack', v.black)
      s.set('uWhite', v.white)
      // The gamma is inverted here (the shader raises to 1/gamma, like
      // Photoshop: raising it lightens the midtones) and clamped away from
      // zero.
      s.set('uExp', 1 / Math.max(0.05, v.gamma))
    },
  },
  {
    /**
     * A photographic negative.
     *
     * It comes with an AMOUNT rather than being a switch on purpose: on and off
     * is of little use, but crossing from the image to the negative with the
     * kick is one of the most forceful visual hits there is. With the amount at
     * 100 % and sensitivity 0 it behaves like the plain old «Invertir».
     */
    type: 'invert',
    label: t('Invertir'),
    category: 'Color',
    kind: 'filter',
    params: [
      param('amount', t('Cantidad'), { min: 0, max: 1, step: 0.01, default: 1, amount: 80 }),
      // 0 = a full negative (the colour is inverted too: red becomes cyan).
      // 1 = only the BRIGHTNESS is flipped and the hue stays, which gives a
      // stranger and often prettier negative.
      param('keepHue', t('Conservar color'), { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
    ],
    create: () =>
      makeShader({
        name: 'invert',
        uniforms: { uAmount: 1, uKeepHue: 0 },
        fragment: `
uniform float uAmount;
uniform float uKeepHue;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // Un-premultiply before inverting: otherwise half-transparent pixels are
    // inverted against a white that is not theirs.
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;

    // A full negative.
    vec3 negativo = 1.0 - rgb;

    // A BRIGHTNESS-only negative: the colour is rescaled so its luminance
    // becomes the opposite one, keeping the ratio between channels (and
    // therefore the hue). The epsilon avoids dividing by zero in the blacks.
    float luz = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 soloBrillo = clamp(rgb * ((1.0 - luz) / max(luz, 0.001)), 0.0, 1.0);

    vec3 destino = mix(negativo, soloBrillo, uKeepHue);
    rgb = mix(rgb, destino, uAmount);

    finalColor = vec4(rgb * c.a, c.a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uAmount', v.amount)
      s.set('uKeepHue', v.keepHue)
    },
  },
  {
    // 0 removes nothing; turning it up eats away at the brightest pixels.
    type: 'keyWhite',
    label: t('Quitar blancos'),
    category: 'Color',
    kind: 'filter',
    params: [param('amount', t('Cuánto quita'), { min: 0, max: 1, step: 0.01, default: 0 })],
    create: () => lumaKey(0),
    apply: (f, v) => applyLumaKey(f, v.amount),
  },
  {
    type: 'keyBlack',
    label: t('Quitar negros'),
    category: 'Color',
    kind: 'filter',
    params: [param('amount', t('Cuánto quita'), { min: 0, max: 1, step: 0.01, default: 0 })],
    create: () => lumaKey(1),
    apply: (f, v) => applyLumaKey(f, v.amount),
  },
  {
    /**
     * Fills the layer with a flat colour RESPECTING ITS SILHOUETTE.
     *
     * It paints only where there is information: a cut-out PNG is filled inside
     * and its transparency stays transparent. And since it is one more link in
     * the chain, what counts as the "silhouette" is what reaches it — if BELOW
     * (which is what is applied BEFORE; see the chain's order) there is a
     * «Quitar blancos» or a «Quitar negros», the fill respects the cut they
     * just made. It is the way to tint a video with no alpha channel: first cut
     * by brightness, then fill.
     *
     * Soft edges are preserved: the alpha is never touched, so antialiasing
     * stays antialiasing instead of becoming a step.
     */
    type: 'fill',
    label: t('Relleno'),
    category: 'Color',
    kind: 'filter',
    params: [
      colorParam('color', t('Color'), 0xff2d55),
      // With the mix halfway it tints instead of covering: the colour carries
      // weight, but the image's detail still reads underneath. It is the control
      // that moves with the audio, since the colour is not modulated.
      param('mix', t('Mezcla'), { min: 0, max: 1, step: 0.01, default: 1, amount: 60 }),
      // 0 = a flat colour. Raising it, the fill keeps the original's highlights
      // and shadows: a tint with body, not a blotch.
      param('shading', t('Conservar sombras'), {
        min: 0,
        max: 1,
        step: 0.01,
        default: 0,
        amount: 30,
      }),
    ],
    create: () =>
      makeShader({
        name: 'fill',
        uniforms: { uR: 1, uG: 0.176, uB: 0.333, uMix: 1, uShading: 0 },
        fragment: `
uniform float uR;
uniform float uG;
uniform float uB;
uniform float uMix;
uniform float uShading;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // The alpha rules and is NOT touched: it is what makes only the part with
    // information get filled. Where the alpha is 0 the result stays 0.
    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : c.rgb;

    // "Keep shadows" multiplies the flat colour by the pixel's brightness,
    // rescaled so a mid grey does not darken the tint by half.
    float luz = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 plano = vec3(uR, uG, uB);
    vec3 tinte = mix(plano, plano * (0.5 + luz), uShading);

    vec3 salida = mix(rgb, clamp(tinte, 0.0, 1.0), uMix);
    // Back to premultiplied, which is how PixiJS works.
    finalColor = vec4(salida * a, a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      const { r, g, b } = unpackRgb(v.color)
      s.set('uR', r)
      s.set('uG', g)
      s.set('uB', b)
      s.set('uMix', v.mix)
      s.set('uShading', v.shading)
    },
  },

  /**
   * Gradient map: Photoshop's duotone.
   *
   * Each pixel is replaced by the colour it is due in a ramp ACCORDING TO ITS
   * BRIGHTNESS — dark ones take the colour on the left, light ones the one on
   * the right. It has nothing to do with painting a gradient on top: the
   * gradient is not drawn, it is used as a dictionary.
   *
   * (`ColorGradientFilter`, which is installed, does precisely the other thing:
   * it paints a positional gradient over the image. That is why this one had to
   * be written.)
   *
   * It is the first effect with a control that is NOT a number, and the one that
   * opens 2.10. The ramp is not modulated — what it means for a colour to follow
   * the kick has no good answer — but the three controls around it are, and they
   * are what give it movement: with the mix on the bar the colour comes and
   * goes, and with the offset on the kick the whole palette sweeps on every
   * beat.
   */
  {
    type: 'gradientMap',
    label: t('Mapa de degradado'),
    category: 'Color',
    kind: 'filter',
    params: [
      rampParam('gradient', t('Degradado'), [
        // A duotone with character instead of black and white: if the default
        // value were greyscale, adding the effect would not show and it would
        // look as if it did nothing.
        { at: 0, color: 0x1b1b3a },
        { at: 0.5, color: 0xd6336c },
        { at: 1, color: 0xffd166 },
      ]),
      param('mix', t('Mezcla'), { min: 0, max: 1, step: 0.01, default: 1, amount: 60 }),
      // It shifts WHICH slice of the ramp is used. With the kick, the whole
      // palette sweeps on every beat without the colours changing.
      param('offset', t('Desplazar'), { min: -1, max: 1, step: 0.01, default: 0, amount: 40 }),
      // It stretches the brightness BEFORE mapping. A low-contrast image uses a
      // sliver of the ramp and the gradient is wasted; this spreads it out.
      param('contrast', t('Contraste'), { min: 0, max: 3, step: 0.01, default: 1, amount: 25 }),
    ],
    create: () => {
      const lut = new RampLut()
      const filtro = makeShader({
        name: 'gradient-map',
        uniforms: { uMix: 1, uOffset: 0, uContrast: 1 },
        textures: { uRamp: lut.source },
        fragment: `
uniform sampler2D uRamp;
uniform float uMix;
uniform float uOffset;
uniform float uContrast;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // The alpha is NOT touched: mapping the colour cannot cut or fill the
    // silhouette. Where there is nothing, there is still nothing.
    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : c.rgb;

    float luz = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    // The contrast pivots on mid grey: that way raising it opens the range both
    // ways instead of lightening or darkening the whole image.
    luz = clamp((luz - 0.5) * uContrast + 0.5 + uOffset, 0.0, 1.0);

    // A single read, and the hardware interpolates between steps. The vertical
    // coordinate is 0.5 (the centre of the single texel of height): with 0.0 the
    // EDGE is sampled and linear filtering brings in half a texel from
    // outside.
    vec3 mapeado = texture(uRamp, vec2(luz, 0.5)).rgb;

    vec3 salida = mix(rgb, mapeado, uMix);
    finalColor = vec4(salida * a, a);
}`,
      })
      // The lookup table hangs off the filter: `apply` receives it there so it
      // can resync it when the stops change.
      ;(filtro as ShaderFilter & { lut?: RampLut }).lut = lut
      return filtro
    },
    apply: (f, v, _ctx, statics) => {
      const s = f as ShaderFilter & { lut?: RampLut }
      // It only redraws if the stops really changed (see `RampLut`).
      s.lut?.sync(statics.ramp('gradient'))
      s.set('uMix', v.mix)
      s.set('uOffset', v.offset)
      s.set('uContrast', v.contrast)
    },
  },

  /**
   * Hue, saturation and lightness — plain old HSL.
   *
   * The control that justifies the effect is HUE: it turns the whole colour
   * wheel keeping the relationship between the image's colours, so with a slow
   * LFO the palette travels without anything coming unstuck. There was no way to
   * do that until now — «Saturación» and «Brillo» ride the same
   * `AdjustmentFilter` but neither touches the hue.
   *
   * It goes in DEGREES (−180..180), which is what the filter wants and also what
   * reads by itself: a full turn in radians needs explaining.
   */
  {
    type: 'hsl',
    label: t('Tono y color'),
    category: 'Color',
    kind: 'filter',
    params: [
      param('hue', t('Tono'), { min: -180, max: 180, step: 1, default: 0, amount: 70 }),
      param('saturation', t('Saturación'), { min: -1, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('lightness', t('Luminosidad'), { min: -1, max: 1, step: 0.01, default: 0, amount: 30 }),
    ],
    create: () => new HslAdjustmentFilter(),
    apply: (f, v) => {
      const s = f as HslAdjustmentFilter
      s.hue = v.hue
      s.saturation = v.saturation
      s.lightness = v.lightness
    },
  },

  /**
   * Replacing one colour with another.
   *
   * It is the third thing the gradient map put within reach (along with the tint
   * and the duotone) and the most surgical of the three: instead of remapping
   * the whole image, it changes ONE colour and leaves the rest as it is.
   *
   * «Tolerancia» is the real control: at 0 it only catches the exact colour —
   * that is, almost nothing, because a photo has no two identical pixels — and
   * raising it starts eating the neighbours. It is also the one worth
   * modulating: with the kick, the colour spills across the image and comes
   * back.
   */
  {
    type: 'colorReplace',
    label: t('Reemplazar color'),
    category: 'Color',
    kind: 'filter',
    params: [
      colorParam('from', t('De este color'), 0xff0000),
      colorParam('to', t('A este'), 0x00ffff),
      param('tolerance', t('Tolerancia'), { min: 0, max: 1, step: 0.01, default: 0.25, amount: 60 }),
    ],
    create: () => new ColorReplaceFilter(),
    apply: (f, v) => {
      const s = f as ColorReplaceFilter
      s.originalColor = v.from
      s.targetColor = v.to
      s.tolerance = v.tolerance
    },
  },
]

/** The softness of the brightness cut's edge. */
const KEY_SOFTNESS = 0.06

/**
 * Erases by brightness: it makes the light parts transparent (`invert = 0`) or
 * the dark ones (`invert = 1`). It is the plain old "remove the white from the
 * image".
 */
function lumaKey(invert: number) {
  return makeShader({
    name: 'luma-key',
    uniforms: { uCut: 1, uSoftness: KEY_SOFTNESS, uInvert: invert },
    fragment: `
uniform float uCut;
uniform float uSoftness;
uniform float uInvert;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    float luma = lumaOf(c);
    float key = mix(luma, 1.0 - luma, uInvert);
    // keep = 1 keeps the pixel; 0 erases it entirely.
    float keep = 1.0 - smoothstep(uCut - uSoftness, uCut + uSoftness, key);
    finalColor = c * keep;
}`,
  })
}

/**
 * How much it eats, from 0 (nothing) to 1 (everything).
 *
 * The real cutoff is remapped to [-s, 1+s] because the edge's `smoothstep`
 * extends half a width to each side: with the raw cutoff at 1, pure white landed
 * right in the middle of the ramp and was already half erased. With the margin,
 * 0 touches NOTHING and 1 takes everything.
 */
function applyLumaKey(f: unknown, amount: number) {
  const s = KEY_SOFTNESS
  ;(f as ShaderFilter).set('uCut', (1 - amount) * (1 + 2 * s) - s)
}
