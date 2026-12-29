import { t } from '../../i18n'
import { DelayRingFilter, MAX_PASOS } from '../../engine/delayRing'
import type { ShaderFilter } from '../../engine/shader'
import { optionParam, param, type EffectDef } from '../types'

/**
 * Time displacement with a map (Hugo's note, 2026-09-19).
 *
 * It is After Effects' *time displacement*: a black-and-white map says, PIXEL BY
 * PIXEL, which moment the image is read from. Where the map is black you see the
 * present and where it is white, what was there a while ago, so the image drags,
 * melts or sweeps according to the map's shape.
 *
 * The past comes from the same place as in «Duplicar»: the delay ring
 * (`engine/delayRing.ts`) stores this filter's INPUT every `paso` seconds of
 * song. That is why the maximum delay is nine steps: beyond that, more
 * layer-sized textures would have to be stored.
 *
 * The map is not a file: it is generated here (linear, radial, diagonal, noise)
 * or it is the image itself. That way all its controls — angle, scale, amount —
 * are ordinary controls and **react to the sound**, which is exactly what the
 * note asked for; an imported map would be a still image.
 */
export const TIME_DISPLACE_EFFECTS: EffectDef[] = [
  {
    type: 'timeDisplace',
    label: t('Desplazamiento de tiempo'),
    category: 'Tiempo y rastro',
    kind: 'filter',
    params: [
      optionParam(
        'map',
        t('Mapa'),
        [t('Degradado lineal'), t('Radial'), t('Diagonal'), t('Ruido'), t('La propia imagen')],
        0,
      ),
      // Seconds of delay at the whitest part of the map. The ring stores one
      // step per division, so this is what separates one capture from the
      // next.
      param('delay', t('Retraso (s)'), { min: 0.02, max: 0.5, step: 0.01, default: 0.12, amount: 40 }),
      param('steps', t('Escalones'), { min: 1, max: MAX_PASOS, step: 1, default: MAX_PASOS, amount: 40 }),
      param('angle', t('Dirección'), { min: 0, max: 360, step: 1, default: 0, amount: 50 }),
      param('scale', t('Escala del mapa'), { min: 0.2, max: 6, step: 0.05, default: 1, amount: 50 }),
      param('invert', t('Invertir el mapa'), { min: 0, max: 1, step: 0.01, default: 0, amount: 30 }),
      // With the mix below 1, the present shows over the past: it is the
      // difference between a hard sweep and a soft trail.
      param('mix', t('Mezcla'), { min: 0, max: 1, step: 0.01, default: 1, amount: 30 }),
    ],
    create: () =>
      new DelayRingFilter(
        'timeDisplace',
        `
uniform float uMapa;
uniform float uPasos;
uniform float uDirX;
uniform float uDirY;
uniform float uEscala;
uniform float uInvertir;
uniform float uMezcla;
uniform float uAspect;

/** Smooth noise: the same value in the same place, interpolated between cells. */
float ruido(vec2 p) {
    vec2 celda = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(celda);
    float b = hash21(celda + vec2(1.0, 0.0));
    float c = hash21(celda + vec2(0.0, 1.0));
    float d = hash21(celda + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/** The map, from 0 (the present) to 1 (the oldest). */
float mapaEn(vec2 uv, vec4 aqui) {
    // In STAGE space and corrected for the aspect ratio: otherwise the diagonal
    // gradient would come out at a different slant in 16:9 than in 1:1.
    vec2 p = (uvToCanvas(uv) - 0.5) * vec2(uAspect, 1.0);
    float v;
    if (uMapa < 0.5) {
        // Linear along the chosen direction, normalised to cross the stage.
        v = dot(p, vec2(uDirX, uDirY)) * uEscala + 0.5;
    } else if (uMapa < 1.5) {
        v = length(p) * 2.0 * uEscala;
    } else if (uMapa < 2.5) {
        v = (p.x * uDirX + p.y * uDirY + p.x * uDirY - p.y * uDirX) * uEscala + 0.5;
    } else if (uMapa < 3.5) {
        v = ruido(p * 4.0 * uEscala + vec2(uDirX, uDirY) * 8.0);
    } else {
        // The image itself: the light parts lag and the dark ones stay. It is
        // the classic use of the effect, and the one that gives the melted
        // look.
        v = dot(aqui.rgb, vec3(0.299, 0.587, 0.114)) * uEscala;
    }
    v = clamp(v, 0.0, 1.0);
    return mix(v, 1.0 - v, clamp(uInvertir, 0.0, 1.0));
}

void main(void) {
    vec4 ahora = sampleAt(vTextureCoord);
    float m = mapaEn(vTextureCoord, ahora);
    float paso = m * uPasos;

    // Between two captures, blended: with a hard jump the ring's banding shows,
    // and this costs nothing because both textures are already bound.
    float bajo = floor(paso);
    float alto = min(bajo + 1.0, uPasos);
    float u = paso - bajo;
    vec4 a = bajo < 0.5 ? ahora : leerPasado(vTextureCoord, bajo);
    vec4 b = alto < 0.5 ? ahora : leerPasado(vTextureCoord, alto);
    // While the ring fills up (or after a jump) that slot holds nothing: the
    // present is shown, as in «Duplicar».
    if (a.a < 0.0) a = ahora;
    if (b.a < 0.0) b = ahora;

    finalColor = mix(ahora, mix(a, b, u), clamp(uMezcla, 0.0, 1.0));
}`,
        {
          uMapa: 0,
          uPasos: MAX_PASOS,
          uDirX: 1,
          uDirY: 0,
          uEscala: 1,
          uInvertir: 0,
          uMezcla: 1,
          uAspect: 1,
        },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as DelayRingFilter
      const pasos = Math.max(1, Math.min(MAX_PASOS, Math.round(v.steps)))
      const a = (v.angle * Math.PI) / 180
      s.set('uMapa', Math.round(v.map))
      s.set('uPasos', pasos)
      s.set('uDirX', Math.cos(a))
      s.set('uDirY', Math.sin(a))
      s.set('uEscala', v.scale)
      s.set('uInvertir', v.invert)
      s.set('uMezcla', v.mix)
      s.set('uAspect', ctx.width / ctx.height)
      // What the ring has to store: `pasos` captures spaced by the delay, which
      // is what the map spreads between the present and the oldest.
      s.ahora = ctx.songTime
      s.espaciado = v.delay
      s.pasos = pasos
    },
  },
]
