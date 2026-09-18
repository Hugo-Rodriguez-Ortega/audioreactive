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
    label: 'Ojo de pez',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      // Negativo hunde la imagen (cóncavo); positivo la abomba (ojo de pez).
      param('strength', 'Curvatura', { min: -1, max: 1, step: 0.01, default: 0.4 }),
      param('radius', 'Radio', { min: 5, max: 100, step: 1, default: 60, amount: 30 }),
    ],
    create: () => new BulgePinchFilter(),
    apply: (f, v, ctx) => {
      const lens = f as BulgePinchFilter
      lens.strength = v.strength
      // El radio va en % del lado corto: así el efecto se ve igual en 16:9 que
      // en 9:16, en vez de depender de los píxeles del formato.
      lens.radius = (Math.min(ctx.width, ctx.height) * v.radius) / 100
      // OJO: este filtro quiere el centro NORMALIZADO (0..1), no en píxeles —
      // al revés que Retorcer o Zoom borroso. Pasarlo en píxeles lo mandaba
      // fuera del lienzo y la deformación no se veía.
      lens.center = { x: 0.5, y: 0.5 }
    },
  },
  {
    type: 'radialBlur',
    label: 'Desenfoque de giro',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('angle', 'Ángulo', { min: 0, max: 60, step: 0.5, default: 0, amount: 50 }),
      // Hasta dónde llega el giro, en % del lado corto. 100 = todo el lienzo.
      param('radius', 'Alcance', { min: 5, max: 100, step: 1, default: 100, amount: 30 }),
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
     * Aberración cromática RADIAL: los canales se separan abriéndose desde el
     * centro, que es lo que hace de verdad una lente barata.
     *
     * No es lo mismo que «Separación RGB», que desplaza los tres canales en
     * línea recta: aquel es el look de glitch digital, éste el de óptica.
     */
    type: 'chromatic',
    label: 'Aberración cromática',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('amount', 'Cantidad', { min: 0, max: 8, step: 0.05, default: 1, amount: 60 }),
      // Con qué rapidez crece hacia los bordes: 1 = lineal, 2 = solo esquinas.
      param('falloff', 'Caída', { min: 0.5, max: 4, step: 0.05, default: 2, amount: 20 }),
    ],
    create: () =>
      makeShader({
        name: 'chromatic',
        uniforms: { uAmount: 1, uFalloff: 2 },
        fragment: `
uniform float uAmount;
uniform float uFalloff;

void main(void) {
    // En coordenadas de MESA, para que el centro sea el centro del lienzo y no
    // el de un trozo cualquiera de la textura del pool.
    vec2 p = uvToCanvas(vTextureCoord);
    vec2 desdeCentro = p - 0.5;
    // La separación crece hacia los bordes: en el centro no hay aberración,
    // igual que en una lente real.
    float caida = pow(clamp(length(desdeCentro) * 2.0, 0.0, 1.0), uFalloff);
    vec2 empuje = desdeCentro * caida * uAmount * 0.02;

    // Rojo hacia dentro, azul hacia fuera; el verde se queda de referencia.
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
     * Rejilla de cristal: una cuadrícula de paneles biselados por delante de la
     * capa, con la imagen REFRACTADA dentro de cada uno.
     *
     * Cómo funciona, que es lo que hace que se vea a cristal y no a cuadrícula
     * dibujada encima: para cada píxel se calcula en qué celda cae y con qué
     * inclinación tiene ahí la superficie del panel (plana en el centro,
     * inclinada en el bisel de los bordes). Esa inclinación hace tres cosas a
     * la vez, igual que un vidrio real:
     *
     *  1. desvía de dónde se lee el píxel (refracción), y además cada panel
     *     hace de lupa alrededor de su propio centro (de ahí que el trozo de
     *     imagen de cada celda salga desplazado e independiente del vecino);
     *  2. separa los canales de color SOLO donde está inclinada, así que la
     *     aberración cromática se concentra en los cantos y no ensucia el
     *     centro de la celda;
     *  3. recibe la luz de una fuente fija arriba-izquierda, lo que da el canto
     *     claro y el canto oscuro que separan un panel del de al lado.
     *
     * Todo es de UNA pasada y en espacio de pantalla: no hay geometría, ni
     * mapa de desplazamiento que cargar, ni segundo muestreo del fondo. El
     * "fondo" que se ve a través del cristal es la propia capa — si lo que se
     * quiere es un vídeo detrás de la rejilla, la rejilla va sobre la capa de
     * ese vídeo (o sobre el grupo que lo contenga, y entonces refracta la
     * mezcla entera).
     */
    type: 'glassGrid',
    label: 'Rejilla de cristal',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('columns', 'Columnas', { min: 1, max: 24, step: 1, default: 6, amount: 25 }),
      param('rows', 'Filas', { min: 1, max: 24, step: 1, default: 4, amount: 25 }),
      param('refraction', 'Refracción', { min: 0, max: 2, step: 0.01, default: 0.6 }),
      // Cuánto aumenta cada panel lo que tiene detrás. 1 = no aumenta.
      param('magnify', 'Aumento', { min: 0.5, max: 2, step: 0.01, default: 1.15, amount: 30 }),
      // Qué parte de la celda ocupa el canto inclinado, de borde a centro.
      param('bevel', 'Bisel', { min: 0.02, max: 0.6, step: 0.01, default: 0.18, amount: 20 }),
      param('highlight', 'Brillo del canto', { min: 0, max: 2, step: 0.01, default: 0.7 }),
      param('dispersion', 'Aberración', { min: 0, max: 4, step: 0.05, default: 1, amount: 30 }),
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
    // En coordenadas de MESA: la rejilla tiene que estar clavada al lienzo, no
    // al trozo de textura del pool que le haya tocado a este filtro.
    vec2 p = uvToCanvas(vTextureCoord);
    vec2 celdas = vec2(max(1.0, floor(uCols)), max(1.0, floor(uRows)));

    vec2 rejilla = p * celdas;
    vec2 id = floor(rejilla);
    // -1..1 desde el centro de SU celda: así el bisel se mide igual en las
    // cuatro esquinas sin casos especiales.
    vec2 dentro = fract(rejilla) * 2.0 - 1.0;

    // Inclinación de la superficie del panel. Plana en el centro (0) y
    // creciendo hacia el canto: es la "normal" del cristal, aplanada a 2D.
    float b = clamp(uBevel, 0.001, 0.9);
    vec2 pendiente = vec2(
        smoothstep(1.0 - b, 1.0, abs(dentro.x)) * sign(dentro.x),
        smoothstep(1.0 - b, 1.0, abs(dentro.y)) * sign(dentro.y)
    );
    float canto = max(abs(pendiente.x), abs(pendiente.y));

    // Cada panel hace de lupa alrededor de su propio centro. Esto es lo que
    // hace que el trozo de imagen de cada celda vaya por libre.
    vec2 centro = (id + 0.5) / celdas;
    vec2 leido = centro + (p - centro) / max(0.05, uMagnify);

    // Refracción: donde la superficie está inclinada, la luz se desvía. El
    // desvío se mide en fracción de CELDA, así que la rejilla se comporta
    // igual con 3 columnas que con 20, y en 16:9 igual que en 9:16.
    leido -= pendiente * uRefraction * 0.35 / celdas;

    // Aberración cromática SOLO en el canto: se multiplica por "canto", que
    // vale 0 en el centro del panel. Los canales se separan a lo largo de la
    // propia inclinación, que es la dirección en la que refracta el vidrio.
    vec2 dispersion = pendiente * uDispersion * 0.004 * canto;
    float r = sampleAt(canvasToUv(leido + dispersion)).r;
    vec4  g = sampleAt(canvasToUv(leido));
    float azul = sampleAt(canvasToUv(leido - dispersion)).b;
    vec4 color = vec4(r, g.g, azul, g.a);

    // Luz fija arriba-izquierda. El canto que mira a la luz se aclara y el de
    // enfrente se apaga: sin esto la rejilla se lee como un mosaico plano.
    vec2 luz = normalize(vec2(-0.55, -0.83));
    float lambert = dot(pendiente, luz) * canto;
    color.rgb += lambert * uHighlight * 0.6 * color.a;
    // Filo claro en la arista misma, que es lo que separa un panel del vecino.
    color.rgb += pow(canto, 6.0) * uHighlight * 0.25 * color.a;

    // Premultiplicado: el color nunca puede pasarse de su propio alfa.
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
