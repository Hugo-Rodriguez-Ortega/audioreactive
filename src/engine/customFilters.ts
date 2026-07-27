import { Filter, GlProgram, type TextureSource } from 'pixi.js'

/**
 * Filtros propios: los que PixiJS y pixi-filters no traen.
 *
 * Van solo en GLSL (WebGL 2), que es lo que pide el renderizador con
 * `preference: 'webgl'`. Si algún día se pasa a WebGPU habría que añadir la
 * versión WGSL de cada uno.
 *
 * Detalle que se paga caro si se olvida: PixiJS trabaja con color
 * PREMULTIPLICADO por alfa. Para leer el brillo real de un píxel hay que
 * dividir entre alfa antes, y volver a multiplicar al escribir.
 */

const VERTEX = `
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition( void )
{
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0*uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord( void )
{
    return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void)
{
    gl_Position = filterVertexPosition();
    vTextureCoord = filterTextureCoord();
}
`

/**
 * Cabecera común: brillo percibido de un píxel ya des-premultiplicado.
 *
 * `precision` es obligatoria en GLSL ES 3.00 para los fragment shaders; sin
 * ella el programa no compila y PixiJS solo dice "Could not initialize shader".
 */
const LUMA = `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;

float lumaOf(vec4 c) {
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    return dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}
`

/** Blanco o negro puro según el brillo pase o no del umbral. */
export class ThresholdFilter extends Filter {
  constructor() {
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        fragment: `${LUMA}
uniform float uThreshold;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // Un pelín de suavizado en el borde para que no salga dentado.
    float v = smoothstep(uThreshold - 0.02, uThreshold + 0.02, lumaOf(c));
    finalColor = vec4(vec3(v) * c.a, c.a);
}`,
        name: 'threshold-filter',
      }),
      resources: {
        thresholdUniforms: {
          uThreshold: { value: 0.5, type: 'f32' },
        },
      },
    })
  }

  set threshold(value: number) {
    this.resources.thresholdUniforms.uniforms.uThreshold = value
  }
}

/**
 * Borra por brillo: deja transparente lo claro (`invert = 0`) o lo oscuro
 * (`invert = 1`). Es el "quitar el blanco de la imagen" de toda la vida.
 */
export class LumaKeyFilter extends Filter {
  constructor(invert: boolean) {
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        fragment: `${LUMA}
uniform float uThreshold;
uniform float uSoftness;
uniform float uInvert;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    float luma = lumaOf(c);
    float key = mix(luma, 1.0 - luma, uInvert);
    // keep = 1 conserva el píxel; 0 lo borra del todo.
    float keep = 1.0 - smoothstep(uThreshold - uSoftness, uThreshold + uSoftness, key);
    finalColor = c * keep;
}`,
        name: 'luma-key-filter',
      }),
      resources: {
        lumaKeyUniforms: {
          uThreshold: { value: 0.9, type: 'f32' },
          uSoftness: { value: 0.06, type: 'f32' },
          uInvert: { value: invert ? 1 : 0, type: 'f32' },
        },
      },
    })
  }

  /**
   * Cuánto se come, de 0 (nada) a 1 (todo).
   *
   * El corte real se remapea a [-s, 1+s] porque el `smoothstep` del borde se
   * extiende media anchura a cada lado: con el corte crudo en 1, un blanco puro
   * caía justo en mitad de la rampa y ya se borraba a medias. Con el margen,
   * el 0 no toca NADA y el 1 se lo lleva todo.
   */
  set keyAmount(value: number) {
    const s = this.resources.lumaKeyUniforms.uniforms.uSoftness as number
    this.resources.lumaKeyUniforms.uniforms.uThreshold = (1 - value) * (1 + 2 * s) - s
  }
}

