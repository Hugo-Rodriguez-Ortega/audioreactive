import { t } from '../i18n'
import { optionParam, param, rampParam, type ParamDef } from '../effects/types'
import type { RampStop } from '../store/tree'

/**
 * A GRADIENT layer's controls, its factory gradients and how the ramp becomes
 * the table the shader samples.
 *
 * It is the shape and text registries' sibling (`src/shapes/`, `src/text/`) and
 * shares their idea: a drawn layer declares its controls as `ParamDef`, so the
 * panel paints them with the usual controls and every numeric one inherits
 * sensitivity, band, response, LFO and keyframes for free.
 *
 * It lives apart because it is drawn in yet another way: not with `Graphics`
 * nor rasterised by the browser, but by a shader that computes each pixel's
 * position along the gradient (`GRADIENT_FRAGMENT`).
 *
 * **What reacts to the sound.** Every numeric control. The colours themselves
 * do NOT — the ramp is a `RampParam`, and what it would mean for a colour to
 * follow the kick has no good answer (see `RampParam` in `store/tree.ts`, a
 * decision of 2026-08-08 that Hugo confirmed for this layer on 2026-09-22).
 * «The colours pulse» comes from the numbers that MOVE the ramp: the offset
 * (the colours run along the gradient), the hue, the saturation and the
 * brightness.
 */

/** Photoshop's five styles, in the order of its toolbar. */
export const GRADIENT_TYPES = [t('Lineal'), t('Radial'), t('Angular'), t('Reflejado'), t('Rombo')] as const

/** What happens past the ramp's ends. */
export const GRADIENT_REPEAT = [t('Ninguna'), t('Repetir'), t('Espejo')] as const

/**
 * The factory gradients. The first one is what a new layer is born with.
 *
 * Six, in the spirit of Photoshop's «Basics» and «Neutrals» sets: two neutral
 * ones to start from and four with character, so the layer looks like something
 * from the first click. A preset is only the colours: choosing one keeps the
 * type, the angle and everything else as they were.
 */
export interface GradientPreset {
  name: string
  stops: RampStop[]
}

export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    name: t('Negro a blanco'),
    stops: [
      { at: 0, color: 0x000000 },
      { at: 1, color: 0xffffff },
    ],
  },
  {
    name: t('Puesta de sol'),
    stops: [
      { at: 0, color: 0x2b1055 },
      { at: 0.45, color: 0xd53369 },
      { at: 0.8, color: 0xff8c42 },
      { at: 1, color: 0xffd86f },
    ],
  },
  {
    name: t('Neón'),
    stops: [
      { at: 0, color: 0x00f5ff },
      { at: 0.5, color: 0x7b2ff7 },
      { at: 1, color: 0xff00c8 },
    ],
  },
  {
    name: t('Océano'),
    stops: [
      { at: 0, color: 0x021b2e },
      { at: 0.55, color: 0x0f6fa8 },
      { at: 1, color: 0x7ee8d9 },
    ],
  },
  {
    name: t('Espectro'),
    stops: [
      { at: 0, color: 0xff0000 },
      { at: 0.17, color: 0xffff00 },
      { at: 0.33, color: 0x00ff00 },
      { at: 0.5, color: 0x00ffff },
      { at: 0.67, color: 0x0000ff },
      { at: 0.83, color: 0xff00ff },
      { at: 1, color: 0xff0000 },
    ],
  },
  {
    name: t('Cromo'),
    stops: [
      { at: 0, color: 0x1c1c1c },
      { at: 0.3, color: 0xf2f2f2 },
      { at: 0.5, color: 0x5a5a5a },
      { at: 0.7, color: 0xe6e6e6 },
      { at: 1, color: 0x2a2a2a },
    ],
  },
]

