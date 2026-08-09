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
    label: 'Brillo',
    category: 'Color',
    kind: 'filter',
    params: [param('brightness', 'Brillo', { min: 0, max: 3, step: 0.01, default: 1 })],
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).brightness = v.brightness
    },
  },
  {
    type: 'contrast',
    label: 'Contraste',
    category: 'Color',
    kind: 'filter',
    params: [param('contrast', 'Contraste', { min: 0, max: 3, step: 0.01, default: 1 })],
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).contrast = v.contrast
    },
  },
  {
    type: 'saturation',
    label: 'Saturación',
    category: 'Color',
    kind: 'filter',
    params: [param('saturation', 'Saturación', { min: 0, max: 3, step: 0.01, default: 1 })],
    create: () => new AdjustmentFilter(),
    apply: (f, v) => {
      ;(f as AdjustmentFilter).saturation = v.saturation
    },
  },
  {
    /**
     * Blanco o negro puro según el brillo pase o no del corte — con NIVELES de
     * entrada delante, que son los que deciden qué brillo cuenta como qué.
     *
     * El corte solo, sobre una imagen con poco contraste, es un mando nervioso:
     * todo el dibujo vive en dos céntimos del deslizador. Los niveles (negro,
     * blanco y gamma, como los de Photoshop) estiran antes el histograma, así
     * que el corte trabaja sobre toda su carrera y la silueta se AFINA en vez
     * de perseguirse. Y la «Suavidad» abre la rampa entre negro y blanco: a 0
     * es un umbral de verdad; abierta, un blanco y negro de contraste brutal
     * con el borde fundido.
     *
     * La gracia de la cadena: lo que está POR ENCIMA de esta tarjeta se aplica
     * DESPUÉS (ver el orden de los efectos), así que un contorno, un duplicar o
     * un glitch encima trabajan sobre esta silueta en blanco y negro, no sobre
     * la imagen original. Es la manera de construir el look "threshold + efecto".
     *
     * Los mandos nuevos entran con su valor NEUTRO (negro 0, blanco 1, gamma 1,
     * suavidad 0.02 — el valor que antes iba cosido en el shader): un proyecto
     * guardado con el umbral viejo se ve exactamente igual, sin migración.
     */
    type: 'threshold',
    label: 'Umbral',
    category: 'Color',
    kind: 'filter',
    params: [
      param('cut', 'Corte', { min: 0, max: 1, step: 0.01, default: 0.5 }),
      param('softness', 'Suavidad', { min: 0, max: 0.5, step: 0.005, default: 0.02, amount: 30 }),
      param('black', 'Negro', { min: 0, max: 1, step: 0.01, default: 0, amount: 25 }),
      param('white', 'Blanco', { min: 0, max: 1, step: 0.01, default: 1, amount: 25 }),
      param('gamma', 'Gamma', { min: 0.2, max: 3, step: 0.01, default: 1, amount: 25 }),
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
    // Niveles de entrada: reescalan el brillo para que uBlack caiga en 0 y
    // uWhite en 1, y la gamma dobla los medios. El divisor nunca baja de un
    // mínimo: si la modulación cruza el blanco por debajo del negro, esto
    // degenera en un corte seco en vez de dividir por cero.
    l = clamp((l - uBlack) / max(uWhite - uBlack, 1e-3), 0.0, 1.0);
    // pow(l, 1.0) no tiene por qué devolver l EXACTO en todos los drivers; con
    // la gamma neutra se salta, para que un proyecto viejo no cambie ni un bit.
    if (abs(uExp - 1.0) > 1e-4) l = pow(l, uExp);
    // El mínimo de suavidad evita el smoothstep con los dos bordes iguales,
    // que en GLSL es comportamiento indefinido.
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
      // La gamma se invierte aquí (el shader eleva a 1/gamma, como Photoshop:
      // subirla aclara los medios) y se acota lejos de cero.
      s.set('uExp', 1 / Math.max(0.05, v.gamma))
    },
  },
  {
    /**
     * Negativo fotográfico.
     *
     * Va con una CANTIDAD en vez de ser un interruptor a propósito: encendido y
     * apagado sirve de poco, pero cruzar de la imagen al negativo con el bombo
     * es de los golpes visuales más contundentes que hay. Con la cantidad al
     * 100 % y sensibilidad 0 se queda como el «Invertir» de toda la vida.
     */
    type: 'invert',
    label: 'Invertir',
    category: 'Color',
    kind: 'filter',
    params: [
      param('amount', 'Cantidad', { min: 0, max: 1, step: 0.01, default: 1, amount: 80 }),
      // 0 = negativo completo (el color también se invierte: el rojo se vuelve
      // cian). 1 = solo se le da la vuelta al BRILLO y el tono se queda, que da
      // un negativo más raro y a menudo más bonito.
      param('keepHue', 'Conservar color', { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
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
    // Des-premultiplicar antes de invertir: si no, los píxeles medio
    // transparentes se invierten respecto a un blanco que no es el suyo.
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;

    // Negativo completo.
    vec3 negativo = 1.0 - rgb;

    // Negativo SOLO de brillo: se reescala el color para que su luminancia
    // pase a ser la contraria, conservando la proporción entre canales (y por
    // tanto el tono). El epsilon evita dividir por cero en los negros.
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
    label: 'Quitar blancos',
    category: 'Color',
    kind: 'filter',
    params: [param('amount', 'Cuánto quita', { min: 0, max: 1, step: 0.01, default: 0 })],
    create: () => lumaKey(0),
    apply: (f, v) => applyLumaKey(f, v.amount),
  },
  {
    type: 'keyBlack',
    label: 'Quitar negros',
    category: 'Color',
    kind: 'filter',
    params: [param('amount', 'Cuánto quita', { min: 0, max: 1, step: 0.01, default: 0 })],
    create: () => lumaKey(1),
    apply: (f, v) => applyLumaKey(f, v.amount),
  },
  {
    /**
     * Rellena la capa de un color plano RESPETANDO SU SILUETA.
     *
     * Pinta solo donde hay información: un PNG recortado se rellena por dentro
     * y su transparencia sigue siendo transparente. Y como es un eslabón más de
     * la cadena, lo que cuenta como "silueta" es lo que le llega — si por
     * DEBAJO (que es lo que se aplica ANTES; ver el orden de la cadena) hay un
     * «Quitar blancos» o un «Quitar negros», el relleno respeta el recorte que
     * acaban de hacer. Es la forma de teñir un vídeo sin canal alfa: primero se
     * recorta por brillo, luego se rellena.
     *
     * Los bordes suaves se conservan: el alfa no se toca en ningún momento, así
     * que un antialias sigue siendo un antialias en vez de un escalón.
     */
    type: 'fill',
    label: 'Relleno',
    category: 'Color',
    kind: 'filter',
    params: [
      colorParam('color', 'Color', 0xff2d55),
      // Con la mezcla a medias se tiñe en vez de tapar: el color pesa, pero el
      // detalle de la imagen se sigue leyendo por debajo. Es el mando que se
      // mueve con el audio, ya que el color no se modula.
      param('mix', 'Mezcla', { min: 0, max: 1, step: 0.01, default: 1, amount: 60 }),
      // 0 = color plano. Subiéndolo, el relleno conserva las luces y sombras
      // del original: un teñido con cuerpo, no una mancha.
      param('shading', 'Conservar sombras', {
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
    // El alfa manda y NO se toca: es lo que hace que solo se rellene la parte
    // con información. Donde el alfa es 0 el resultado sigue siendo 0.
    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : c.rgb;

    // "Conservar sombras" multiplica el color plano por el brillo del píxel,
    // reescalado para que un gris medio no oscurezca el tinte a la mitad.
    float luz = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 plano = vec3(uR, uG, uB);
    vec3 tinte = mix(plano, plano * (0.5 + luz), uShading);

    vec3 salida = mix(rgb, clamp(tinte, 0.0, 1.0), uMix);
    // De vuelta a premultiplicado, que es como trabaja PixiJS.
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
   * Mapa de degradado: el duotono de Photoshop.
   *
   * Cada píxel se sustituye por el color que le toca en una rampa SEGÚN SU
   * BRILLO — los oscuros toman el color de la izquierda, los claros el de la
   * derecha. No tiene nada que ver con pintar un degradado encima: el degradado
   * no se dibuja, se usa como diccionario.
   *
   * (`ColorGradientFilter`, que está instalado, hace justamente lo otro: pinta
   * un degradado posicional sobre la imagen. Por eso hubo que escribir este.)
   *
   * Es el primer efecto con un mando que NO es un número, y el que estrena la
   * 2.10. La rampa no se modula —qué significa que un color siga al bombo no
   * tiene buena respuesta—, pero los tres mandos que la rodean sí, y son los
   * que le dan el movimiento: con la mezcla al compás el color entra y sale, y
   * con el desplazamiento en el bombo la paleta entera barre en cada golpe.
   */
  {
    type: 'gradientMap',
    label: 'Mapa de degradado',
    category: 'Color',
    kind: 'filter',
    params: [
      rampParam('gradient', 'Degradado', [
        // Un duotono con carácter en vez de blanco y negro: si el valor por
        // defecto fuera la escala de grises, añadir el efecto no se notaría y
        // parecería que no hace nada.
        { at: 0, color: 0x1b1b3a },
        { at: 0.5, color: 0xd6336c },
        { at: 1, color: 0xffd166 },
      ]),
      param('mix', 'Mezcla', { min: 0, max: 1, step: 0.01, default: 1, amount: 60 }),
      // Desplaza QUÉ trozo de la rampa se usa. Con el bombo, la paleta entera
      // barre en cada golpe sin que cambien los colores.
      param('offset', 'Desplazar', { min: -1, max: 1, step: 0.01, default: 0, amount: 40 }),
      // Estira el brillo ANTES de mapear. Una imagen de poco contraste usa un
      // trocito de la rampa y el degradado se desperdicia; esto lo reparte.
      param('contrast', 'Contraste', { min: 0, max: 3, step: 0.01, default: 1, amount: 25 }),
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
    // El alfa NO se toca: mapear el color no puede recortar ni rellenar la
    // silueta. Donde no hay nada, sigue sin haber nada.
    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : c.rgb;

    float luz = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    // El contraste pivota sobre el gris medio: así subirlo abre el rango hacia
    // los dos lados en vez de aclarar u oscurecer la imagen entera.
    luz = clamp((luz - 0.5) * uContrast + 0.5 + uOffset, 0.0, 1.0);

    // Una sola lectura, y el hardware interpola entre escalones. La coordenada
    // vertical es 0.5 (el centro del único texel de alto): con 0.0 se muestrea
    // el BORDE y el filtrado lineal mete medio texel de fuera.
    vec3 mapeado = texture(uRamp, vec2(luz, 0.5)).rgb;

    vec3 salida = mix(rgb, mapeado, uMix);
    finalColor = vec4(salida * a, a);
}`,
      })
      // La tabla cuelga del filtro: `apply` la recibe por ahí para poder
      // resincronizarla cuando cambian las paradas.
      ;(filtro as ShaderFilter & { lut?: RampLut }).lut = lut
      return filtro
    },
    apply: (f, v, _ctx, statics) => {
      const s = f as ShaderFilter & { lut?: RampLut }
      // Solo redibuja si las paradas han cambiado de verdad (ver `RampLut`).
      s.lut?.sync(statics.ramp('gradient'))
      s.set('uMix', v.mix)
      s.set('uOffset', v.offset)
      s.set('uContrast', v.contrast)
    },
  },

  /**
   * Tono, saturación y luminosidad — el HSL de toda la vida.
   *
   * El mando que justifica el efecto es el TONO: gira la rueda de color entera
   * conservando la relación entre los colores de la imagen, así que con un LFO
   * lento la paleta viaja sin que nada se despinte. No había forma de hacer eso
   * hasta ahora — «Saturación» y «Brillo» van sobre el mismo `AdjustmentFilter`
   * pero ninguno toca el tono.
   *
   * Va en GRADOS (−180..180), que es lo que el filtro pide y además lo que se
   * lee solo: una vuelta entera en radianes hay que explicarla.
   */
  {
    type: 'hsl',
    label: 'Tono y color',
    category: 'Color',
    kind: 'filter',
    params: [
      param('hue', 'Tono', { min: -180, max: 180, step: 1, default: 0, amount: 70 }),
      param('saturation', 'Saturación', { min: -1, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('lightness', 'Luminosidad', { min: -1, max: 1, step: 0.01, default: 0, amount: 30 }),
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
   * Reemplazar un color por otro.
   *
   * Es la tercera cosa que el mapa de degradado dejaba a tiro (con el tinte y
   * el duotono) y la más quirúrgica de las tres: en vez de remapear la imagen
   * entera, cambia UN color y deja el resto como está.
   *
   * La «Tolerancia» es el mando de verdad: a 0 solo caza el color exacto —o sea
   * casi nada, porque una foto no tiene dos píxeles iguales— y subiéndola se va
   * comiendo a los vecinos. Es también el que merece la pena modular: con el
   * bombo, el color se derrama por la imagen y vuelve.
   */
  {
    type: 'colorReplace',
    label: 'Reemplazar color',
    category: 'Color',
    kind: 'filter',
    params: [
      colorParam('from', 'De este color', 0xff0000),
      colorParam('to', 'A este', 0x00ffff),
      param('tolerance', 'Tolerancia', { min: 0, max: 1, step: 0.01, default: 0.25, amount: 60 }),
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

/** Suavidad del borde del recorte por brillo. */
const KEY_SOFTNESS = 0.06

/**
 * Borra por brillo: deja transparente lo claro (`invert = 0`) o lo oscuro
 * (`invert = 1`). Es el "quitar el blanco de la imagen" de toda la vida.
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
    // keep = 1 conserva el píxel; 0 lo borra del todo.
    float keep = 1.0 - smoothstep(uCut - uSoftness, uCut + uSoftness, key);
    finalColor = c * keep;
}`,
  })
}

/**
 * Cuánto se come, de 0 (nada) a 1 (todo).
 *
 * El corte real se remapea a [-s, 1+s] porque el `smoothstep` del borde se
 * extiende media anchura a cada lado: con el corte crudo en 1, un blanco puro
 * caía justo en mitad de la rampa y ya se borraba a medias. Con el margen, el 0
 * no toca NADA y el 1 se lo lleva todo.
 */
function applyLumaKey(f: unknown, amount: number) {
  const s = KEY_SOFTNESS
  ;(f as ShaderFilter).set('uCut', (1 - amount) * (1 + 2 * s) - s)
}
