import { t } from '../i18n'
import { useRef } from 'react'
import { useTick } from './clock'
import { effectLevels } from '../engine/levels'

/**
 * A live meter of the effect's already shaped signal.
 *
 * It touches the DOM from its own rAF instead of going through React state:
 * that is 60 updates per second per effect, and repainting the panel at that
 * rate is more than anyone can take.
 */
export function Meter({ id }: { id: string }) {
  const fill = useRef<HTMLDivElement>(null)

  // On the central clock: with many cards open, one loop per meter meant dozens
  // competing (see `ui/clock.ts`).
  useTick(() => {
    const level = effectLevels.get(id) ?? 0
    // In absolute value: a bipolar LFO publishes NEGATIVE signals (the control
    // goes below its base), and without this the bar would sit at zero for half
    // the wave, as if the oscillator were stopped.
    if (fill.current) fill.current.style.width = `${Math.min(Math.abs(level), 1) * 100}%`
  })

  return (
    <div className="meter" title={t('Señal que está entrando ahora mismo')}>
      <div className="meter-fill" ref={fill} />
    </div>
  )
}

/**
 * «All the controls on this card, to the same source».
 *
 * It is a SHORTCUT, not another place where the data lives: it writes the source
 * into every control and disappears. The real granularity is still the control —
 * which is what lets a glitch's displacement follow the kick while its slices go
 * on the bar — but hooking up a whole six-control card one by one is a toll that
 * adds nothing.
 *
 * It goes back to «—» after each use on purpose: it does not represent a state
 * (the controls can have different sources), but an action.
 */
