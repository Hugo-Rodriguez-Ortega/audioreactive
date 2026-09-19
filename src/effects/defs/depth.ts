import { Texture } from 'pixi.js'
import { ShaderFilter } from '../../engine/shader'
import { colorParam, optionParam, param, type EffectDef, type RenderContext } from '../types'

/**
 * Efectos de PROFUNDIDAD (punto 10 del plan, 2026-09-19).
 *
 * Todos leen el mapa de profundidad de la capa (`ctx.depth`: 0 lejos, 1 cerca,
 * en coordenadas de mesa, ya alineado con la foto por el motor). Mientras el
 * mapa se calcula —o si la capa no es una foto— no hacen nada: la imagen pasa
 * tal cual, que es mejor que un efecto a medias.
 *
 * Los mandos van en la misma escala que el mapa (0..1), así «Foco 0,8» es «lo
 * que está bastante cerca» en cualquier foto: el mapa se normaliza por imagen.
 */

const PRELUDIO = `
uniform sampler2D uDepth;
uniform float uHasDepth;
/** Profundidad en una coordenada de filtro (0 lejos, 1 cerca). */
float prof(vec2 uv) {
    return texture(uDepth, uvToCanvas(uv)).r;
}
`

/** Un filtro con el mapa de profundidad como textura prestada (no suya). */
function depthShader<K extends string>(name: string, fragment: string, uniforms: Record<K, number>) {
  return new ShaderFilter<K | 'uHasDepth'>(
    name,
    `${PRELUDIO}\n${fragment}`,
    { ...uniforms, uHasDepth: 0 } as Record<K | 'uHasDepth', number>,
    {},
    false,
    { uDepth: Texture.WHITE.source },
  )
}

/** Engancha el mapa de este fotograma (o dice que no hay). */
function conMapa(f: ShaderFilter<string>, ctx: RenderContext) {
  const fuente = ctx.depth ?? Texture.WHITE.source
  if (f.resources.uDepth !== fuente) {
    f.resources.uDepth = fuente
    f.resources.uDepthSampler = fuente.style
  }
  f.set('uHasDepth', ctx.depth ? 1 : 0)
}

export const DEPTH_EFFECTS: EffectDef[] = [
  {
    /**
     * Desenfoque por profundidad: lo que está en el plano de foco, nítido; lo
     * que se aleja de él, borroso. Con el foco modulado, el bombo «enfoca» y
     * desenfoca la escena.
     */
    type: 'depthBlur',
    label: 'Desenfoque por profundidad',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('focus', 'Foco', { min: 0, max: 1, step: 0.01, default: 0.8, amount: 40 }),
      param('range', 'Profundidad de campo', { min: 0.01, max: 1, step: 0.01, default: 0.2, amount: 20 }),
      param('amount', 'Desenfoque', { min: 0, max: 40, step: 0.5, default: 12, amount: 40 }),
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
    // 16 muestras en espiral de ángulo áureo: un disco sin patrón de rejilla.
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
      // El radio en píxeles del formato, pasado a la coordenada del filtro.
      s.set('uRadioX', v.amount / ctx.width)
      s.set('uRadioY', v.amount / ctx.height)
    },
  },
  {
    /** Niebla: el color de la niebla se come lo lejano. */
    type: 'depthFog',
    label: 'Niebla',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      colorParam('color', 'Color', 0xc8d2e0),
      param('start', 'Empieza en', { min: 0, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      param('density', 'Densidad', { min: 0, max: 1, step: 0.01, default: 0.8, amount: 40 }),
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
    // Premultiplicado: la niebla también se multiplica por el alfa del píxel.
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
     * Recorte por profundidad: deja solo lo cercano (o solo el fondo). Una
     * máscara sin rotoscopia; con el corte modulado, el sonido «saca» el primer
     * plano de la escena.
     */
    type: 'depthKey',
    label: 'Recorte por profundidad',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('cut', 'Corte', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('softness', 'Suavidad', { min: 0, max: 0.5, step: 0.005, default: 0.05, amount: 20 }),
      optionParam('keep', 'Deja', ['Lo cercano', 'El fondo'], 0),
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
     * Paralaje 2.5D: cada píxel se desplaza según lo cerca que está, así que un
     * movimiento pequeño da sensación de volumen. Con el desplazamiento
     * modulado, el bombo empuja lo cercano y deja quieto el fondo.
     */
    type: 'depthParallax',
    label: 'Paralaje',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('amount', 'Desplazamiento', { min: -80, max: 80, step: 0.5, default: 20, amount: 60 }),
      param('angle', 'Dirección', { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    create: () =>
      depthShader(
        'depthParallax',
        `
uniform float uDirX;
uniform float uDirY;

void main(void) {
    if (uHasDepth < 0.5) { finalColor = sampleAt(vTextureCoord); return; }
    // Se busca de dónde viene el píxel: lo cercano (d alto) se mueve más. Tres
    // pasos de refinado evitan el desgarro en los bordes de profundidad.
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
]
