import { t } from '../../i18n'
import { param, type EffectDef, type TimeDelta } from '../types'

/**
 * Time effects: they change WHICH frame of the video is shown, not its pixels.
 */
export const TIME_EFFECTS: EffectDef[] = [
  {
    /**
     * Speed: makes the layer's video faster or slower. It only does anything on
     * video layers — on an image there is no time to stretch.
     *
     * The knob works in OCTAVES, not as a direct multiplier: 0 is natural
     * speed, +1 twice as fast, −1 half, +2 four times. It is exactly the
     * «positive speeds up, negative slows down» that was asked for, and it is
     * not a notational whim: tempo perception is multiplicative, so a bipolar
     * LFO on this knob swings between ×0.5 and ×2 SYMMETRICALLY — with a linear
     * multiplier the same swing would run from ×0.5 to ×1.5 and the video would
     * spend more time fast than slow. On top of that the speed can never be 0
     * (2^x never vanishes) and the video cannot get stuck by accident.
     *
     * What this effect does NOT do: run backwards. `playbackRate` takes no
     * negatives, and playing in reverse means seeking frame by frame, which is
     * another thing (and another bill).
     *
     * The genuinely hard part does not live here but in the engine's time map
     * (`engine/timeMap.ts`): with a variable speed, the video's position is the
     * INTEGRAL of this knob, and that has to be precomputed so scrubbing and
     * exporting stay a function of song time.
     */
    type: 'speed',
    label: t('Velocidad'),
    category: 'Tiempo y rastro',
    kind: 'time',
    params: [
      // ±2 octaves: from ×0.25 to ×4. Well within what playbackRate takes
      // (0.0625..16), and enough for a kick to fire the video off.
      param('rate', t('Velocidad'), { min: -2, max: 2, step: 0.05, default: 0, amount: 35 }),
    ],
    applyTime: (v, delta: TimeDelta) => {
      delta.speed *= Math.pow(2, v.rate)
    },
  },
]