/** Sobel: deja los trazados (bordes) en blanco sobre negro. */
export class EdgesFilter extends Filter {
  constructor() {
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        fragment: `${LUMA}
uniform vec4 uInputSize;
uniform float uStrength;

float lumaAt(vec2 uv) { return lumaOf(texture(uTexture, uv)); }

void main(void) {
    vec2 px = uInputSize.zw;
    float tl = lumaAt(vTextureCoord + vec2(-px.x, -px.y));
    float t  = lumaAt(vTextureCoord + vec2( 0.0,  -px.y));
    float tr = lumaAt(vTextureCoord + vec2( px.x, -px.y));
    float l  = lumaAt(vTextureCoord + vec2(-px.x,  0.0));
    float r  = lumaAt(vTextureCoord + vec2( px.x,  0.0));
    float bl = lumaAt(vTextureCoord + vec2(-px.x,  px.y));
    float b  = lumaAt(vTextureCoord + vec2( 0.0,   px.y));
    float br = lumaAt(vTextureCoord + vec2( px.x,  px.y));

    float gx = (tl + 2.0 * l + bl) - (tr + 2.0 * r + br);
    float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
    float g = clamp(sqrt(gx * gx + gy * gy) * uStrength, 0.0, 1.0);

    float a = texture(uTexture, vTextureCoord).a;
    finalColor = vec4(vec3(g) * a, a);
}`,
        name: 'edges-filter',
      }),
      resources: {
        edgesUniforms: {
          uStrength: { value: 1, type: 'f32' },
        },
      },
    })
  }

  set strength(value: number) {
    this.resources.edgesUniforms.uniforms.uStrength = value
  }
}

/**
 * Recorta una capa con la textura de otra (la "máscara").
 *
 * Ambas texturas son del tamaño del lienzo y están alineadas, así que se
 * muestrean con la misma coordenada: por eso no hace falta pelearse con
 * `uOutputFrame` para pasar de espacio de filtro a espacio de mesa.
 *
 * En modo luminancia se usa el brillo del píxel YA premultiplicado, que es
 * exactamente brillo × alfa: donde la máscara no tiene nada, tapa.
 */
export class MatteFilter extends Filter {
  constructor(matte: TextureSource, luma: boolean, invert: boolean) {
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        fragment: `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uMatteTexture;
uniform float uLuma;
uniform float uInvert;

// PixiJS no entrega el lienzo entero al filtro, sino un trozo de una textura
// del pool que suele ser MAS GRANDE: vTextureCoord no va de 0 a 1 sobre la
// mesa. Hay que pasar a píxeles de mesa (uInputSize + uOutputFrame) y de ahí a
// coordenadas de la máscara, o el recorte sale desplazado y estirado.
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // Todo en el MISMO espacio que usa PixiJS para colocar el filtro: así vale
    // igual con supermuestreo o sin el. Mezclar unidades logicas y fisicas
    // funcionaba a escala 1 por casualidad y borraba la imagen a escala 2.
    vec2 enElDestino = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
    vec4 m = texture(uMatteTexture, enElDestino / uOutputTexture.xy);
    float porAlfa = m.a;
    float porLuz = dot(m.rgb, vec3(0.2126, 0.7152, 0.0722));
    float k = mix(porAlfa, porLuz, uLuma);
    k = mix(k, 1.0 - k, uInvert);
    finalColor = c * clamp(k, 0.0, 1.0);
}`,
        name: 'matte-filter',
      }),
      resources: {
        matteUniforms: {
          uLuma: { value: luma ? 1 : 0, type: 'f32' },
          uInvert: { value: invert ? 1 : 0, type: 'f32' },
        },
        uMatteTexture: matte,
        uMatteSampler: matte.style,
      },
      // Sin margen: la textura de la máscara y la del contenido tienen que
      // seguir cuadrando píxel a píxel.
      padding: 0,
    })
  }

  set luma(value: boolean) {
    this.resources.matteUniforms.uniforms.uLuma = value ? 1 : 0
  }

  set invert(value: boolean) {
    this.resources.matteUniforms.uniforms.uInvert = value ? 1 : 0
  }
}
