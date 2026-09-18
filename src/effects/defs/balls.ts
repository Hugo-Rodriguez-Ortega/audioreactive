import { makeShader, type ShaderFilter } from '../../engine/shader'
import { GlyphAtlas } from '../../engine/glyphAtlas'
import { bundledProjectFont, DEFAULT_BUNDLED_ID, fontGeneration } from '../../fonts'
import { fontParam, optionParam, param, textParam, type EffectDef } from '../types'

/**
 * Bolas — equivalente al «CC Ball Action» de After Effects.
 *
 * Parte el lienzo en una rejilla y sustituye cada celda por una ESFERA que toma
 * el color de la imagen que tiene debajo. Lo que lo separa de «Semitono» (que
 * ya existe y también hace puntos) son tres cosas: el relieve esférico, la
 * dispersión de la rejilla y que el tamaño puede depender del brillo.
 *
 * Con la forma en «Carácter», cada celda sella un carácter de una cadena en vez
 * de la esfera, con la fuente del proyecto que se elija. Las letras se dibujan
 * una vez en una tira (`GlyphAtlas`) y el shader las lee; todo lo demás —color
 * de la imagen, tamaño por brillo, dispersión, giro— funciona igual que con la
 * esfera. El relieve no: el sombreado de una esfera no significa nada sobre una
 * letra, y para darle volumen ya está el efecto «Relieve», que trabaja sobre
 * cualquier silueta.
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
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      // Primero, porque cambia qué significan los mandos de abajo. Esfera por
      // defecto: un proyecto guardado antes de que existiera el carácter sigue
      // viéndose exactamente igual.
      optionParam('shape', 'Forma', ['Esfera', 'Carácter'], 0),
      // Separación de la rejilla en píxeles de mesa: manda cuántas bolas hay.
      param('spacing', 'Separación', { min: 4, max: 160, step: 1, default: 28, amount: 40 }),
      // Cuánto de su celda ocupa cada bola. Por encima de 1 se tocan.
      param('size', 'Tamaño', { min: 0.05, max: 1.4, step: 0.01, default: 0.85, amount: 50 }),
      // 0 = todas iguales; 1 = el brillo del píxel manda el tamaño (lo oscuro
      // casi desaparece). Es el "cambian de tamaño según la imagen".
      param('byLuma', 'Tamaño por brillo', { min: 0, max: 1, step: 0.01, default: 0, amount: 60 }),
      // Sombreado esférico: 0 = discos planos, 1 = bolas con volumen. Solo con
      // la forma en «Esfera».
      param('relief', 'Relieve', { min: 0, max: 1, step: 0.01, default: 0.7, amount: 25 }),
      // Desorden de la rejilla. Cada celda se desplaza siempre lo mismo (la
      // aleatoriedad sale de su posición, no del reloj), así que no tiembla.
      param('scatter', 'Dispersión', { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('spin', 'Giro de rejilla', { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // Lo que sigue solo cuenta con la forma en «Carácter».
      textParam('chars', 'Caracteres', 'AUDIO'),
      fontParam('font', 'Fuente', bundledProjectFont(DEFAULT_BUNDLED_ID).id),
      // «En orden» lee la cadena de izquierda a derecha y de arriba abajo por la
      // rejilla; «Al azar» da a cada celda un carácter fijo, que no tiembla por
      // el mismo motivo que la dispersión.
      optionParam('order', 'Reparto', ['En orden', 'Al azar'], 0),
      // Mismo recorrido que el grosor de una capa de texto. Se puede modular:
      // con una fuente variable las letras engordan con el bombo. La tira se
      // redibuja de 10 en 10 (ver `quantizeWeight`), no en cada fotograma.
      param('weight', 'Grosor', { min: 1, max: 1000, step: 1, default: 400, amount: 30 }),
    ],
    create: () => {
      const glyphs = new GlyphAtlas()
      const filtro = makeShader({
        name: 'balls',
        uniforms: {
          uSpacing: 28,
          uSize: 0.85,
          uByLuma: 0,
          uRelief: 0.7,
          uScatter: 0,
          uSpin: 0,
          uAspect: 1,
          uShape: 0,
          uCount: 0,
          uGrid: 1,
          uOrder: 0,
        },
        textures: { uGlyphs: glyphs.source },
        // `textureLod` y `textureSize` (ver `sello`) solo existen en GLSL ES 3.00.
        es300: true,
        fragment: `
uniform sampler2D uGlyphs;
uniform float uSpacing;
uniform float uSize;
uniform float uByLuma;
uniform float uRelief;
uniform float uScatter;
uniform float uSpin;
uniform float uAspect;
uniform float uShape;
uniform float uCount;
uniform float uGrid;
uniform float uOrder;

/*
  Un carácter sellado en la celda. Recibe lo mismo que ya ha calculado la
  esfera (posición dentro de la celda, radio y color) para que las dos formas
  respondan igual a la dispersión, al giro y al tamaño por brillo.
*/
vec4 sello(vec2 dentro, vec2 celda, float radio, float paso, vec4 color) {
    if (uCount < 0.5 || radio <= 0.0) return vec4(0.0);

    // La caja del carácter es el cuadrado que envuelve a la bola.
    vec2 g = dentro / (2.0 * radio) + 0.5;
    if (g.x < 0.0 || g.y < 0.0 || g.x > 1.0 || g.y > 1.0) return vec4(0.0);

    // Qué carácter le toca. En orden: la posición de lectura de la celda (fila
    // por columnas de la rejilla, más la columna). Se redondea antes del módulo:
    // un flotante que debería ser 3 y vale 2.9999 elegiría otra letra.
    float indice;
    if (uOrder > 0.5) {
        indice = floor(hash21(celda + 71.3) * uCount);
    } else {
        float columnas = ceil(uAspect / paso);
        indice = mod(floor(celda.y * columnas + celda.x + 0.5), uCount);
    }
    indice = floor(indice + 0.5);
    if (indice >= uCount) indice = 0.0;

    vec2 hueco = vec2(floor(mod(indice, uGrid) + 0.5), floor(indice / uGrid));
    vec2 uv = (hueco + g) / uGrid;

    // El nivel de mipmap se calcula a mano en vez de dejar que lo deduzca la
    // GPU: entre dos celdas vecinas la coordenada salta de hueco, la derivada
    // automática se dispara y el borde de la letra se leería con el nivel
    // equivocado. Un píxel de mesa vale 1/alto, y la caja del carácter mide
    // 2·radio celdas; multiplicado por el lado de la tira, texels por píxel.
    float d = (1.0 / uOutputTexture.y) / paso / (2.0 * radio) / uGrid;
    float lado = float(textureSize(uGlyphs, 0).x);
    float nivel = max(0.0, log2(max(d * lado, 0.000001)));
    float piso = floor(nivel);
    // Dos niveles y la mezcla entre ellos: el sampler solo filtra DENTRO de un
    // nivel (ver GlyphAtlas), y sin esto una letra que crece con el bombo
    // saltaría de nitidez en cada cambio de nivel.
    float tinta = mix(
        textureLod(uGlyphs, uv, piso).a,
        textureLod(uGlyphs, uv, piso + 1.0).a,
        nivel - piso);

    vec3 rgb = color.a > 0.0 ? color.rgb / color.a : color.rgb;
    float a = color.a * tinta;
    return vec4(rgb * a, a);
}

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

    if (uShape > 0.5) {
        finalColor = sello(dentro, celda, radio, paso, color);
        return;
    }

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
      })
      // La tira cuelga del filtro: `apply` la recibe por ahí para poder
      // redibujarla cuando cambian los caracteres, la fuente o el grosor.
      ;(filtro as ShaderFilter & { glyphs?: GlyphAtlas }).glyphs = glyphs
      return filtro
    },
    apply: (f, v, ctx, statics) => {
      const s = f as ShaderFilter & { glyphs?: GlyphAtlas }
      s.set('uSpacing', v.spacing)
      s.set('uSize', v.size)
      s.set('uByLuma', v.byLuma)
      s.set('uRelief', v.relief)
      s.set('uScatter', v.scatter)
      s.set('uSpin', v.spin)
      s.set('uAspect', ctx.width / Math.max(1, ctx.height))

      const caracter = Math.round(v.shape) === 1
      s.set('uShape', caracter ? 1 : 0)
      // Con la esfera no se toca la tira: ni se mide ni se dibuja texto.
      if (!caracter || !s.glyphs) return
      s.glyphs.sync(statics.text('chars'), statics.text('font'), v.weight, fontGeneration())
      s.set('uCount', s.glyphs.count)
      s.set('uGrid', s.glyphs.grid)
      s.set('uOrder', Math.round(v.order) === 1 ? 1 : 0)
    },
  },
]
