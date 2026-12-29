import { t } from '../../i18n'
import { optionParam, param, type EffectDef } from '../types'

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
    label: t('Estelas'),
    category: 'Tiempo y rastro',
    kind: 'trail',
    params: [
      // SECONDS until the trail fades out, not a per-frame alpha: that is what
      // makes the same setting last the same at 24, 30 or 60 fps, and what
      // keeps the exported video matching the preview.
      param('seconds', t('Persistencia (s)'), {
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
    label: t('Zoom de estela'),
    category: 'Tiempo y rastro',
    kind: 'trail',
    params: [
      // Scale applied to the ACCUMULATED trail each step: below 1 it walks
      // inwards (the infinite tunnel), above 1 it opens outwards. Needs the
      // Estelas effect on the same node — there is nothing to transform without
      // an accumulation buffer.
      param('zoom', t('Zoom por segundo'), {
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
    label: t('Giro de estela'),
    category: 'Tiempo y rastro',
    kind: 'trail',
    params: [
      // Degrees per second, so it does not depend on the frame rate. Combined
      // with the zoom it draws spirals.
      param('spin', t('Grados por segundo'), {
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

/**
 * Echo: the whole layer, DELAYED.
 *
 * It lives with the trails because it shares the family — it accumulates per
 * node and its position in the chain means nothing — but it does the opposite:
 * a trail accumulates pixels already painted, so a moving layer smears into a
 * continuous streak; the echo shows the whole layer, sharp, AS IT WAS one step
 * ago, two steps, three.
 *
 * And «as it was» is literal: not just where it stood, but with the effects it
 * had then — the pixelation it got on that beat — and, if it is a video, with
 * the frame it was showing. Each copy does, with a delay, exactly what the
 * layer did.
 */
export const ECHO_EFFECTS: EffectDef[] = [
  {
    type: 'echo',
    label: t('Echo'),
    category: 'Tiempo y rastro',
    kind: 'echo',
    params: [
      param('steps', t('Pasos'), { min: 0, max: 12, step: 1, default: 4, amount: 50 }),
      // In seconds and not in bars: the echo is tuned by eye against the
      // layer's movement, which may not be on the beat. Anyone who wants the
      // bar sets it by hand — at 120 BPM, a quarter is 0.125 s.
      param('spacing', t('Separación (s)'), {
        min: 0.01,
        max: 1.5,
        step: 0.01,
        default: 0.12,
        amount: 30,
      }),
      // How much each copy dims against the previous one. It is
      // multiplicative, so with 4 steps and 0.6 the last one sits at 13 %: it
      // really fades out instead of being cut off.
      param('decay', t('Desvanecido'), { min: 0.05, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      // The one ornament left: shrinking (or growing) each copy against the
      // previous one, which is what turns the row into a tunnel. At 1, the
      // copies are exactly what the layer was, with nothing added.
      param('scale', t('Escala por paso'), { min: 0.5, max: 1.5, step: 0.01, default: 1, amount: 25 }),
      // In front or behind. Behind is the natural one (the past sits
      // underneath); but in front, with a short fade, it gives the drag
      // "towards where it is going".
      optionParam('order', t('Las copias van'), [t('Detrás'), t('Delante')], 0),
    ],
    applyEcho: (v, d) => {
      d.steps = Math.round(v.steps)
      d.spacing = v.spacing
      d.decay = v.decay
      d.scale = v.scale
      d.inFront = Math.round(v.order) === 1
    },
  },
]
