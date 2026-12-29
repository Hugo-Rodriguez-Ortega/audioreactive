import { t } from '../../i18n'
import { Texture } from 'pixi.js'
import { ShaderFilter } from '../../engine/shader'
import { colorParam, optionParam, param, type EffectDef, type RenderContext } from '../types'

/**
 * DEPTH effects (item 10 of the plan, 2026-09-19).
 *
 * They all read the layer's depth map (`ctx.depth`: 0 far, 1 near, in stage
 * coordinates, already aligned with the photo by the engine). While the map is
 * being computed — or if the layer is not a photo — they do nothing: the image
 * passes through as it is, which beats a half-done effect.
 *
 * The controls run on the same scale as the map (0..1), so «Focus 0.8» means
 * «what is fairly close» on any photo: the map is normalised per image.
 */

const PRELUDIO = `
uniform sampler2D uDepth;
uniform float uHasDepth;
uniform float uDFar;
uniform float uDNear;
uniform float uDInv;
uniform float uDEdge;
uniform float uDPxX;
uniform float uDPxY;
/**
 * The depth at a filter coordinate (0 far, 1 near), already with the layer's
 * map adjustments. The same arithmetic as \`remapDepth()\` in
 * \`store/depthAdjust.ts\`, which is where it is tested with no GPU.
 */
float profCruda(vec2 uv) {
    float d = texture(uDepth, uvToCanvas(uv)).r;
    float rango = uDNear - uDFar;
    // With both ends touching there is no mapping: it cuts hard. The divisor is
    // guarded anyway, since some compilers evaluate both branches.
    float seguro = abs(rango) < 0.0001 ? 0.0001 : rango;
    float t = abs(rango) < 0.0001 ? step(uDFar, d) : (d - uDFar) / seguro;
    float k = clamp(t, 0.0, 1.0);
    return uDInv > 0.5 ? 1.0 - k : k;
}

/**
 * A point's depth, with the edges snapped to the IMAGE's.
 *
 * The map comes out of the model at 518 px on the long side and is stretched, so
 * on hair or on a silhouette against the sky it runs half a pixel behind the
 * photo. With \`uDEdge\` above zero, each point is blended with its eight
 * neighbours WEIGHTING HOW MUCH THEY LOOK LIKE IT IN COLOUR: where the image
 * changes abruptly, the neighbours on the other side carry no weight and the map
 * cuts there. It is a guided bilateral, the same principle mask refinements
 * use.
 *
 * Switched off it costs nothing (the branch is the same for every pixel); it
 * costs eight reads of the map and eight of the image when turned up.
 */
float prof(vec2 uv) {
    if (uDEdge < 0.01) return profCruda(uv);
    vec3 c0 = sampleAt(uv).rgb;
    float radio = mix(0.5, 3.0, clamp(uDEdge, 0.0, 1.0));
    vec2 paso = vec2(uDPxX, uDPxY) * radio;
    float suma = profCruda(uv);
    float peso = 1.0;
    for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853981;
        vec2 off = vec2(cos(a), sin(a)) * paso;
        vec3 c = sampleAt(uv + off).rgb;
        vec3 dc = c - c0;
        // The more alike the colour, the more weight. The 30 comes from the
        // fact that a difference of ~0.2 in colour already leaves the neighbour
        // with almost no vote.
        float w = exp(-dot(dc, dc) * 30.0);
        suma += profCruda(uv + off) * w;
        peso += w;
    }
    return suma / peso;
}
`

/** A filter with the depth map as a borrowed texture (not its own). */
function depthShader<K extends string>(name: string, fragment: string, uniforms: Record<K, number>) {
  type Comunes = 'uHasDepth' | 'uDFar' | 'uDNear' | 'uDInv' | 'uDEdge' | 'uDPxX' | 'uDPxY'
  return new ShaderFilter<K | Comunes>(
    name,
    `${PRELUDIO}\n${fragment}`,
    {
      ...uniforms,
      uHasDepth: 0,
      uDFar: 0,
      uDNear: 1,
      uDInv: 0,
      uDEdge: 0,
      uDPxX: 0,
      uDPxY: 0,
    } as Record<K | Comunes, number>,
    {},
    false,
    { uDepth: Texture.WHITE.source },
  )
}