export const GRADIENT_PARAMS: ParamDef[] = [
  rampParam('colors', t('Colores'), GRADIENT_PRESETS[0].stops),
  // Modulating the type makes the gradient jump between styles with the beat.
  // It is a legitimate effect, like the polygon's sides, so it is left
  // modulatable, but born with no sensitivity.
  optionParam('type', t('Tipo'), [...GRADIENT_TYPES], 0),
  // Degrees. In a linear gradient, 0 runs left → right; the rest turn clockwise,
  // as the stage's Y axis grows downwards.
  param('angle', t('Ángulo'), { min: -180, max: 180, step: 1, default: 0, amount: 90 }),
  // The centre as a % of the stage, like the placement's position: 0 is the
  // middle and ±50 an edge.
  param('x', t('Centro X'), { min: -100, max: 100, step: 0.5, default: 0, amount: 20 }),
  param('y', t('Centro Y'), { min: -100, max: 100, step: 0.5, default: 0, amount: 20 }),
  /*
    The size of the gradient, as a % of what it takes to cover the stage.

    At 100 a linear gradient runs exactly from edge to edge along its angle and a
    radial one reaches the corners, IN ANY FORMAT. Against the short side — as the
    shapes measure — a horizontal gradient in 16:9 would end well before the
    right edge. What a gradient has to do by default is cover the stage.
  */
  param('scale', t('Escala'), { min: 1, max: 400, step: 1, default: 100, amount: 60 }),
  // The colours running along the gradient, as a % of the whole ramp. It is the
  // control that makes a gradient pulse with the music; with «Repetir» it
  // scrolls endlessly.
  param('offset', t('Desplazamiento'), { min: -100, max: 100, step: 0.5, default: 0, amount: 50 }),
  optionParam('repeat', t('Repetición'), [...GRADIENT_REPEAT], 0),
  optionParam('reverse', t('Invertir'), [t('No'), t('Sí')], 0),
  /*
    How the colours meet between two stops. 100 is the usual linear blend; lower
    tightens each transition towards the middle of its stretch, and at 0 the
    gradient becomes solid bands. Photoshop calls it «Smoothness», although there
    it does something subtler; this is the one that reads with the sound.
  */
  param('softness', t('Suavidad'), { min: 0, max: 100, step: 1, default: 100, amount: 50 }),
  param('hue', t('Tono'), { min: -180, max: 180, step: 1, default: 0, amount: 90 }),
  param('saturation', t('Saturación'), { min: 0, max: 200, step: 1, default: 100, amount: 60 }),
  param('brightness', t('Brillo'), { min: 0, max: 200, step: 1, default: 100, amount: 60 }),
  /*
    Visible grain. Beyond its look it has a job: a smooth gradient bands once the
    video is compressed, and a little noise breaks the steps up. A dither of one
    level is always applied; this is the grain on top, and it changes with every
    frame of the song (deterministically: same frame, same grain).
  */
  param('grain', t('Grano'), { min: 0, max: 100, step: 1, default: 0, amount: 40 }),
]

/** How many steps the table has (see `RampLut`: one byte of position). */
export const LUT_STEPS = 256

/**
 * The ramp, sampled into `LUT_STEPS` RGBA pixels, with the softness applied.
 *
 * It is done here and not in the shader because the softness needs to know
 * where each stop is, and passing an arbitrary number of stops to a shader
 * means a loop with a fixed bound. Recomputing 256 pixels when the softness is
 * modulated costs nothing; the texture is uploaded again only when this
 * changes (see the signature in the engine).
 *
 * Pure (no canvas), so it can be tested.
 */
export function buildGradientLut(stops: readonly RampStop[], softness: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(LUT_STEPS * 4)
  const ordenadas = [...stops].sort((a, b) => a.at - b.at)
  // The width of each transition, as a fraction of its stretch. It never gets to
  // zero, so the division below is always defined.
  const ancho = Math.max(0.001, Math.min(1, softness / 100))
  for (let i = 0; i < LUT_STEPS; i++) {
    const t = i / (LUT_STEPS - 1)
    let color: number
    if (ordenadas.length === 0) color = 0
    else if (t <= ordenadas[0].at) color = ordenadas[0].color
    else if (t >= ordenadas[ordenadas.length - 1].at) color = ordenadas[ordenadas.length - 1].color
    else {
      let j = 0
      while (j < ordenadas.length - 2 && t > ordenadas[j + 1].at) j++
      const a = ordenadas[j]
      const b = ordenadas[j + 1]
      const tramo = b.at - a.at
      const f = tramo > 0 ? (t - a.at) / tramo : 1
      // The transition is squeezed around the middle of the stretch: at full
      // width it is the plain linear blend.
      const g = Math.max(0, Math.min(1, (f - 0.5) / ancho + 0.5))
      color = mezcla(a.color, b.color, g)
    }
    out[i * 4] = (color >> 16) & 0xff
    out[i * 4 + 1] = (color >> 8) & 0xff
    out[i * 4 + 2] = color & 0xff
    out[i * 4 + 3] = 255
  }
  return out
}

