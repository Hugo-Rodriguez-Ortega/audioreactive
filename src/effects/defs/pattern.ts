import { t } from '../../i18n'
import { CRTFilter, OutlineFilter, ShockwaveFilter } from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { DelayRingFilter, MAX_PASOS } from '../../engine/delayRing'
import { optionParam, param, type EffectDef } from '../types'

export const PATTERN_EFFECTS: EffectDef[] = [
  {
    /**
     * Kaleidoscope: it splits the canvas into N sectors and repeats the first
     * one mirrored. It is one of the effects that pay off most in audio-reactive
     * work — moving the sector count with the kick takes the whole image apart
     * and puts it back together.
     */
    type: 'kaleido',
    label: t('Caleidoscopio'),
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      param('sides', t('Sectores'), { min: 2, max: 24, step: 1, default: 6, amount: 40 }),
      param('spin', t('Giro'), { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // Where the repeated sector is read from: it brings the motif closer or further.
      param('zoom', t('Acercar'), { min: 0.2, max: 3, step: 0.01, default: 1, amount: 25 }),
    ],
    create: () =>
      makeShader({
        name: 'kaleido',
        uniforms: { uSides: 6, uSpin: 0, uZoom: 1 },
        fragment: `
uniform float uSides;
uniform float uSpin;
uniform float uZoom;

const float TAU = 6.2831853;

void main(void) {
    vec2 p = uvToCanvas(vTextureCoord) - 0.5;

    // To polar coordinates so the angle can be folded.
    float radio = length(p);
    float angulo = atan(p.y, p.x) + radians(uSpin);

    // The angle is folded inside ONE sector and mirrored at its midpoint: the
    // mirroring is what creates the kaleidoscope's mirror symmetry (without it,
    // it would be a plain fan repeat).
    float sector = TAU / max(2.0, uSides);
    angulo = mod(angulo, sector);
    angulo = abs(angulo - sector * 0.5);

    vec2 leido = vec2(cos(angulo), sin(angulo)) * radio / max(0.01, uZoom) + 0.5;
    finalColor = sampleAt(canvasToUv(leido));
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uSides', Math.max(2, Math.round(v.sides)))
      s.set('uSpin', v.spin)
      s.set('uZoom', v.zoom)
    },
  },
  {
    /**
     * Duplicate: it spreads COPIES of the layer (or of the group) across the
     * stage, from an exact grid to a random scatter, with the same control.
     *
     * The copies are really composed, one on top of another, instead of folding
     * the coordinate as a mosaic would. It costs one texture read per copy —
     * hence the cap of 36 — but it is what lets them OVERLAP, turn and change
     * size; by folding, each copy would live trapped in its cell and scattering
     * them would clip them against the neighbouring cell.
     *
     * «Desorden» is not a switch between two modes but the path between them:
     * at 0 it is the grid nailed down, at 1 the copies land wherever they like,
     * and in between there is a grid coming apart. That is what makes it worth
     * modulating with the audio — the grid explodes with the kick and puts
     * itself back together.
     *
     * STAGGERED DELAY (2026-09-19, item 4 of the plan): each column (or row)
     * shows the layer as it was one step before the previous one, so a movement
     * travels across the copies from left to right. Everything that REACHES this
     * effect travels with the delay: the video's frame and the effects below it
     * in the chain (the ones above are applied afterwards, to the whole). The
     * past is stored, not recomputed (see `DelayRingFilter`). At most `MAX_PASOS`
     * distinct steps: a column beyond that repeats the last one.
     */
    type: 'duplicate',
    label: t('Duplicar'),
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      param('columns', t('Columnas'), { min: 1, max: 6, step: 1, default: 3, amount: 30 }),
      param('rows', t('Filas'), { min: 1, max: 6, step: 1, default: 3, amount: 30 }),
      // 0 = an exact grid · 1 = each copy wherever it pleases.
      param('scatter', t('Desorden'), { min: 0, max: 1, step: 0.01, default: 0, amount: 60 }),
      // Each copy's size within its cell. Above 1 they overlap.
      param('size', t('Tamaño'), { min: 0.1, max: 2, step: 0.01, default: 1, amount: 30 }),
      param('spin', t('Giro'), { min: -180, max: 180, step: 1, default: 0, amount: 40 }),
      // Seconds between one step and the next. At 0 there is no delay (and
      // nothing is stored): it is the usual Duplicate, on the same frame.
      param('delay', t('Retardo (s)'), { min: 0, max: 1, step: 0.01, default: 0, amount: 0 }),
      optionParam(
        'delayDir',
        t('El retardo va'),
        [
          t('Izquierda → derecha'),
          t('Derecha → izquierda'),
          t('Arriba → abajo'),
          t('Abajo → arriba'),
          // Asked for by Hugo on 2026-09-19: with the four above, every copy in
          // the same column (or row) shows the SAME moment. This one hands out
          // one step per copy, in reading order, which is the cascade you expect
          // on seeing the grid.
          t('Copia a copia'),
        ],
        0,
      ),
    ],
    create: (ctx) =>
      new DelayRingFilter(
        'duplicate',
        `
uniform float uCols;
uniform float uRows;
uniform float uScatter;
uniform float uSize;
uniform float uSpin;
uniform float uSeed;
uniform float uAspect;
uniform float uRetardo;
uniform float uDir;

// The copy cap. It is not a whim: each copy is one texture read PER PIXEL, so
// the cost grows with the product of columns and rows.
const int MAX_COPIAS = 36;

/**
 * Reads the layer in STAGE coordinates, and nothing outside it.
 *
 * The explicit clipping matters: without it, a shifted copy would read whatever
 * is next to it in the pooled texture and would smear a mess instead of
 * ending.
 */
vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

/**
 * The same, but from PASO steps ago. With no delay, or with the slot still
 * empty (it has just started, or there was a jump), it shows the present: better
 * a copy running ahead than a gap.
 */
vec4 leerMesaEn(vec2 q, float paso) {
    if (uRetardo < 0.5 || paso < 0.5) return leerMesa(q);
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    vec2 uv = canvasToUv(q);
    if (uv.x < uInputClamp.x || uv.y < uInputClamp.y ||
        uv.x > uInputClamp.z || uv.y > uInputClamp.w) return vec4(0.0);
    vec4 pasado = leerPasado(uv, paso);
    return pasado.a < 0.0 ? leerMesa(q) : pasado;
}

void main(void) {
    // Everything is done in a space corrected for the format's aspect ratio.
    // That is what makes a copy a COPY: working in 0..1 over the stage, fitting
    // the whole canvas into a cell would squash it into that cell's shape, and
    // in 16:9 with 4×2 the copies would come out stretched.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    int columnas = int(max(1.0, floor(uCols)));
    int filas = int(max(1.0, floor(uRows)));
    vec2 celda = vec2(float(columnas), float(filas));
    // With two integers by hand, and not with min(): some drivers' GLSL
    // compiler does not resolve min's integer overload and aborts with "no
    // matching overloaded function", leaving the effect with no filter.
    int total = columnas * filas;
    if (total > MAX_COPIAS) total = MAX_COPIAS;

    float giro = radians(uSpin);
    float escala = max(0.05, uSize);

    vec4 acumulado = vec4(0.0);

    for (int i = 0; i < MAX_COPIAS; i++) {
        if (i >= total) break;

        int fila = i / columnas;
        int columna = i - fila * columnas;

        // The place it would be due in the grid...
        vec2 enRejilla = ((vec2(float(columna), float(fila)) + 0.5) / celda - 0.5) * forma;
        // ...and a random place, stable for this copy and this effect (the
        // seed comes from the id, so the same project always looks the same).
        float r1 = hash21(vec2(float(i) + 1.0, uSeed * 37.0));
        float r2 = hash21(vec2(float(i) + 11.0, uSeed * 53.0));
        float r3 = hash21(vec2(float(i) + 23.0, uSeed * 71.0));
        float r4 = hash21(vec2(float(i) + 41.0, uSeed * 97.0));

        vec2 centro = mix(enRejilla, (vec2(r1, r2) - 0.5) * forma, uScatter);
        // When scattering, each copy turns and changes size on its own:
        // otherwise a pile of identical copies moved around still reads as a
        // broken grid.
        float giroCopia = giro + (r3 - 0.5) * uScatter * 3.14159;
        float escalaCopia = escala * (1.0 + (r4 - 0.5) * uScatter * 0.8);

        // A UNIFORM reduction: the one that makes the whole stage fit the
        // tighter of the two cell dimensions. Shrinking differently per axis
        // would fill the cell better, but would deform the copy.
        float encoge = min(1.0 / celda.x, 1.0 / celda.y) * max(0.05, escalaCopia);

        // From the stage point to the coordinate inside THIS copy.
        vec2 rel = rotate2d(p - centro, -giroCopia) / encoge;

        // Which delay step this copy is due, according to the direction. The
        // last mode does not go by axes: one copy, one step, in reading
        // order.
        float paso = uDir < 0.5 ? float(columna)
            : uDir < 1.5 ? float(columnas - 1 - columna)
            : uDir < 2.5 ? float(fila)
            : uDir < 3.5 ? float(filas - 1 - fila)
            : float(i);
        paso = min(paso, ${MAX_PASOS}.0);
        vec4 muestra = leerMesaEn(rel / forma + 0.5, paso);

        // On top of the accumulation, with the colour already premultiplied.
        acumulado = muestra + acumulado * (1.0 - muestra.a);
    }

    finalColor = acumulado;
}`,
        {
          uCols: 3,
          uRows: 3,
          uScatter: 0,
          uSize: 1,
          uSpin: 0,
          uSeed: ctx.seed,
          uAspect: 1,
          uRetardo: 0,
          uDir: 0,
        },
      ),
    apply: (f, v, ctx) => {
      const s = f as DelayRingFilter
      const columnas = Math.max(1, Math.round(v.columns))
      const filas = Math.max(1, Math.round(v.rows))
      s.set('uCols', columnas)
      s.set('uRows', filas)
      s.set('uScatter', v.scatter)
      s.set('uSize', v.size)
      s.set('uSpin', v.spin)
      s.set('uSeed', ctx.seed)
      s.set('uAspect', ctx.width / ctx.height)
      const dir = Math.round(v.delayDir)
      const retardo = v.delay > 0.005
      s.set('uRetardo', retardo ? 1 : 0)
      s.set('uDir', dir)
      // What the ring has to store: as many steps as there are copies (or
      // columns or rows, depending on the mode) behind the first, up to the slot
      // cap. Asking for fewer saves one layer-sized texture per step.
      s.ahora = ctx.songTime
      s.espaciado = retardo ? v.delay : 0
      const escalones = dir >= 4 ? columnas * filas : dir < 2 ? columnas : filas
      s.pasos = Math.min(MAX_PASOS, escalones - 1)
    },
  },
  {
    /**
     * Symmetry: it mirrors the layer over ONE line that can be moved and
     * turned.
     *
     * It is the kaleidoscope reduced to essentials and, for that very reason,
     * far more manageable: the kaleidoscope folds the angle into N sectors
     * around the centre and gives no say in WHERE the axis is. Here the axis is
     * a line with its angle and its offset, so it can be placed over a specific
     * feature of the image — and turning it gives vertical symmetry, horizontal
     * symmetry and every diagonal without changing effect.
     *
     * It works in a space corrected for the format's aspect ratio: without that,
     * an axis at 45° would come out crooked as soon as the stage was not square,
     * and the reflection would stop being perpendicular to the axis.
     */
    type: 'mirror',
    label: t('Simetría'),
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      // 0 = a vertical axis (left/right mirror). 90 = horizontal.
      param('angle', t('Ángulo del eje'), { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // Where the axis falls, as a % of the short side from the centre.
      param('offset', t('Posición del eje'), {
        min: -100,
        max: 100,
        step: 0.5,
        default: 0,
        amount: 25,
      }),
      // Which half is the good one and which is replaced by its reflection.
      param('flip', t('Lado espejado'), { min: 0, max: 1, step: 1, default: 0, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'mirror',
        uniforms: { uAngle: 0, uOffset: 0, uFlip: 0, uAspect: 1 },
        fragment: `
uniform float uAngle;
uniform float uOffset;
uniform float uFlip;
uniform float uAspect;

vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

void main(void) {
    // An aspect-corrected, centred space: here a line is a line and a
    // reflection is genuinely perpendicular.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    // The axis's normal. At angle 0 it points along X, that is, a VERTICAL axis.
    float a = radians(uAngle);
    vec2 normal = vec2(cos(a), sin(a));

    // The pixel's signed distance to the axis: negative on one side, positive on
    // the other. It is all that is needed to know who has to be mirrored.
    float d = dot(p, normal) - uOffset;

    // uFlip picks which half is kept; the other is replaced by the first one's
    // reflection, subtracting twice the distance along the normal.
    float lado = uFlip > 0.5 ? -1.0 : 1.0;
    if (d * lado > 0.0) p -= 2.0 * d * normal;

    finalColor = leerMesa(p / forma + 0.5);
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      s.set('uAngle', v.angle)
      // The offset goes as a % of the SHORT side so the control's travel is the
      // same in 16:9 as in 9:16.
      s.set('uOffset', (v.offset / 100) * (Math.min(ctx.width, ctx.height) / ctx.height) * 0.5)
      s.set('uFlip', v.flip >= 0.5 ? 1 : 0)
      s.set('uAspect', ctx.width / ctx.height)
    },
  },
  {
    /** Reduces the number of colour levels: a screen-print or GIF look. */
    type: 'posterize',
    label: t('Posterizar'),
    category: 'Color',
    kind: 'filter',
    params: [param('levels', t('Niveles'), { min: 2, max: 32, step: 1, default: 6, amount: 50 })],
    create: () =>
      makeShader({
        name: 'posterize',
        uniforms: { uLevels: 6 },
        fragment: `
uniform float uLevels;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // It has to be un-premultiplied before stepping: otherwise half-transparent
    // pixels land on a step that is not theirs.
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    float n = max(2.0, floor(uLevels));
    rgb = floor(rgb * n) / (n - 1.0);
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uLevels', Math.max(2, Math.round(v.levels)))
    },
  },
  {
    /** Darkens the edges towards the centre. It focuses the eye without touching anything else. */
    type: 'vignette',
    label: t('Viñeta'),
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('amount', t('Cantidad'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('size', t('Tamaño'), { min: 0.1, max: 1.5, step: 0.01, default: 0.75, amount: 25 }),
    ],
    create: () =>
      makeShader({
        name: 'vignette',
        uniforms: { uAmount: 0.5, uSize: 0.75 },
        fragment: `
uniform float uAmount;
uniform float uSize;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    vec2 p = uvToCanvas(vTextureCoord) - 0.5;
    // It is measured diagonally so the corners fall together in any format, and
    // not earlier on the long side.
    float d = length(p) / 0.7071;
    float sombra = 1.0 - uAmount * smoothstep(uSize * 0.6, uSize * 1.4, d);
    finalColor = c * sombra;
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uAmount', v.amount)
      s.set('uSize', v.size)
    },
  },
  {
    /** An old television set: scan lines, curvature and noise. */
    type: 'crt',
    label: t('Televisor'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('lineWidth', t('Grosor de línea'), { min: 0, max: 5, step: 0.05, default: 1 }),
      param('lineContrast', t('Marca de línea'), { min: 0, max: 1, step: 0.01, default: 0.25 }),
      param('curvature', t('Curvatura'), { min: 0, max: 10, step: 0.1, default: 1, amount: 25 }),
      param('noise', t('Ruido'), { min: 0, max: 1, step: 0.01, default: 0.1, amount: 60 }),
    ],
    create: () => new CRTFilter(),
    apply: (f, v, ctx) => {
      const crt = f as CRTFilter
      crt.lineWidth = v.lineWidth
      crt.lineContrast = v.lineContrast
      crt.curvature = v.curvature
      crt.noise = v.noise
      // The noise has to boil over time, or it sits there like a texture stuck
      // on top.
      crt.seed = ctx.songTime
      crt.time = ctx.songTime
    },
  },
  {
    /** A coloured border around whatever is opaque. With cut-out layers, very showy. */
    type: 'outline',
    label: t('Contorno'),
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('thickness', t('Grosor'), { min: 0, max: 20, step: 0.5, default: 3, amount: 60 }),
      // The border's hue, in turns of the colour wheel (0 = red, 0.33 = green…).
      param('hue', t('Tono'), { min: 0, max: 1, step: 0.005, default: 0, amount: 40 }),
    ],
    create: () => new OutlineFilter({ thickness: 3, color: 0xffffff }),
    apply: (f, v) => {
      const out = f as OutlineFilter
      out.thickness = v.thickness
      out.color = hueToRgb(v.hue)
    },
  },
  {
    /**
     * A shockwave expanding from the centre. With the sensitivity on the kick it
     * is the most direct "hit" effect there is.
     */
    type: 'shockwave',
    label: t('Onda expansiva'),
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('amplitude', t('Amplitud'), { min: 0, max: 100, step: 1, default: 30, amount: 60 }),
      param('wavelength', t('Longitud'), { min: 20, max: 400, step: 5, default: 160 }),
      // Pixels per second the wave opens at. The cycle is derived from this, it
      // is not asked for separately (see below).
      param('speed', t('Velocidad'), { min: 50, max: 2000, step: 10, default: 500, amount: 30 }),
    ],
    create: () => new ShockwaveFilter(),
    apply: (f, v, ctx) => {
      const wave = f as ShockwaveFilter
      wave.amplitude = v.amplitude
      wave.wavelength = v.wavelength
      wave.center = { x: ctx.width / 2, y: ctx.height / 2 }
      wave.speed = v.speed
      // The diagonal: it is how long the wave takes to leave the canvas by the corner.
      const alcance = Math.hypot(ctx.width, ctx.height) / 2
      wave.radius = alcance
      // The cycle is DERIVED from the reach and the speed. At first a loose
      // "every N seconds" was asked for, and at 500 px/s the wave crossed the
      // canvas in half a second: for the rest of the cycle nothing was visible
      // and the effect looked broken. This way there is always a wave on
      // screen.
      wave.time = ctx.songTime % (alcance / Math.max(1, v.speed))
    },
  },
]

/**
 * A colour wheel hue (0..1) to an 0xRRGGBB integer, with saturation and
 * brightness at maximum.
 *
 * It is textbook HSV→RGB. Careful with the `1 -`: the channel is worth the
 * COMPLEMENT of the ramp, not the ramp. Without it the hue comes out half a turn
 * off — 0.5, which should be cyan, came out red.
 */
function hueToRgb(hue: number): number {
  const h = ((hue % 1) + 1) % 1
  const canal = (n: number) => {
    const k = (n + h * 6) % 6
    return Math.round((1 - Math.max(0, Math.min(k, 4 - k, 1))) * 255)
  }
  return (canal(5) << 16) | (canal(3) << 8) | canal(1)
}
