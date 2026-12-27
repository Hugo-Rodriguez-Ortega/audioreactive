import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'

/**
 * The number next to a slider, editable by hand.
 *
 * A slider is comfortable for hunting, but terrible for hitting: if you want
 * exactly 45° or a scale of 1.5, dragging is a lottery. This lets you click the
 * number and type it.
 *
 * Details that make it behave well and are not obvious:
 *
 *  - **While you type the document is NOT touched.** There is a local draft: if
 *    every keystroke went to the store, typing «-0.5» would pass through «-»
 *    (not a number), «-0» and «-0.», and the value would lurch about — as well
 *    as filling the undo history. It is committed on leaving or with Enter.
 *  - **Escape cancels** and brings back the previous value.
 *  - **Focusing selects everything**, so you can type over it without deleting.
 *  - **Up/down arrows** move one step (with ⇧, ten), as in any numeric field.
 *  - Out of focus it ALWAYS shows the document's value: if the slider (or the
 *    audio) moves it, the number reflects that at once.
 */
export function NumberValue({
  value,
  min,
  max,
  step,
  unit = '',
  scale = 1,
  onChange,
  title,
}: {
  /** The value as it lives in the document. */
  value: number
  min: number
  max: number
  step: number
  /** Drawn after the number and not part of what is editable. */
  unit?: string
  /**
   * The factor between what is shown and what is stored. The threshold and the
   * opacity are shown as % (0–100) but internally run from 0 to 1:
   * `scale = 100`.
   */
  scale?: number
  onChange: (value: number) => void
  title?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  /**
   * Marks that leaving the field is a CANCELLATION.
   *
   * Escape has to drop focus, and dropping focus fires `onBlur`, which normally
   * commits. Without this flag, cancelling ended up saving precisely what was
   * to be discarded: React has not repainted yet when the `blur` arrives, so the
   * field still holds the typed text.
   */
  const cancelling = useRef(false)

  // How many decimals it makes sense to show, deduced from the scaled step.
  const shown = step * scale
  const decimals = Math.max(0, Math.min(4, -Math.floor(Math.log10(shown))))

  const format = (v: number) => {
    let s = (v * scale).toFixed(decimals)
    // No padding zeros: «1» instead of «1.00», but «1.25» untouched.
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
    return s === '-0' ? '0' : s
  }

  const clamp = (v: number) => Math.max(min, Math.min(max, v))

  /** Passes what was typed to the document. If it is not a number, nothing changes. */
  function commit(text: string) {
    // A decimal comma and a trailing '%' or unit are accepted, which is what
    // comes of copying and pasting a value from somewhere else.
    const limpio = text.replace(',', '.').replace(/[^\d.eE+-]/g, '')
    const n = Number(limpio)
    if (limpio !== '' && Number.isFinite(n)) onChange(clamp(n / scale))
    setDraft(null)
  }

  function nudge(direction: 1 | -1, big: boolean) {
    onChange(clamp(value + direction * step * (big ? 10 : 1)))
  }

  // On entering the field, everything is selected: typing replaces.
  useEffect(() => {
    if (draft !== null) input.current?.select()
    // Only when going from "not editing" to "editing".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft === null])

  return (
    <label className="slider-val" title={title ?? t('Clica para escribir el valor')}>
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        className="num-input"
        // Out of focus the document rules; inside, whatever you are typing.
        value={draft ?? format(value)}
        // The width follows the content so it does not dance as the digits change.
        size={Math.max(2, (draft ?? format(value)).length)}
        onFocus={() => setDraft(format(value))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          if (cancelling.current) {
            cancelling.current = false
            setDraft(null)
            return
          }
          commit(e.target.value)
        }}
        onKeyDown={(e) => {
          // Without this, ⌫ inside the field would delete the selected layer.
          e.stopPropagation()
          if (e.key === 'Enter') {
            commit(e.currentTarget.value)
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            cancelling.current = true
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setDraft(null)
            nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
          }
        }}
        // Clicking the number must neither select the card nor drag it.
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      />
      {unit}
    </label>
  )
}