function mezcla(a: number, b: number, f: number): number {
  const c = (sh: number) => {
    const x = (a >> sh) & 0xff
    const y = (b >> sh) & 0xff
    return Math.round(x + (y - x) * f)
  }
  return (c(16) << 16) | (c(8) << 8) | c(0)
}

/**
 * The shader that paints the gradient over the whole stage.
 *
 * It does not read its input: it is applied to a blank, stage-sized sprite and
 * writes every pixel. `uW`/`uH` are the stage in ITS units (the format), not the
 * texture's pixels, so the geometry is the same at 1× and when exporting at 4K.
 */
export const GRADIENT_FRAGMENT = `
uniform sampler2D uRamp;
uniform float uType;
uniform float uAngle;
uniform float uCx;
uniform float uCy;
uniform float uScale;
uniform float uOffset;
uniform float uRepeat;
uniform float uReverse;
uniform float uHue;
uniform float uSat;
uniform float uBright;
uniform float uGrain;
uniform float uSeed;
uniform float uW;
uniform float uH;

const float TAU = 6.28318530718;

void main(void) {
    vec2 p = uvToCanvas(vTextureCoord);
    // From the stage's centre (moved by the centre controls), in stage units.
    vec2 d = (p - 0.5 - vec2(uCx, uCy)) * vec2(uW, uH);
    vec2 r = rotate2d(d, -uAngle);
    float s = max(uScale, 0.0001);
    float tipo = floor(uType + 0.5);

    float t;
    if (tipo < 0.5) {
        // Linear: from edge to edge along the angle.
        float extension = abs(uW * cos(uAngle)) + abs(uH * sin(uAngle));
        t = r.x / (extension * s) + 0.5;
    } else if (tipo < 1.5) {
        // Radial: from the centre to the corners.
        t = length(d) / (0.5 * length(vec2(uW, uH)) * s);
    } else if (tipo < 2.5) {
        // Angular: a turn around the centre, starting at the angle.
        t = fract(atan(r.y, r.x) / TAU);
    } else if (tipo < 3.5) {
        // Reflected: the linear one, mirrored at the centre.
        float extension = abs(uW * cos(uAngle)) + abs(uH * sin(uAngle));
        t = abs(r.x) / (0.5 * extension * s);
    } else {
        // Diamond: reaches the stage's corners at 100 %.
        t = (abs(r.x) + abs(r.y)) / (0.5 * (uW + uH) * s);
    }

    if (uReverse > 0.5) t = 1.0 - t;
    t += uOffset;

    float rep = floor(uRepeat + 0.5);
    // An angular gradient is a turn: with no repetition, moving its colours
    // would pile everything up against one end. It always wraps.
    if (rep > 1.5) t = 1.0 - abs(mod(t, 2.0) - 1.0);
    else if (rep > 0.5 || (tipo > 1.5 && tipo < 2.5)) t = fract(t);
    else t = clamp(t, 0.0, 1.0);

    // The centre of the first and last texel, so the ends are exactly the end
    // colours and not half a step of blend.
    vec3 c = texture(uRamp, vec2(t * (255.0 / 256.0) + 0.5 / 256.0, 0.5)).rgb;

    // Hue: rotation around the grey axis (YIQ), cheap and without the jumps of
    // going through HSV.
    float ch = cos(uHue);
    float sh = sin(uHue);
    mat3 aYiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
    mat3 aRgb = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
    vec3 yiq = aYiq * c;
    yiq = vec3(yiq.x, yiq.y * ch - yiq.z * sh, yiq.y * sh + yiq.z * ch);
    c = aRgb * yiq;

    float gris = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(gris), c, uSat) * uBright;

    // One level of dither always, and the grain on top.
    vec2 px = gl_FragCoord.xy;
    c += (hash21(px + uSeed) - 0.5) * (1.0 / 255.0);
    c += (hash21(px * 1.37 + uSeed * 1.7 + 17.0) - 0.5) * uGrain * 0.5;

    finalColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`
