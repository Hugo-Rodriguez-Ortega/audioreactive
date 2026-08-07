import { param, type EffectDef } from '../types'

/**
 * Trails.
 *
 * Not filters: the engine keeps a pair of accumulation textures per node and
 * repaints the previous one, faded, underneath the current frame. These effects
 * only describe how that accumulation behaves.
 */
export const TRAIL_EFFECTS: EffectDef[] = [
  {
    type: 'trail',
    label: 'Estelas',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // SECONDS until the trail fades out, not a per-frame alpha: that is what
      // makes the same setting last the same at 24, 30 or 60 fps, and what
      // keeps the exported video matching the preview.
      param('seconds', 'Persistencia (s)', {
        min: 0,
        max: 10,
        step: 0.05,
        default: 1.2,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.seconds = v.seconds
    },
  },
  {
    type: 'trailZoom',
    label: 'Zoom de estela',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // Scale applied to the ACCUMULATED trail each step: below 1 it walks
      // inwards (the infinite tunnel), above 1 it opens outwards. Needs the
      // Estelas effect on the same node — there is nothing to transform without
      // an accumulation buffer.
      param('zoom', 'Zoom por segundo', {
        min: 0.2,
        max: 3,
        step: 0.005,
        default: 1,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.zoom = v.zoom
    },
  },
  {
    type: 'trailSpin',
    label: 'Giro de estela',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // Degrees per second, so it does not depend on the frame rate. Combined
      // with the zoom it draws spirals.
      param('spin', 'Grados por segundo', {
        min: -180,
        max: 180,
        step: 0.5,
        default: 0,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.spin = v.spin
    },
  },
]
