import { Filter, GlProgram, type TextureSource } from 'pixi.js'

/**
 * A factory for our own GLSL filters.
 *
 * Each new shader used to be ~60 lines, of which ~45 were ceremony: repeating
 * the whole vertex shader, assembling the `GlProgram`, declaring the `resources`
 * block with each uniform's type and writing one setter per control. With five
 * or six new effects that is hundreds of lines saying nothing.
 *
 * Here that comes down to one call: the fragment shader's body and the uniforms
 * with their initial value are passed in. The vertex shader and the preamble
 * (coordinate, texture, size, and a handful of everyday functions) are supplied
 * by the factory.
 *
 * It also covers ONE kind of non-numeric uniform: the textures the effect itself
 * generates (a lookup table). It does not cover SHARED ones — the mask filter
 * (`MatteFilter`) samples another layer's texture, which is not its own and
 * which it cannot destroy, and that is why it is still written by hand.
 *
 * **Which GLSL this really is.** Even though the code is written with `in`,
 * `out` and `texture()`, PixiJS only compiles in GLSL ES 3.00 if the fragment
 * carries `#version 300 es`. Without that line it compiles in ES 1.00 and
 * translates those three words with `#define`. That is why there has never been
 * `fwidth()` here, nor indexing an array with a counter, nor `textureGrad`: they
 * are ES 3.00. A shader that needs them asks with `es300` (see `makeShader`);
 * the rest stay on ES 1.00, which is what their reference frames were fixed
 * with.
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
 * The header every one of our shaders receives. What it declares here must NOT
 * be declared again in the body, or the program fails to compile on duplicates.
 *
 * `precision` is mandatory in GLSL ES 3.00 for fragment shaders; without it
 * PixiJS only says "Could not initialize shader".
 *
 * Two details that cost dearly if forgotten:
 *  - PixiJS works with colour PREMULTIPLIED by alpha: to read a pixel's real
 *    brightness you have to divide by alpha first, and multiply again when
 *    writing.
 *  - The filter does NOT receive the whole canvas, but a slice of a pooled
 *    texture that is usually LARGER. `vTextureCoord` does not run from 0 to 1
 *    over the stage: that is what `uvToCanvas` / `canvasToUv` are for.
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

/** The perceived brightness of an already un-premultiplied pixel. */
float lumaOf(vec4 c) {
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    return dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}

/** One pixel's size in texture coordinates. */
vec2 pixelSize() { return uInputSize.zw; }

/** From a filter coordinate to a 0..1 coordinate over the STAGE. */
vec2 uvToCanvas(vec2 uv) {
    return (uv * uInputSize.xy + uOutputFrame.xy) / uOutputTexture.xy;
}

/** From a 0..1 stage coordinate back to a filter coordinate. */
vec2 canvasToUv(vec2 p) {
    return (p * uOutputTexture.xy - uOutputFrame.xy) / uInputSize.xy;
}

/**
 * Safe sampling: outside the slice we were given, transparent.
 * Without this, any effect that shifts the coordinate (waves, fish eye,
 * dispersion) drags rubbish in from the pool's neighbouring textures.
 */
vec4 sampleAt(vec2 uv) {
    if (uv.x < uInputClamp.x || uv.y < uInputClamp.y ||
        uv.x > uInputClamp.z || uv.y > uInputClamp.w) {
        return vec4(0.0);
    }
    return texture(uTexture, uv);
}

/** Deterministic noise 0..1. Deterministic on purpose: no Math.random. */
float hash21(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * 0.1031);
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
}

/** Rotates a point around the origin. */
vec2 rotate2d(vec2 p, float radians) {
    float c = cos(radians);
    float s = sin(radians);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
`

/** A filter with numeric uniforms and a generic setter. */
export class ShaderFilter<K extends string = string> extends Filter {
  /**
   * The textures this filter brought with it, so they can be destroyed.
   *
   * `Filter.destroy()` does NOT destroy the textures passed to it as resources —
   * just like `Sprite.destroy()`, which is the gotcha that already cost a GPU
   * memory leak in Phase 0. Here they really are its own: they are tables the
   * effect itself generates, nobody else shares them, and if they are not
   * released, every time the effect is removed and added again one stays alive
   * forever.
   */
  private readonly propias: TextureSource[]

  constructor(
    name: string,
    fragment: string,
    uniforms: Record<K, number>,
    textures: Record<string, TextureSource> = {},
    es300 = false,
    /**
     * Textures the filter USES but does not own (a shared placeholder, such as
     * `Texture.EMPTY`): they are declared as a resource but are not destroyed
     * when the filter dies.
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
    // PixiJS wants the texture AND its `style` as separate resources: without
    // the sampler, the shader compiles and samples black.
    for (const [key, source] of Object.entries({ ...textures, ...prestadas })) {
      recursos[key] = source
      recursos[`${key}Sampler`] = source.style
    }
    super({
      glProgram: GlProgram.from({
        vertex: VERTEX,
        // PixiJS looks for this string to decide the version: it removes it and
        // puts it back on the first line, and stops inserting ES 1.00's
        // `#define`s.
        fragment: `${es300 ? '#version 300 es\n' : ''}${PRELUDE}\n${fragment}`,
        name,
      }),
      resources: recursos,
    })
    this.propias = Object.values(textures)
  }

  /** Sets a uniform. The effects call it on every frame. */
  set(name: K, value: number) {
    this.resources.fx.uniforms[name] = value
  }

  override destroy() {
    for (const source of this.propias) source.destroy()
    super.destroy()
  }
}

/**
 * Creates a filter from its fragment shader.
 *
 * The body declares ITS uniforms (`uniform float uSomething;`) and defines
 * `void main()`. Everything from the header is already available.
 *
 * `textures` are the ones the effect GENERATES (a lookup table, a rasterised
 * glyph). The filter keeps them and destroys them when it dies; it is no good
 * for textures shared with somewhere else.
 *
 * `es300` compiles in GLSL ES 3.00 instead of ES 1.00 (see the header). Only for
 * what does not exist in ES 1.00: it should not be switched on "just in case" on
 * a shader that already has a reference frame, because it changes the compiler
 * translating it.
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
