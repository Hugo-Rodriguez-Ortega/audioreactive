import { NumberValue } from './NumberValue'


/** A compact slider for the response params. */
export function ShapeSlider({
  label,
  unit,
  min,
  max,
  step,
  value,
  scale,
  onChange,
}: {
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
  /**
   * The factor between what is shown and what is stored. The threshold is shown
   * as a % but internally runs from 0 to 1.
   */
  scale?: number
  onChange: (value: number) => void
}) {
  return (
    <div className="effect-param">
      <div className="slider-row">
        <span>{label}</span>
        <NumberValue
          value={value}
          min={min}
          max={max}
          step={step}
          unit={unit}
          scale={scale}
          onChange={onChange}
        />
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}
