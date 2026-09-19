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
uniform float uDFar;
uniform float uDNear;
uniform float uDInv;
uniform float uDEdge;
uniform float uDPxX;
uniform float uDPxY;
/**
 * Profundidad en una coordenada de filtro (0 lejos, 1 cerca), ya con los
 * ajustes del mapa de la capa. La misma cuenta que \`remapDepth()\` en
 * \`store/depthAdjust.ts\`, que es donde se prueba sin GPU.
 */
float profCruda(vec2 uv) {
    float d = texture(uDepth, uvToCanvas(uv)).r;
    float rango = uDNear - uDFar;
    // Con los dos extremos pegados no hay reparto: se corta en seco. El divisor
    // se protege igualmente, que hay compiladores que calculan las dos ramas.
    float seguro = abs(rango) < 0.0001 ? 0.0001 : rango;
    float t = abs(rango) < 0.0001 ? step(uDFar, d) : (d - uDFar) / seguro;
    float k = clamp(t, 0.0, 1.0);
    return uDInv > 0.5 ? 1.0 - k : k;
}

/**
 * La profundidad de un punto, con los bordes pegados a los de la IMAGEN.
 *
 * El mapa sale del modelo a 518 px de lado largo y se estira, así que en el
 * pelo o en una silueta contra el cielo va medio píxel por detrás de la foto.
 * Con \`uDEdge\` por encima de cero, cada punto se mezcla con sus ocho vecinos
 * PESANDO CUÁNTO SE LE PARECEN EN COLOR: donde la imagen cambia de golpe, los
 * vecinos del otro lado no pesan y el mapa corta ahí. Es un bilateral guiado,
 * el mismo principio que usan los refinados de máscara.
 *
 * Apagado no cuesta nada (la rama es la misma para todos los píxeles); cuesta
 * ocho lecturas del mapa y ocho de la imagen cuando se sube.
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
        // Cuanto más se parece el color, más pesa. El 30 sale de que una
        // diferencia de ~0,2 en color ya deja al vecino casi sin voto.
        float w = exp(-dot(dc, dc) * 30.0);
        suma += profCruda(uv + off) * w;
        peso += w;
    }
    return suma / peso;
}
`

/** Un filtro con el mapa de profundidad como textura prestada (no suya). */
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

/** Engancha el mapa de este fotograma (o dice que no hay). */
function conMapa(f: ShaderFilter<string>, ctx: RenderContext) {
  const fuente = ctx.depth ?? Texture.WHITE.source
  if (f.resources.uDepth !== fuente) {
    f.resources.uDepth = fuente
    f.resources.uDepthSampler = fuente.style
  }
  f.set('uHasDepth', ctx.depth ? 1 : 0)
  // Los ajustes del mapa son de la CAPA, no del efecto: llegan por el contexto
  // y todos los efectos de profundidad de esa capa ven lo mismo.
  const a = ctx.depthAdjust
  f.set('uDFar', a?.far ?? 0)
  f.set('uDNear', a?.near ?? 1)
  f.set('uDInv', a?.invert ? 1 : 0)
  f.set('uDEdge', a?.edge ?? 0)
  // Un píxel del formato, en la coordenada del filtro: el radio del refinado va
  // en píxeles de la MESA, no de la vista previa, o cambiaría con el zoom.
  f.set('uDPxX', 1 / ctx.width)
  f.set('uDPxY', 1 / ctx.height)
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
  {
    /**
     * Luz de relieve: ilumina la foto COMO SI TUVIERA VOLUMEN.
     *
     * De la pendiente del mapa sale una normal (a dónde mira cada píxel) y con
     * ella se calcula una luz direccional. No es un truco de contraste: mover la
     * luz alrededor enseña el relieve, porque lo que cambia es de dónde viene.
     * Con la dirección modulada, el bombo hace girar la luz por la escena.
     *
     * El color de la capa se MULTIPLICA por la luz, así que respeta el alfa
     * premultiplicado y no hace falta tocarlo.
     *
     * «Dirección» es DE DÓNDE VIENE la luz: 0 es desde la derecha y 90 desde
     * arriba. Es el único efecto que invierte el eje Y (los demás siguen el de
     * la textura, hacia abajo), porque de una luz se habla siempre así.
     */
    type: 'depthLight',
    label: 'Luz de relieve',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [
      param('angle', 'Dirección', { min: 0, max: 360, step: 1, default: 45, amount: 60 }),
      param('height', 'Altura', { min: 0.05, max: 1, step: 0.01, default: 0.5, amount: 30 }),
      param('relief', 'Relieve', { min: 0, max: 60, step: 0.5, default: 20, amount: 40 }),
      param('strength', 'Intensidad', { min: 0, max: 2, step: 0.01, default: 1, amount: 40 }),
      param('ambient', 'Luz de ambiente', { min: 0, max: 1, step: 0.01, default: 0.45, amount: 20 }),
      colorParam('color', 'Color de la luz', 0xffffff),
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
    // La pendiente del mapa, en los dos ejes, con una muestra a cada lado: es
    // el gradiente central, que no desplaza el relieve medio píxel.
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
      // Y hacia arriba: 90° es la luz cenital, no la de abajo.
      s.set('uDirY', -Math.sin(a))
      s.set('uDirZ', Math.max(0.05, v.height))
      s.set('uRelief', v.relief)
      s.set('uStrength', v.strength)
      s.set('uAmbient', v.ambient)
      // Un píxel del formato, en la coordenada del filtro.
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
     * Ver la profundidad: enseña el MAPA en vez de la imagen, ya con los
     * ajustes de la capa puestos (blanco cerca, negro lejos).
     *
     * Es la herramienta para calibrar «Fondo» y «Primer plano» sin adivinar: se
     * enciende, se mueven los dos extremos hasta que el sujeto se separa del
     * fondo, y se apaga. Como es un efecto normal, también sirve de imagen: con
     * «Mapa de degradado» debajo, el mapa se convierte en una capa de color.
     */
    type: 'depthView',
    label: 'Ver la profundidad',
    category: 'Profundidad',
    kind: 'filter',
    needsDepth: true,
    params: [param('mix', 'Mezcla', { min: 0, max: 1, step: 0.01, default: 1, amount: 30 })],
    create: () =>
      depthShader(
        'depthView',
        `
uniform float uMix;

void main(void) {
    vec4 c = sampleAt(vTextureCoord);
    if (uHasDepth < 0.5) { finalColor = c; return; }
    float d = prof(vTextureCoord);
    // Premultiplicado: el gris también va multiplicado por el alfa del píxel.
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
