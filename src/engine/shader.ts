import { Filter, GlProgram, type TextureSource } from 'pixi.js'

/**
 * Fábrica de filtros GLSL propios.
 *
 * Antes, cada shader nuevo eran ~60 líneas de las cuales ~45 eran ceremonia:
 * repetir el vertex shader entero, montar el `GlProgram`, declarar el bloque de
 * `resources` con el tipo de cada uniforme y escribir un setter por mando. Con
 * cinco o seis efectos nuevos eso son cientos de líneas que no dicen nada.
 *
 * Aquí eso queda en una llamada: se pasa el cuerpo del fragment shader y los
 * uniformes con su valor inicial. El vertex shader y el preámbulo (coordenada,
 * textura, tamaño, y unas cuantas funciones de andar por casa) los pone la
 * fábrica.
 *
 * Cubre además UNA clase de uniforme que no es un número: las texturas que el
 * propio efecto genera (una tabla de consulta). No cubre las COMPARTIDAS — el
 * filtro de máscara (`MatteFilter`) muestrea la textura de otra capa, que no es
 * suya y no puede destruir, y por eso sigue escrito a mano.
 *
 * **Qué GLSL es de verdad.** Aunque el código se escriba con `in`, `out` y
 * `texture()`, PixiJS solo compila en GLSL ES 3.00 si el fragment trae
 * `#version 300 es`. Sin esa línea lo compila en ES 1.00 y traduce esas tres
 * palabras con `#define`. Por eso aquí nunca ha habido `fwidth()`, ni indexar
 * un array con un contador, ni `textureGrad`: son de ES 3.00. Un shader que los
 * necesite lo pide con `es300` (ver `makeShader`); los demás siguen en ES 1.00,
 * que es con lo que se fijaron sus fotogramas de referencia.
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
 * Cabecera que recibe todo shader propio. Lo que declara aquí NO debe volver a
 * declararse en el cuerpo, o el programa no compila por duplicado.
 *
 * `precision` es obligatoria en GLSL ES 3.00 para los fragment shaders; sin
 * ella PixiJS solo dice "Could not initialize shader".
 *
 * Dos detalles que se pagan caros si se olvidan:
 *  - PixiJS trabaja con color PREMULTIPLICADO por alfa: para leer el brillo
 *    real de un píxel hay que dividir entre alfa antes, y volver a multiplicar
 *    al escribir.
 *  - El filtro NO recibe el lienzo entero, sino un trozo de una textura del
 *    pool que suele ser MÁS GRANDE. `vTextureCoord` no va de 0 a 1 sobre la
 *    mesa: para eso está `uvToCanvas` / `canvasToUv`.
 */
const PRELUDE = `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

/** Brillo percibido de un píxel ya des-premultiplicado. */
float lumaOf(vec4 c) {
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    return dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}

/** Tamaño de un píxel en coordenadas de textura. */
vec2 pixelSize() { return uInputSize.zw; }

/** De coordenada de filtro a coordenada 0..1 sobre la MESA. */
vec2 uvToCanvas(vec2 uv) {
    return (uv * uInputSize.xy + uOutputFrame.xy) / uOutputTexture.xy;
}

/** De coordenada 0..1 de la mesa de vuelta a coordenada de filtro. */
vec2 canvasToUv(vec2 p) {
    return (p * uOutputTexture.xy - uOutputFrame.xy) / uInputSize.xy;
}

/**
 * Muestreo seguro: fuera del trozo que nos han dado, transparente.
 * Sin esto, cualquier efecto que desplace la coordenada (ondas, ojo de pez,
 * dispersión) arrastra basura de las texturas vecinas del pool.
 */
vec4 sampleAt(vec2 uv) {
    if (uv.x < uInputClamp.x || uv.y < uInputClamp.y ||
        uv.x > uInputClamp.z || uv.y > uInputClamp.w) {
        return vec4(0.0);
    }
    return texture(uTexture, uv);
}

/** Ruido determinista 0..1. Determinista a propósito: nada de Math.random. */
float hash21(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * 0.1031);
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
}

/** Gira un punto alrededor del origen. */
vec2 rotate2d(vec2 p, float radians) {
    float c = cos(radians);
    float s = sin(radians);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
`

/** Filtro con uniformes numéricos y un setter genérico. */
export class ShaderFilter<K extends string = string> extends Filter {
  /**
   * Las texturas que este filtro se trajo consigo, para poder destruirlas.
   *
   * `Filter.destroy()` NO destruye las texturas que se le pasan como recurso
   * —igual que `Sprite.destroy()`, que es el gotcha que ya costó una fuga de
   * memoria de GPU en la Fase 0—. Aquí sí son suyas: son tablas que el propio
   * efecto genera, nadie más las comparte, y si no se sueltan, cada vez que se
   * quita y se vuelve a poner el efecto queda una viva para siempre.
   */
  private readonly propias: TextureSource[]

  constructor(
    name: string,
    fragment: string,
    uniforms: Record<K, number>,
    textures: Record<string, TextureSource> = {},
    es300 = false,
    /**
     * Texturas que el filtro USA pero no son suyas (un marcador de posición
     * compartido, como `Texture.EMPTY`): se declaran como recurso pero no se
     * destruyen al morir el filtro.
     */
    prestadas: Record<string, TextureSource> = {},
  ) {
    const recursos: Record<string, unknown> = {
      fx: Object.fromEntries(
        Object.entries(uniforms).map(([key, value]) => [
          key,
          { value: value as number, type: 'f32' },
        ]),
      ),
    }
    // PixiJS quiere la textura Y su `style` como recursos separados: sin el
    // sampler, el shader compila y muestrea negro.
    for (const [key, source] of Object.entries({ ...textures, ...prestadas })) {
      recursos[key] = source
      recursos[`${key}Sampler`] = source.style
    }
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        // PixiJS busca esta cadena para decidir la versión: la quita y la vuelve
        // a poner en la primera línea, y deja de meter los `#define` de ES 1.00.
        fragment: `${es300 ? '#version 300 es\n' : ''}${PRELUDE}\n${fragment}`,
        name,
      }),
      resources: recursos,
    })
    this.propias = Object.values(textures)
  }

  /** Fija un uniforme. Lo llaman los efectos en cada fotograma. */
  set(name: K, value: number) {
    this.resources.fx.uniforms[name] = value
  }

  override destroy() {
    for (const source of this.propias) source.destroy()
    super.destroy()
  }
}

/**
 * Crea un filtro a partir de su fragment shader.
 *
 * El cuerpo declara SUS uniformes (`uniform float uAlgo;`) y define
 * `void main()`. Todo lo de la cabecera ya está disponible.
 *
 * `textures` son las que el efecto GENERA (una tabla de consulta, un glifo
 * rasterizado). El filtro se queda con ellas y las destruye al morir; no vale
 * para texturas compartidas con otro sitio.
 *
 * `es300` compila en GLSL ES 3.00 en vez de ES 1.00 (ver la cabecera). Solo
 * para lo que no existe en ES 1.00: no conviene activarlo "por si acaso" en un
 * shader que ya tiene fotograma de referencia, porque cambia el compilador que
 * lo traduce.
 */
export function makeShader<K extends string>(spec: {
  name: string
  fragment: string
  uniforms: Record<K, number>
  textures?: Record<string, TextureSource>
  es300?: boolean
}): ShaderFilter<K> {
  return new ShaderFilter(spec.name, spec.fragment, spec.uniforms, spec.textures, spec.es300)
}