/** Binds this frame's map (or says there is none). */
function conMapa(f: ShaderFilter<string>, ctx: RenderContext) {
  const fuente = ctx.depth ?? Texture.WHITE.source
  if (f.resources.uDepth !== fuente) {
    f.resources.uDepth = fuente
    f.resources.uDepthSampler = fuente.style
  }
  f.set('uHasDepth', ctx.depth ? 1 : 0)
  // The map's adjustments belong to the LAYER, not to the effect: they arrive
  // through the context and every depth effect on that layer sees the same.
  const a = ctx.depthAdjust
  f.set('uDFar', a?.far ?? 0)
  f.set('uDNear', a?.near ?? 1)
  f.set('uDInv', a?.invert ? 1 : 0)
  f.set('uDEdge', a?.edge ?? 0)
  // One format pixel, in the filter's coordinate: the refinement's radius goes
  // in STAGE pixels, not the preview's, or it would change with the zoom.
  f.set('uDPxX', 1 / ctx.width)
  f.set('uDPxY', 1 / ctx.height)
}

export const DEPTH_EFFECTS: EffectDef[] = [
  {
    /**
     * Depth blur: whatever is on the focal plane stays sharp; whatever moves
     * away from it blurs. With the focus modulated, the kick «focuses» and
     * unfocuses the scene.
     */
    type: 'depthBlur',
    label: t('Desenfoque por profundidad'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('focus', t('Foco'), { min: 0, max: 1, step: 0.01, default: 0.8, amount: 40 }),
      param('range', t('Profundidad de campo'), { min: 0.01, max: 1, step: 0.01, default: 0.2, amount: 20 }),
      param('amount', t('Desenfoque'), { min: 0, max: 40, step: 0.5, default: 12, amount: 40 }),
    ],
    create: () =>
      depthShader(
        'depthBlur',
        `
uniform float uFocus;
uniform float uRange;
uniform float uRadioX;
uniform float uRadioY;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    float d = prof(vTextureCoord);
    float k = smoothstep(0.0, uRange, abs(d - uFocus));
    if (k < 0.01) { finalColor = c; return; }
    // 16 samples in a golden-angle spiral: a disc with no grid pattern.
    vec4 suma = c;
    float n = 1.0;
    for (int i = 1; i <= 16; i++) {
        float fi = float(i);
        float r = sqrt(fi / 16.0);
        float a = fi * 2.39996;
        suma += sampleAt(vTextureCoord + vec2(cos(a), sin(a)) * r * vec2(uRadioX, uRadioY) * k);
        n += 1.0;
    }
    finalColor = suma / n;
}`,
        { uFocus: 0.8, uRange: 0.2, uRadioX: 0, uRadioY: 0 },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      s.set('uFocus', v.focus)
      s.set('uRange', v.range)
      // The radius in format pixels, converted to the filter's coordinate.
      s.set('uRadioX', v.amount / ctx.width)
      s.set('uRadioY', v.amount / ctx.height)
    },
  },
  {
    /** Fog: the fog's colour eats what is far away. */
    type: 'depthFog',
    label: t('Niebla'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      colorParam('color', t('Color'), 0xc8d2e0),
      param('start', t('Empieza en'), { min: 0, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      param('density', t('Densidad'), { min: 0, max: 1, step: 0.01, default: 0.8, amount: 40 }),
    ],
    create: () =>
      depthShader(
        'depthFog',
        `
uniform float uR;
uniform float uG;
uniform float uB;
uniform float uStart;
uniform float uDensity;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    float lejos = 1.0 - prof(vTextureCoord);
    float k = smoothstep(1.0 - uStart, 1.0, lejos) * uDensity;
    // Premultiplied: the fog is multiplied by the pixel's alpha too.
    finalColor = vec4(mix(c.rgb, vec3(uR, uG, uB) * c.a, k), c.a);
}`,
        { uR: 0.8, uG: 0.8, uB: 0.9, uStart: 0.6, uDensity: 0.8 },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      const col = Math.round(v.color)
      s.set('uR', ((col >> 16) & 255) / 255)
      s.set('uG', ((col >> 8) & 255) / 255)
      s.set('uB', (col & 255) / 255)
      s.set('uStart', v.start)
      s.set('uDensity', v.density)
    },
  },
  {
    /**
     * Depth cutoff: it keeps only what is near (or only the background). A mask
     * with no rotoscoping; with the cutoff modulated, the sound «pulls» the
     * foreground out of the scene.
     */
    type: 'depthKey',
    label: t('Recorte por profundidad'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('cut', t('Corte'), { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('softness', t('Suavidad'), { min: 0, max: 0.5, step: 0.005, default: 0.05, amount: 20 }),
      optionParam('keep', t('Deja'), [t('Lo cercano'), t('El fondo')], 0),
    ],
    create: () =>
      depthShader(
        'depthKey',
        `
uniform float uCut;
uniform float uSoft;
uniform float uKeep;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    float d = prof(vTextureCoord);
    float k = smoothstep(uCut - uSoft, uCut + uSoft, d);
    k = uKeep < 0.5 ? k : 1.0 - k;
    finalColor = c * k;
}`,
        { uCut: 0.5, uSoft: 0.05, uKeep: 0 },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      s.set('uCut', v.cut)
      s.set('uSoft', Math.max(0.001, v.softness))
      s.set('uKeep', Math.round(v.keep))
    },
  },
  {
    /**
     * 2.5D parallax: each pixel shifts according to how near it is, so a small
     * movement gives a sense of volume. With the displacement modulated, the
     * kick pushes what is near and leaves the background still.
     */
    type: 'depthParallax',
    label: t('Paralaje'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('amount', t('Desplazamiento'), { min: -80, max: 80, step: 0.5, default: 20, amount: 60 }),
      param('angle', t('Dirección'), { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    create: () =>
      depthShader(
        'depthParallax',
        `
uniform float uDirX;
uniform float uDirY;

void main(void) {
    if (uHasDepth < 0.5) { finalColor = sampleAt(vTextureCoord); return; }
    // Where the pixel comes from is searched for: what is near (high d) moves
    // more. Three refinement steps avoid tearing at the depth edges.
    vec2 uv = vTextureCoord;
    for (int i = 0; i < 3; i++) {
        uv = vTextureCoord - vec2(uDirX, uDirY) * (prof(uv) - 0.5);
    }
    finalColor = sampleAt(uv);
}`,
        { uDirX: 0, uDirY: 0 },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      const a = (v.angle * Math.PI) / 180
      s.set('uDirX', (Math.cos(a) * v.amount) / ctx.width)
      s.set('uDirY', (Math.sin(a) * v.amount) / ctx.height)
    },
  },
  {
    /**
     * Relief light: it lights the photo AS IF IT HAD VOLUME.
     *
     * A normal (where each pixel faces) comes out of the map's slope, and a
     * directional light is computed with it. It is not a contrast trick: moving
     * the light around reveals the relief, because what changes is where it
     * comes from. With the direction modulated, the kick swings the light around
     * the scene.
     *
     * The layer's colour is MULTIPLIED by the light, so it respects the
     * premultiplied alpha and there is nothing to touch.
     *
     * «Dirección» is where the light COMES FROM: 0 is from the right and 90
     * from above. It is the only effect that flips the Y axis (the rest follow
     * the texture's, downwards), because that is how one always talks about a
     * light.
     */
    type: 'depthLight',
    label: t('Luz de relieve'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('angle', t('Dirección'), { min: 0, max: 360, step: 1, default: 45, amount: 60 }),
      param('height', t('Altura'), { min: 0.05, max: 1, step: 0.01, default: 0.5, amount: 30 }),
      param('relief', t('Relieve'), { min: 0, max: 60, step: 0.5, default: 20, amount: 40 }),
      param('strength', t('Intensidad'), { min: 0, max: 2, step: 0.01, default: 1, amount: 40 }),
      param('ambient', t('Luz de ambiente'), { min: 0, max: 1, step: 0.01, default: 0.45, amount: 20 }),
      colorParam('color', t('Color de la luz'), 0xffffff),
    ],
    create: () =>
      depthShader(
        'depthLight',
        `
uniform float uDirX;
uniform float uDirY;
uniform float uDirZ;
uniform float uRelief;
uniform float uStrength;
uniform float uAmbient;
uniform float uPxX;
uniform float uPxY;
uniform float uR;
uniform float uG;
uniform float uB;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    // The map's slope, on both axes, with one sample on each side: it is the
    // central gradient, which does not shift the relief by half a pixel.
    float dx = prof(vTextureCoord + vec2(uPxX, 0.0)) - prof(vTextureCoord - vec2(uPxX, 0.0));
    float dy = prof(vTextureCoord + vec2(0.0, uPxY)) - prof(vTextureCoord - vec2(0.0, uPxY));
    vec3 normal = normalize(vec3(-dx * uRelief, -dy * uRelief, 1.0));
    vec3 luz = normalize(vec3(uDirX, uDirY, uDirZ));
    float difusa = max(dot(normal, luz), 0.0);
    vec3 tono = vec3(uR, uG, uB) * (uAmbient + difusa * uStrength);
    finalColor = vec4(c.rgb * tono, c.a);
}`,
        {
          uDirX: 0,
          uDirY: 0,
          uDirZ: 0.5,
          uRelief: 20,
          uStrength: 1,
          uAmbient: 0.45,
          uPxX: 0,
          uPxY: 0,
          uR: 1,
          uG: 1,
          uB: 1,
        },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      const a = (v.angle * Math.PI) / 180
      s.set('uDirX', Math.cos(a))
      // Y upwards: 90° is the overhead light, not the one from below.
      s.set('uDirY', -Math.sin(a))
      s.set('uDirZ', Math.max(0.05, v.height))
      s.set('uRelief', v.relief)
      s.set('uStrength', v.strength)
      s.set('uAmbient', v.ambient)
      // One format pixel, in the filter's coordinate.
      s.set('uPxX', 1 / ctx.width)
      s.set('uPxY', 1 / ctx.height)
      const col = Math.round(v.color)
      s.set('uR', ((col >> 16) & 255) / 255)
      s.set('uG', ((col >> 8) & 255) / 255)
      s.set('uB', (col & 255) / 255)
    },
  },
  {
    /**
     * See the depth: it shows the MAP instead of the image, already with the
     * layer's adjustments applied (white near, black far).
     *
     * It is the tool for calibrating «Fondo» and «Primer plano» without
     * guessing: switch it on, move the two ends until the subject separates from
     * the background, and switch it off. Being an ordinary effect, it also works
     * as imagery: with «Mapa de degradado» below, the map becomes a colour
     * layer.
     */
    type: 'depthView',
    label: t('Ver la profundidad'),
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [param('mix', t('Mezcla'), { min: 0, max: 1, step: 0.01, default: 1, amount: 30 })],
    create: () =>
      depthShader(
        'depthView',
        `
uniform float uMix;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    float d = prof(vTextureCoord);
    // Premultiplied: the grey is multiplied by the pixel's alpha too.
    finalColor = vec4(mix(c.rgb, vec3(d) * c.a, uMix), c.a);
}`,
        { uMix: 1 },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as ShaderFilter<string>
      conMapa(s, ctx)
      s.set('uMix', v.mix)
    },
  },
]
