import { useEffect, useRef, useState } from 'react'
import {
  useStore,
  selectedLayer,
  type Band,
  type EffectInstance,
  type ShapeMode,
} from '../store/useStore'
import { EFFECTS, EFFECT_MAP, CATEGORIES } from '../effects/meta'
import { effectLevels } from '../engine/levels'
import { Spectrum } from './Spectrum'
import { ResponseScope } from './ResponseScope'
import { PresetsBar } from './PresetsBar'

const fmtHz = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${Math.round(n)}`
const fmtBand = (b: Band) => `${fmtHz(b.low)}–${fmtHz(b.high)} Hz`

/**
 * Medidor en vivo de la señal ya moldeada del efecto.
 *
 * Toca el DOM desde su propio rAF en vez de pasar por el estado de React: son
 * 60 actualizaciones por segundo y por efecto, y repintar el panel a ese ritmo
 * no lo aguanta nadie.
 */
function Meter({ id }: { id: string }) {
  const fill = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const level = effectLevels.get(id) ?? 0
      if (fill.current) fill.current.style.width = `${Math.min(level, 1) * 100}%`
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [id])

  return (
    <div className="meter" title="Señal que está entrando ahora mismo">
      <div className="meter-fill" ref={fill} />
    </div>
  )
}

/** Dónde caería la tarjeta arrastrada: antes o después de la tarjeta `id`. */
interface DropTarget {
  id: string
  before: boolean
}

/**
 * Cadena de efectos (barra lateral derecha). Se pueden tener varias tarjetas
 * desplegadas a la vez (para comparar y ajustar dos efectos en paralelo); los
 * efectos nuevos aparecen arriba y se abren solos. El orden se cambia
 * arrastrando la tarjeta por su asa (⠿).
 */
export function EffectsPanel() {
  const layer = useStore(selectedLayer)
  const effects = layer?.effects ?? []
  const addEffect = useStore((s) => s.addEffect)
  const reorderEffect = useStore((s) => s.reorderEffect)
  const lastAddedId = useStore((s) => s.lastAddedId)

  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (lastAddedId) setOpenIds((cur) => new Set(cur).add(lastAddedId))
  }, [lastAddedId])

  const toggleOpen = (id: string) =>
    setOpenIds((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const [dragId, setDragId] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)

  function endDrag() {
    setDragId(null)
    setDrop(null)
  }

  function onDrop() {
    if (!dragId || !drop) return endDrag()
    const from = effects.findIndex((e) => e.id === dragId)
    let to = effects.findIndex((e) => e.id === drop.id)
    if (from < 0 || to < 0) return endDrag()
    if (!drop.before) to += 1
    // Al sacar la tarjeta de su hueco, los índices posteriores se desplazan.
    if (from < to) to -= 1
    reorderEffect(from, to)
    endDrag()
  }

  // Sin capa seleccionada no hay cadena que editar: los efectos son suyos.
  if (!layer) {
    return (
      <aside className="panel panel-right">
        <h2>Cadena de efectos</h2>
        <p className="hint no-margin">
          Añade una capa en el panel izquierdo y selecciónala: cada capa lleva su
          propia cadena de efectos.
        </p>
      </aside>
    )
  }

  return (
    <aside className="panel panel-right">
      <h2>
        Cadena de efectos <span className="panel-subject">· {layer.name}</span>
      </h2>

      <PresetsBar effects={effects} />

      {CATEGORIES.map((cat) => (
        <div key={cat}>
          <label className="field-label category-label">{cat}</label>
          <div className="add-effects">
            {EFFECTS.filter((e) => e.category === cat).map((e) => (
              <button
                key={e.type}
                className="add-effect-btn"
                onClick={() => addEffect(e.type)}
              >
                + {e.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Zoom y giro transforman el rastro acumulado: sin rastro no hay nada
          que transformar, y el efecto parecería roto. */}
      {effects.some((e) => e.type === 'trailZoom' || e.type === 'trailSpin') &&
        !effects.some((e) => e.type === 'trail') && (
          <p className="hint no-margin warn-hint">
            El zoom y el giro de estela transforman el rastro: añade también
            «Estelas» a esta capa o no se verá nada.
          </p>
        )}

      {effects.length === 0 && (
        <p className="hint">
          Añade un efecto a esta capa. Cada uno se modula con su propio rango de
          frecuencias; pon su sensibilidad a 0 para usarlo estático.
        </p>
      )}

      <div className="effect-list">
        {effects.map((fx) => (
          <EffectCard
            key={fx.id}
            fx={fx}
            open={openIds.has(fx.id)}
            onToggleOpen={() => toggleOpen(fx.id)}
            dragging={dragId === fx.id}
            dropSide={drop?.id === fx.id ? (drop.before ? 'before' : 'after') : null}
            onDragStart={() => setDragId(fx.id)}
            onDragOverCard={(before) => {
              if (dragId && dragId !== fx.id) setDrop({ id: fx.id, before })
            }}
            onDrop={onDrop}
            onDragEnd={endDrag}
          />
        ))}
      </div>
    </aside>
  )
}

/** Deslizador compacto para los parámetros de respuesta. */
function ShapeSlider({
  label,
  unit,
  min,
  max,
  step,
  value,
  display,
  onChange,
}: {
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
  display?: (v: number) => number
  onChange: (value: number) => void
}) {
  return (
    <div className="effect-param">
      <div className="slider-row">
        <span>{label}</span>
        <span className="slider-val">
          {display ? display(value) : value}
          {unit}
        </span>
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

function EffectCard({
  fx,
  open,
  onToggleOpen,
  dragging,
  dropSide,
  onDragStart,
  onDragOverCard,
  onDrop,
  onDragEnd,
}: {
  fx: EffectInstance
  open: boolean
  onToggleOpen: () => void
  dragging: boolean
  dropSide: 'before' | 'after' | null
  onDragStart: () => void
  onDragOverCard: (before: boolean) => void
  onDrop: () => void
  onDragEnd: () => void
}) {
  const meta = EFFECT_MAP[fx.type]
  const removeEffect = useStore((s) => s.removeEffect)
  const toggleEffect = useStore((s) => s.toggleEffect)
  const setEffectBase = useStore((s) => s.setEffectBase)
  const setEffectAmount = useStore((s) => s.setEffectAmount)
  const setEffectBand = useStore((s) => s.setEffectBand)
  const setEffectShape = useStore((s) => s.setEffectShape)

  // La tarjeta solo es arrastrable mientras se pulsa el asa: si no, cualquier
  // arrastre sobre un deslizador o sobre el espectro iniciaría un drag.
  const [armed, setArmed] = useState(false)
  const [showShape, setShowShape] = useState(false)

  const cls = [
    'effect-card',
    fx.enabled ? '' : 'disabled',
    dragging ? 'dragging' : '',
    dropSide ? `drop-${dropSide}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={cls}
      draggable={armed}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        onDragOverCard(e.clientY < rect.top + rect.height / 2)
      }}
      onDrop={(e) => {
        e.preventDefault()
        onDrop()
      }}
      onDragEnd={() => {
        setArmed(false)
        onDragEnd()
      }}
    >
      <div className="effect-head">
        <span
          className="grip"
          title="Arrastrar para reordenar"
          onPointerDown={() => setArmed(true)}
          onPointerUp={() => setArmed(false)}
        >
          ⠿
        </span>
        <button
          className={`toggle ${fx.enabled ? 'on' : 'off'}`}
          onClick={() => toggleEffect(fx.id)}
          aria-pressed={fx.enabled}
          title={fx.enabled ? 'Aplicado · pulsa para desactivar' : 'Desactivado · pulsa para aplicar'}
        />
        <button className="effect-name-btn" onClick={onToggleOpen}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {meta.label}
        </button>
        <div className="effect-actions">
          <button
            className="icon-btn small"
            onClick={() => removeEffect(fx.id)}
            title="Quitar"
          >
            ✕
          </button>
        </div>
      </div>

      {open && (
        <div className="effect-body">
          <div className="effect-param">
            <div className="slider-row">
              <span>{meta.param}</span>
              <span className="slider-val">{fx.base}</span>
            </div>
            <input
              type="range"
              min={meta.min}
              max={meta.max}
              step={meta.step}
              value={fx.base}
              onChange={(e) => setEffectBase(fx.id, Number(e.target.value))}
            />
          </div>

          <div className="effect-param">
            <div className="slider-row">
              <span className="audio-label">Sensibilidad al audio</span>
              <span className="slider-val">{fx.amount}%</span>
            </div>
            <input
              type="range"
              className="audio-slider"
              min={0}
              max={meta.amountMax}
              step={1}
              value={fx.amount}
              onChange={(e) => setEffectAmount(fx.id, Number(e.target.value))}
            />
            <Meter id={fx.id} />
          </div>

          <label className="field-label">Ecualizador · {fmtBand(fx.band)}</label>
          <Spectrum band={fx.band} onChange={(b, c) => setEffectBand(fx.id, b, c)} />

          <button className="shape-toggle" onClick={() => setShowShape((v) => !v)}>
            <span className="chev">{showShape ? '▾' : '▸'}</span>
            Respuesta al audio
          </button>

          {showShape && (
            <div className="shape-controls">
              {/* Sin ver la señal, estos cinco mandos son adivinar. */}
              <ResponseScope id={fx.id} shape={fx.shape} />

              <div className="mode-selector">
                {(
                  [
                    ['follow', 'Sigue', 'El efecto sigue el volumen de su banda: ondula'],
                    ['trigger', 'Golpe', 'Salta a tope en cada golpe y cae: pega'],
                  ] as [ShapeMode, string, string][]
                ).map(([id, label, help]) => (
                  <button
                    key={id}
                    className={`mode-btn ${fx.shape.mode === id ? 'active' : ''}`}
                    onClick={() => setEffectShape(fx.id, { mode: id })}
                    title={help}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <ShapeSlider
                label="Ganancia"
                unit="×"
                min={0.5}
                max={20}
                step={0.1}
                value={fx.shape.gain}
                onChange={(gain) => setEffectShape(fx.id, { gain }, true)}
              />
              {fx.shape.mode === 'follow' && (
                <ShapeSlider
                  label="Ataque"
                  unit="ms"
                  min={0}
                  max={500}
                  step={5}
                  value={fx.shape.attack}
                  onChange={(attack) => setEffectShape(fx.id, { attack }, true)}
                />
              )}
              <ShapeSlider
                label="Caída"
                unit="ms"
                min={20}
                max={2000}
                step={10}
                value={fx.shape.release}
                onChange={(release) => setEffectShape(fx.id, { release }, true)}
              />
              <ShapeSlider
                label="Curva"
                unit=""
                min={0.25}
                max={4}
                step={0.05}
                value={fx.shape.curve}
                onChange={(curve) => setEffectShape(fx.id, { curve }, true)}
              />
              <ShapeSlider
                label={fx.shape.mode === 'trigger' ? 'Golpe mínimo' : 'Umbral'}
                unit="%"
                min={0}
                max={0.9}
                step={0.01}
                value={fx.shape.threshold}
                display={(v) => Math.round(v * 100)}
                onChange={(threshold) => setEffectShape(fx.id, { threshold }, true)}
              />
              <p className="hint no-margin">
                {fx.shape.mode === 'trigger'
                  ? 'Dispara cuando la energía SALTA por encima de su media reciente. "Golpe mínimo" es lo brusco que tiene que ser el salto; "Caída", cuánto tarda en bajar.'
                  : 'Sube la ganancia hasta que la línea morada llegue arriba en los picos. Ataque corto y caída larga = golpe seco con estela. Curva por encima de 1 apaga lo flojo.'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
