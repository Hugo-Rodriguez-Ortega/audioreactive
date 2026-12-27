import { t } from '../../i18n'
import { BlurFilter } from 'pixi.js'
import {
  GlitchFilter,
  RGBSplitFilter,
  TwistFilter,
  ZoomBlurFilter,
  MotionBlurFilter,
  ReflectionFilter,
  TiltShiftFilter,
  SimplexNoiseFilter,
  GodrayFilter,
} from 'pixi-filters'
import { Point } from 'pixi.js'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { param, type EffectDef } from '../types'

/**
 * Distortion.
 *
 * Several of these were the clearest victims of the old one-knob-per-effect
 * model: glitch could only expose its displacement, and the RGB split faked a
 * diagonal from a single number because it had nowhere to put a direction.
 */
export const DISTORT_EFFECTS: EffectDef[] = [
  {
    type: 'blur',
    label: t('Difuminar'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [param('strength', t('Fuerza'), { min: 0, max: 100, step: 0.5, default: 0 })],
    isNeutral: (v) => v.strength === 0,
    create: () => new BlurFilter(),
    apply: (f, v) => {
      ;(f as BlurFilter).strength = v.strength
    },
  },
  {
    type: 'glitch',
    label: t('Glitch'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('offset', t('Desplazamiento'), { min: 0, max: 300, step: 1, default: 0, amount: 50 }),
      // Slice count: with displacement on the kick and slices on the hats, the
      // tear reads as a real glitch instead of one shape sliding sideways.
      param('slices', t('Cortes'), { min: 2, max: 40, step: 1, default: 5, amount: 30 }),
    ],
    isNeutral: (v) => v.offset === 0,
    create: () => new GlitchFilter(),
    apply: (f, v) => {
      const g = f as GlitchFilter
      g.offset = v.offset
      // Rebuilding the slice table every frame is wasteful and makes the tear
      // jitter, so it only happens when the count actually changes.
      const slices = Math.max(2, Math.round(v.slices))
      if (g.slices !== slices) g.slices = slices
    },
  },
  {
    type: 'rgbSplit',
    label: t('Separación RGB'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('offset', t('Separación'), { min: 0, max: 60, step: 0.5, default: 0, amount: 50 }),
      // Direction of the split. 0° reproduces exactly what the single-knob
      // version did (red left, blue right, green nudged down), so projects
      // built before this param look unchanged.
      param('angle', t('Dirección'), { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    isNeutral: (v) => v.offset === 0,
    create: () => new RGBSplitFilter(),
    apply: (f, v) => {
      const split = f as RGBSplitFilter
      const rad = (v.angle * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const d = v.offset
      split.red = { x: -d * cos, y: -d * sin }
      split.blue = { x: d * cos, y: d * sin }
      // Green moves across the split axis, which is what keeps the fringe from
      // collapsing into a single line of colour.
      split.green = { x: -d * 0.4 * sin, y: d * 0.4 * cos }
    },
  },
  {
    type: 'twist',
    label: t('Retorcer'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('angle', t('Giro'), { min: -12, max: 12, step: 0.05, default: 0 }),
      param('radius', t('Radio'), { min: 50, max: 2000, step: 10, default: 1000, amount: 20 }),
    ],
    create: () => new TwistFilter({ radius: 1000 }),
    apply: (f, v, ctx) => {
      const twist = f as TwistFilter
      twist.angle = v.angle
      twist.radius = v.radius
      // Anchored to the centre of the canvas every frame, not just at creation:
      // otherwise changing the format left the pivot at the old centre.
      twist.offset = { x: ctx.width / 2, y: ctx.height / 2 }
    },
  },
  {
    /**
     * 3D turn: it tips the layer over its horizontal or vertical axis, with
     * perspective.
     *
     * This is NOT a trick or an approximation: a FLAT surface rotated in space
     * and projected with perspective is, mathematically, a homography — so it
     * is solved exactly in a single pass. For each output pixel the ray leaving
     * the camera is cast, intersected with the rotated plane, and the layer is
     * read at that point. There is no geometry, no mesh, no second render.
     *
     * What it does NOT do, worth being clear about before asking it to:
     *
     *  - **It gives no thickness.** The layer is still infinitely thin: edge-on
     *    (90°) it disappears, like a sheet of paper seen edgewise. That is
     *    correct.
     *  - **It does not shade.** Turning does not darken the face going away; if
     *    you want that, put a brightness underneath, modulated by the same LFO.
     *  - **It does not interleave layers in depth.** Two turned layers do not
     *    pass through each other: each is composed flat in its place in the
     *    stack. That is a 3D engine, not a filter.
     *
     * Past 90° you see the BACK, and it comes out mirrored — which is exactly
     * what a card does when it flips over, and it falls out of the maths for
     * free.
     *
     * It is the effect that gains most from a bipolar LFO: a sway from −20° to
     * +20° on «Giro horizontal» is the rocking that the sound's signal (which
     * only pushes one way) could not express.
     */
    type: 'rotate3d',
    label: t('Giro 3D'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      // About the VERTICAL axis: the layer swings sideways, like a door.
      param('turn', t('Giro horizontal'), { min: -180, max: 180, step: 1, default: 0, amount: 35 }),
      // About the HORIZONTAL axis: it tips forwards or backwards.
      param('tilt', t('Giro vertical'), { min: -180, max: 180, step: 1, default: 0, amount: 35 }),
      // How much the depth shows: 0 is almost a flat projection (the layer just
      // narrows), 100 is a wide angle with a very marked vanishing point.
      param('depth', t('Perspectiva'), { min: 0, max: 100, step: 1, default: 50, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'rotate3d',
        uniforms: { uTurn: 0, uTilt: 0, uDepth: 0.5, uAspect: 1 },
        fragment: `
uniform float uTurn;
uniform float uTilt;
uniform float uDepth;
uniform float uAspect;

vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

void main(void) {
    // A centred space corrected for the format's aspect ratio: without this, in
    // 16:9 a turn about the vertical axis would narrow the layer differently
    // from the same turn in 9:16, and the angle would stop meaning the same
    // thing.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    float ax = radians(uTilt);
    float ay = radians(uTurn);
    float cx = cos(ax), sx = sin(ax);
    float cy = cos(ay), sy = sin(ay);

    // The three COLUMNS of the rotation R = Ry·Rx, that is, where the plane's
    // axes end up. Being orthonormal, projecting onto them is inverting it: no
    // system has to be solved.
    vec3 e0 = vec3(cy, 0.0, -sy);          // the layer's horizontal axis
    vec3 e1 = vec3(sy * sx, cx, cy * sx);  // the vertical one
    vec3 n  = vec3(sy * cx, -sx, cy * cx); // its normal

    // The camera at (0,0,d) looking at the stage. The closer, the stronger the
    // perspective. The unturned plane sits at z=0, so at 0° the arithmetic gives
    // the exact identity and the effect at rest touches not a single pixel.
    float d = mix(8.0, 1.2, clamp(uDepth, 0.0, 1.0));

    // The camera→pixel ray's intersection with the turned plane.
    float denom = n.z * d - n.x * p.x - n.y * p.y;
    // A zero denominator = the ray runs parallel to the plane: it is seen
    // edge-on and there is nothing to paint. Without this guard there would be
    // an infinite division and PixiJS would paint rubbish across the whole
    // horizon band.
    if (abs(denom) < 1e-4) { finalColor = vec4(0.0); return; }

    float t = (n.z * d) / denom;
    // t <= 0 is the piece of plane BEHIND the camera. Without discarding it,
    // the image appears repeated and upside down past the vanishing line.
    if (t <= 0.0) { finalColor = vec4(0.0); return; }

    vec3 X = vec3(t * p.x, t * p.y, d * (1.0 - t));
    // Coordinates INSIDE the layer. Past 90° this comes out negated, that is,
    // the mirrored image: it is the back, and it is what a card does when it
    // flips.
    vec2 plano = vec2(dot(X, e0), dot(X, e1));

    finalColor = leerMesa(plano / forma + 0.5);
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      s.set('uTurn', v.turn)
      s.set('uTilt', v.tilt)
      s.set('uDepth', v.depth / 100)
      s.set('uAspect', ctx.width / ctx.height)
    },
  },
  {
    type: 'zoomBlur',
    label: t('Zoom borroso'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', t('Fuerza'), { min: 0, max: 0.6, step: 0.005, default: 0 }),
      // Radius left untouched by the blur: keeps the subject sharp while
      // everything around it streaks outwards.
      param('inner', t('Centro nítido'), { min: 0, max: 800, step: 5, default: 0, amount: 30 }),
    ],
    isNeutral: (v) => v.strength === 0,
    create: () => new ZoomBlurFilter(),
    apply: (f, v, ctx) => {
      const zoom = f as ZoomBlurFilter
      zoom.strength = v.strength
      zoom.innerRadius = v.inner
      zoom.center = { x: ctx.width / 2, y: ctx.height / 2 }
    },
  },
  {
    /**
     * Heat: the shimmering air over summer asphalt — After Effects' «Heat
     * Distortion». A RISING turbulence field shifts where each pixel is read
     * from: the image ripples, crumples and rises, as seen through hot air.
     *
     * The turbulence is three octaves of value noise (over the preamble's
     * `hash21`): the large one gives the wide ripples, the small ones the fine
     * boil. With a single octave the air looks like jelly. There are TWO fields,
     * one per axis, drifting in different directions: a single field would move
     * every pixel in a block and would read as camera shake, not as eddies.
     *
     * The clock is SONG TIME, not the engine's: the effect is a pure function of
     * the instant, so the preview matches the export, a scrub repositions it and
     * exporting twice gives the same file — the same guarantee as the LFOs. The
     * price: while paused, the air freezes, like everything else.
     *
     * «Agitación» and «Ascenso» come in STATIC on purpose: the phase is t·v,
     * not the integral of v, so modulating them with the audio would give phase
     * jumps on every beat instead of speeding up the boil. The control meant for
     * the sound is «Intensidad», which does scale in place without breaking
     * anything — the mirage that shimmers with the kick.
     */
    type: 'heat',
    label: t('Calor'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('amount', t('Intensidad'), { min: 0, max: 60, step: 0.5, default: 12, amount: 60 }),
      // The eddies' size, in format pixels: independent of the preview's
      // resolution and of 16:9 vs 9:16.
      param('size', t('Tamaño'), { min: 20, max: 400, step: 1, default: 120, amount: 20 }),
      param('speed', t('Agitación'), { min: 0, max: 4, step: 0.05, default: 1, amount: 0 }),
      param('rise', t('Ascenso'), { min: 0, max: 3, step: 0.05, default: 1, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'heat',
        uniforms: { uFx: 16, uFy: 9, uAx: 0, uAy: 0, uBoil: 0, uRise: 0, uSeed: 0 },
        fragment: `
uniform float uFx;
uniform float uFy;
uniform float uAx;
uniform float uAy;
uniform float uBoil;
uniform float uRise;
uniform float uSeed;

/** Value noise 0..1 with smooth interpolation. */
float ruido(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Three octaves, each at double the frequency and half the weight. */
float turbulencia(vec2 p) {
    float s = ruido(p) * 0.5 + ruido(p * 2.03 + 17.1) * 0.25 + ruido(p * 4.01 + 47.7) * 0.125;
    return s / 0.875;
}

void main(void) {
    // A coordinate in turbulence CELLS (the format divided by «Tamaño»), with
    // the seed as a domain offset: two Heat cards on the same layer do not boil
    // in unison.
    vec2 p = uvToCanvas(vTextureCoord) * vec2(uFx, uFy) + uSeed;

    // The whole field rises (sampling further and further DOWN the domain makes
    // the drawing appear higher and higher) while each axis drifts a different
    // way: hence the swirl instead of a block-wide shake.
    vec2 sube = vec2(0.0, uRise);
    float nx = turbulencia(p + sube + vec2(uBoil, 0.0));
    float ny = turbulencia(p + sube * 1.31 + vec2(-uBoil * 0.7, 51.3));

    // From 0..1 to −1..1: the air pushes both ways, not just one.
    vec2 desvio = (vec2(nx, ny) - 0.5) * 2.0 * vec2(uAx, uAy);

    // PINNED EDGES — After Effects' Turbulent Displace "Pin All Edges". The
    // shift is faded out over a ramp as wide as its own reach as it nears the
    // layer's edge: at the edge itself it is exactly zero. Without this,
    // shifting the read past the edge returns transparent and the layer's FRAME
    // (or the whole stage's, if the layer fills it) comes out cropped and
    // dancing — and heat should shimmer the content, not the frame. The reach is
    // converted from a fraction of the stage to the filter's uv scale with the
    // same linear part canvasToUv uses, so it can be subtracted against
    // uInputClamp.
    vec2 alcance = vec2(uAx, uAy) * uOutputTexture.xy / uInputSize.xy;
    vec2 borde = min(vTextureCoord - uInputClamp.xy, uInputClamp.zw - vTextureCoord);
    // The ramp starts ONE TEXEL inside (a dead zone): without it, the pixel
    // against the edge gets an infinitesimal but non-zero shift, and the
    // bilinear filter turns that into a one-pixel flicker all around the
    // outline.
    vec2 rampa = clamp((borde - pixelSize()) / max(alcance, vec2(1e-5)), 0.0, 1.0);
    // A LINEAR ramp (fixed on 2026-09-19): with the smoothstep that was there,
    // past the halfway point the value exceeds the linear one and the shift
    // could leave the layer, opening gaps in the outline at high intensities.
    // Linear, the shift never exceeds the distance to the edge.
    float pin = min(rampa.x, rampa.y);

    finalColor = sampleAt(canvasToUv(uvToCanvas(vTextureCoord) + desvio * pin));
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      const size = Math.max(20, v.size)
      s.set('uFx', ctx.width / size)
      s.set('uFy', ctx.height / size)
      // The intensity is in format pixels; here it is converted to the fraction
      // of the canvas the shader expects, axis by axis so the eddies are not
      // deformed.
      s.set('uAx', v.amount / ctx.width)
      s.set('uAy', v.amount / ctx.height)
      s.set('uBoil', ctx.songTime * v.speed * 0.6)
      // The rise is in cells/second derived from pixels/second (~60 px/s at 1):
      // small eddies rise as visibly as large ones.
      s.set('uRise', (ctx.songTime * v.rise * 60) / size)
      s.set('uSeed', ctx.seed * 97)
    },
  },

  /**
   * Sine wave: each row shifts in X according to its height, and each column in
   * Y according to its position — the flag, the water, the wobbling video
   * signal.
   *
   * Pending since 2026-07-29 («Deliberately postponed»), it landed on
   * 2026-09-19. Wavelengths and amplitudes in format PIXELS, like «Calor»: the
   * wave measures the same in the preview at 50 % as in the export, and in 16:9
   * as in 9:16.
   *
   * The clock is song time (preview = export, a scrub repositions it).
   * «Velocidad» comes in STATIC for the same reason as Heat's «Agitación»: the
   * phase is t·v, so modulating it would give jumps on every beat. What moves
   * with the sound are the amplitudes.
   */
  {
    type: 'sineWave',
    label: t('Onda senoidal'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('ampX', t('Onda en X'), { min: 0, max: 200, step: 0.5, default: 20, amount: 60 }),
      param('ampY', t('Onda en Y'), { min: 0, max: 200, step: 0.5, default: 0, amount: 0 }),
      param('length', t('Largo de onda'), { min: 8, max: 1000, step: 1, default: 160, amount: 20 }),
      param('speed', t('Velocidad'), { min: -4, max: 4, step: 0.05, default: 0.5, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'sineWave',
        uniforms: { uAx: 0, uAy: 0, uKx: 1, uKy: 1, uFase: 0 },
        fragment: `
uniform float uAx;
uniform float uAy;
uniform float uKx;
uniform float uKy;
uniform float uFase;

void main(void) {
    vec2 c = uvToCanvas(vTextureCoord);
    // X depends on the HEIGHT and Y on the horizontal position: that is what
    // draws the wave. With both amplitudes at once you get water.
    vec2 desvio = vec2(
        sin(c.y * uKy + uFase) * uAx,
        sin(c.x * uKx + uFase * 1.13) * uAy
    );
    // Pinned edges, as in «Calor»: the wave moves the content, not the layer's
    // frame. The ramp is LINEAR on purpose: that way the shift never exceeds the
    // distance to the edge. With Heat's smoothstep, past the ramp's halfway
    // point it does, and a wave — which reaches its maximum amplitude over and
    // over — read outside the layer and left gaps in the outline.
    vec2 alcance = vec2(uAx, uAy) * uOutputTexture.xy / uInputSize.xy;
    vec2 borde = min(vTextureCoord - uInputClamp.xy, uInputClamp.zw - vTextureCoord);
    vec2 rampa = clamp((borde - pixelSize()) / max(alcance, vec2(1e-5)), 0.0, 1.0);
    float pin = min(rampa.x, rampa.y);
    finalColor = sampleAt(canvasToUv(c + desvio * pin));
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      const largo = Math.max(8, v.length)
      // The shader works in stage fractions (0..1): the amplitudes and the wave
      // numbers are passed axis by axis so the wave is not deformed.
      s.set('uAx', v.ampX / ctx.width)
      s.set('uAy', v.ampY / ctx.height)
      s.set('uKx', (2 * Math.PI * ctx.width) / largo)
      s.set('uKy', (2 * Math.PI * ctx.height) / largo)
      s.set('uFase', ctx.songTime * v.speed * 2 * Math.PI)
    },
  },

  /**
   * Motion blur: the image smears in ONE direction.
   *
   * It goes as strength + angle, not as an X and Y displacement — the same
   * decision already taken with the Drop shadow, and for the same reason: a
   * smear is thought of as «which way», and with two axes you have to solve a
   * bit of trigonometry by hand every time you want to turn it without changing
   * the strength.
   */
  {
    type: 'motionBlur',
    label: t('Desenfoque de movimiento'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', t('Fuerza'), { min: 0, max: 80, step: 1, default: 20, amount: 70 }),
      param('angle', t('Ángulo'), { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    isNeutral: (v) => v.strength === 0,
    create: () => new MotionBlurFilter(),
    apply: (f, v) => {
      const s = f as MotionBlurFilter
      const rad = (v.angle * Math.PI) / 180
      s.velocityX = Math.cos(rad) * v.strength
      s.velocityY = Math.sin(rad) * v.strength
    },
  },

  /**
   * Reflection: the bottom half becomes the rippling reflection of the top one,
   * like water.
   *
   * The clock is `songTime` and not the engine's, so the ripple is a pure
   * function of the song instant: the preview matches the export and a scrub
   * repositions it (the same rule as «Calor» and «Película antigua»).
   */
  {
    type: 'reflection',
    label: t('Reflejo'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('boundary', t('Horizonte'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 20 }),
      param('amplitude', t('Onda'), { min: 0, max: 60, step: 0.5, default: 12, amount: 60 }),
      param('wavelength', t('Largo de onda'), { min: 4, max: 200, step: 1, default: 40, amount: 30 }),
      // At 1 the reflection is drawn upside down (a real mirror); at 0 the
      // image simply repeats, which is useful for strip loops.
      param('mirror', t('Espejo'), { min: 0, max: 1, step: 1, default: 1, amount: 0 }),
    ],
    create: () => new ReflectionFilter(),
    apply: (f, v, ctx) => {
      const s = f as ReflectionFilter
      s.boundary = v.boundary
      s.amplitude = [0, v.amplitude]
      s.waveLength = [v.wavelength * 0.75, v.wavelength]
      s.mirror = v.mirror >= 0.5
      s.time = ctx.songTime
    },
  },

  /**
   * Miniature (tilt-shift): one sharp band and the rest blurred, which is what
   * makes a real scene look like a toy.
   *
   * The band is described with «Posición» and «Grosor» instead of with the two
   * points the filter wants: the points are in canvas pixels, so changing format
   * would move the band. Here they are recomputed against the stage's size on
   * every frame, as the effects anchored to the centre already do.
   */
  {
    type: 'tiltShift',
    label: t('Maqueta'),
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('blur', t('Desenfoque'), { min: 0, max: 200, step: 1, default: 60, amount: 50 }),
      param('position', t('Posición'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('thickness', t('Grosor'), { min: 0.01, max: 1, step: 0.01, default: 0.25, amount: 40 }),
    ],
    create: () => new TiltShiftFilter(),
    apply: (f, v, ctx) => {
      const s = f as TiltShiftFilter
      s.blur = v.blur
      const centro = v.position * ctx.height
      const medio = (v.thickness * ctx.height) / 2
      s.start = new Point(0, centro - medio)
      s.end = new Point(ctx.width, centro + medio)
    },
  },

  /**
   * Simplex noise: organic clouds that push the colour around.
   *
   * `offsetZ` is the noise's third dimension: moving it with the song instant
   * makes the clouds deform without travelling, which is what sets this apart
   * from dragging a texture across the screen.
   */
  {
    type: 'simplexNoise',
    label: t('Ruido simplex'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('strength', t('Fuerza'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      param('scale', t('Tamaño'), { min: 1, max: 60, step: 0.5, default: 10, amount: 40 }),
      param('speed', t('Deriva'), { min: 0, max: 4, step: 0.05, default: 0.5, amount: 20 }),
    ],
    create: () => new SimplexNoiseFilter(),
    apply: (f, v, ctx) => {
      const s = f as SimplexNoiseFilter
      s.strength = v.strength
      s.noiseScale = v.scale
      // As in «Calor»: the drift comes in STATIC by default because the phase
      // is `t · v` and not the integral of `v` — modulating it with the audio
      // would give a phase jump on every beat. The control for the sound is the
      // strength.
      s.offsetZ = ctx.songTime * v.speed
    },
  },

  /**
   * Sun rays crossing the scene.
   *
   * `gain` and `lacunarity` are the two that change its character: the first,
   * how much light gets through; the second, whether there are a few wide rays
   * or many thin ones. Song clock, like the rest of the animated ones.
   */
  {
    type: 'godray',
    label: t('Rayos de sol'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('gain', t('Intensidad'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 70 }),
      param('angle', t('Ángulo'), { min: -60, max: 60, step: 1, default: 30, amount: 30 }),
      param('detail', t('Detalle'), { min: 1, max: 5, step: 0.05, default: 2.5, amount: 30 }),
      param('alpha', t('Opacidad'), { min: 0, max: 1, step: 0.01, default: 1, amount: 40 }),
    ],
    create: () => new GodrayFilter(),
    apply: (f, v, ctx) => {
      const s = f as GodrayFilter
      s.gain = v.gain
      s.angle = v.angle
      s.lacunarity = v.detail
      s.alpha = v.alpha
      s.time = ctx.songTime
    },
  },
]
