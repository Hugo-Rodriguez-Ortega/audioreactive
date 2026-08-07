import { makeShader, type ShaderFilter } from '../../engine/shader'
import { param, type EffectDef } from '../types'

/**
 * Bolas — equivalente al «CC Ball Action» de After Effects.
 *
 * Parte el lienzo en una rejilla y sustituye cada celda por una ESFERA que toma
 * el color de la imagen que tiene debajo. Lo que lo separa de «Semitono» (que
 * ya existe y también hace puntos) son tres cosas: el relieve esférico, la
 * dispersión de la rejilla y que el tamaño puede depender del brillo.
 *
 * QUÉ NO HACE, para no venderlo de más: el CC Ball original puede voltear la
 * rejilla en 3D (sus mandos *Rotation Axis* y *Rotation*), con unas bolas
 * tapando a otras. Eso es geometría de verdad — cada bola es una esfera en el
 * espacio — y no cabe en un shader de una pasada, que solo puede decidir el
 * color de cada píxel mirando la textura de entrada. Aquí la rejilla gira en el
 * plano y el relieve es un sombreado fingido a partir de una normal esférica.
 */
export const BALL_EFFECTS: EffectDef[] = [
  {
    type: 'balls',
    label: 'Bolas',
    category: 'Estilo',
    kind: 'filter',
    params: [
      // Separación de la rejilla en píxeles de mesa: manda cuántas bolas hay.
      param('spacing', 'Separación', { min: 4, max: 160, step: 1, default: 28, amount: 40 }),
      // Cuánto de su celda ocupa cada bola. Por encima de 1 se tocan.
      param('size', 'Tamaño', { min: 0.05, max: 1.4, step: 0.01, default: 0.85, amount: 50 }),
      // 0 = todas iguales; 1 = el brillo del píxel manda el tamaño (lo oscuro
      // casi desaparece). Es el "cambian de tamaño según la imagen".
      param('byLuma', 'Tamaño por brillo', { min: 0, max: 1, step: 0.01, default: 0, amount: 60 }),
      // Sombreado esférico: 0 = discos planos, 1 = bolas con volumen.
      param('relief', 'Relieve', { min: 0, max: 1, step: 0.01, default: 0.7, amount: 25 }),
      // Desorden de la rejilla. Cada celda se desplaza siempre lo mismo (la
      // aleatoriedad sale de su posición, no del reloj), así que no tiembla.
      param('scatter', 'Dispersión', { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('spin', 'Giro de rejilla', { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
    ],
    create: () =>
      makeShader({
        name: 'balls',
        uniforms: {
          uSpacing: 28,
          uSize: 0.85,
          uByLuma: 0,
          uRelief: 0.7,
          uScatter: 0,
          uSpin: 0,
          uAspect: 1,
        },
        fragment: `
uniform float uSpacing;
uniform float uSize;
uniform float uByLuma;
uniform float uRelief;
uniform float uScatter;
uniform float uSpin;
uniform float uAspect;

void main(void) {
    // Se trabaja en coordenadas de MESA y en unidades cuadradas: si se usara
    // la coordenada de textura tal cual, las bolas saldrían ovaladas en
    // cualquier formato que no fuese cuadrado.
    vec2 mesa = uvToCanvas(vTextureCoord);
    vec2 cuadrado = vec2(mesa.x * uAspect, mesa.y);

    // Rejilla girada alrededor del centro.
    vec2 centro = vec2(0.5 * uAspect, 0.5);
    vec2 girado = rotate2d(cuadrado - centro, radians(uSpin)) + centro;

    float paso = max(0.002, uSpacing / 1000.0);
    vec2 celda = floor(girado / paso);
    vec2 dentro = fract(girado / paso) - 0.5;

    // Desorden estable: depende SOLO de qué celda es, así que no hierve.
    vec2 empuje = vec2(hash21(celda), hash21(celda + 37.7)) - 0.5;
    dentro -= empuje * uScatter;

    // El color de la bola es el de su celda, no el del píxel: por eso se lee
    // en el CENTRO de la celda y no donde estemos pintando.
    vec2 centroCelda = (celda + 0.5 + empuje * uScatter) * paso;
    vec2 desgirado = rotate2d(centroCelda - centro, radians(-uSpin)) + centro;
    vec2 lectura = vec2(desgirado.x / uAspect, desgirado.y);
    vec4 color = sampleAt(canvasToUv(lectura));

    // Radio: fijo, o mandado por el brillo de la celda.
    float brillo = lumaOf(color);
    float radio = 0.5 * uSize * mix(1.0, brillo, uByLuma);

    float d = length(dentro);
    if (d > radio || radio <= 0.0) {
        finalColor = vec4(0.0);
        return;
    }

    // Borde suavizado de un pixel. Se calcula a mano y no con fwidth(), que no
    // esta disponible en este perfil de GLSL. Un pixel de mesa vale 1/alto, y
    // la coordenada local va en unidades de celda, asi que hay que dividir.
    float px = max(0.0015, (1.0 / uOutputTexture.y) / paso);
    float dentroBola = 1.0 - smoothstep(radio - px, radio, d);

    // Relieve: se reconstruye la normal de una esfera a partir de la distancia
    // al centro y se ilumina desde arriba-izquierda. Es lo que hace que parezca
    // una bola y no un disco.
    float z = sqrt(max(0.0, 1.0 - pow(d / max(radio, 0.0001), 2.0)));
    vec3 normal = normalize(vec3(dentro / max(radio, 0.0001), z));
    vec3 luz = normalize(vec3(-0.4, -0.5, 0.75));
    float difusa = clamp(dot(normal, luz), 0.0, 1.0);
    float brilloEspecular = pow(difusa, 24.0);
    float sombreado = mix(1.0, 0.35 + 0.85 * difusa, uRelief);

    vec3 rgb = color.a > 0.0 ? color.rgb / color.a : color.rgb;
    rgb = rgb * sombreado + brilloEspecular * uRelief * 0.5;

    float a = color.a * dentroBola;
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * a, a);
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      s.set('uSpacing', v.spacing)
      s.set('uSize', v.size)
      s.set('uByLuma', v.byLuma)
      s.set('uRelief', v.relief)
      s.set('uScatter', v.scatter)
      s.set('uSpin', v.spin)
      s.set('uAspect', ctx.width / Math.max(1, ctx.height))
    },
  },
]
