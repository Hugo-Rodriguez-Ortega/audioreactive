import { Filter, GlProgram, type BLEND_MODES, type TextureSource } from 'pixi.js'

/**
 * Our own filters that do NOT fit the `shader.ts` factory.
 *
 * Right now only one: the mask, which samples ANOTHER layer's texture. The
 * factory does take textures, but only the ones the effect creates and destroys
 * when it dies (the gradient map's lookup table, the Balls' glyph strip); a
 * shared texture is not its own and it cannot release it.
 *
 * The rest of our own shaders (threshold, dropping whites/blacks, paths, fish
 * eye, balls…) live next to their effect, in `src/effects/defs/`.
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
 * Clips one layer with another's texture (the "mask").
 *
 * Both textures are canvas-sized and aligned, so they are sampled with the same
 * coordinate: that is why there is no fight with `uOutputFrame` to go from
 * filter space to stage space.
 *
 * In luminance mode the pixel's ALREADY premultiplied brightness is used, which
 * is exactly brightness × alpha: where the mask has nothing, it hides.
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
uniform float uOverlay;
uniform sampler2D uBackTexture;

// PixiJS does not hand the whole canvas to the filter, but a piece of a pooled
// texture that is usually LARGER: vTextureCoord does not run from 0 to 1 over
// the stage. You have to go to stage pixels (uInputSize + uOutputFrame) and
// from there to mask coordinates, or the clipping comes out shifted and
// stretched.
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // Everything in the SAME space PixiJS uses to place the filter: that way
    // it works with or without supersampling. Mixing logical and physical units
    // worked at scale 1 by chance and erased the image at scale 2.
    vec2 enElDestino = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
    vec4 m = texture(uMatteTexture, enElDestino / uOutputTexture.xy);
    float porAlfa = m.a;
    float porLuz = dot(m.rgb, vec3(0.2126, 0.7152, 0.0722));
    float k = mix(porAlfa, porLuz, uLuma);
    k = mix(k, 1.0 - k, uInvert);
    finalColor = c * clamp(k, 0.0, 1.0);
    // «Overlay» has no GPU blend function: it is composed here with what is underneath.
    if (uOverlay > 0.5 && finalColor.a > 0.0) {
        vec4 back = texture(uBackTexture, vTextureCoord);
        vec3 b = back.a > 0.0 ? back.rgb / back.a : vec3(0.0);
        vec3 s = finalColor.rgb / finalColor.a;
        vec3 o = mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
        finalColor.rgb = mix(finalColor.rgb, o * finalColor.a, back.a);
    }
}`,
        name: 'matte-filter',
      }),
      resources: {
        matteUniforms: {
          uLuma: { value: luma ? 1 : 0, type: 'f32' },
          uInvert: { value: invert ? 1 : 0, type: 'f32' },
          uOverlay: { value: 0, type: 'f32' },
        },
        uMatteTexture: matte,
        uMatteSampler: matte.style,
      },
      // No padding: the mask texture and the content texture have to keep
      // lining up pixel for pixel.
      padding: 0,
    })
    // What is underneath, in the slot Pixi fills when `blendRequired` is on.
    this.addResource('uBackTexture', 0, 3)
  }

  set luma(value: boolean) {
    this.resources.matteUniforms.uniforms.uLuma = value ? 1 : 0
  }

  set invert(value: boolean) {
    this.resources.matteUniforms.uniforms.uInvert = value ? 1 : 0
  }

  /**
   * The clipped layer's blend mode. It has to live on the filter: set on the
   * sprite, Pixi applies it inside the filter's empty texture.
   */
  set blend(mode: BLEND_MODES) {
    const overlay = mode === 'overlay'
    this.blendMode = overlay ? 'normal' : mode
    this.blendRequired = overlay
    this.resources.matteUniforms.uniforms.uOverlay = overlay ? 1 : 0
  }
}
