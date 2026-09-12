import { Filter, GlProgram, type TextureSource } from 'pixi.js'

/**
 * Filtros propios que NO caben en la fábrica `shader.ts`.
 *
 * Ahora mismo solo uno: el de máscara, que muestrea la textura de OTRA capa. La
 * fábrica sí admite texturas, pero solo las que el efecto genera y destruye al
 * morir (la tabla del mapa de degradado, la tira de glifos de las Bolas); una
 * textura compartida no es suya y no puede soltarla.
 *
 * El resto de shaders propios (umbral, quitar blancos/negros, trazados, ojo de
 * pez, bolas…) viven junto a su efecto, en `src/effects/defs/`.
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
