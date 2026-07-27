import { useState } from 'react'
import { useStore, type EffectInstance } from '../store/useStore'
import { loadPresets, savePresets, type Preset } from '../store/persist'
import type { EffectSpec } from '../effects/random'

/**
 * Presets de cadena y dado.
 *
 * Un preset es la cadena de una capa guardada con nombre en este navegador,
 * reutilizable en cualquier capa y en cualquier sesión — a diferencia del
 * copiar/pegar, que solo vive mientras la pestaña esté abierta.
 *
 * Ojo: aplicar un preset o tirar el dado SUSTITUYE la cadena de la capa (⌘Z lo
 * deshace). Pegar con ⌘V, en cambio, suma. Son gestos distintos a propósito.
 */
export function PresetsBar({ effects }: { effects: EffectInstance[] }) {
  const applyChain = useStore((s) => s.applyChain)
  const rollChain = useStore((s) => s.rollChain)

  const [presets, setPresets] = useState<Preset[]>(() => loadPresets())
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  function persist(list: Preset[]) {
    setPresets(list)
    savePresets(list)
  }

  function guardar() {
    const limpio = name.trim()
    if (!limpio || effects.length === 0) return
    // La cadena se guarda SIN ids: se los pone el store al aplicarla.
    const spec = effects.map(({ type, base, amount, band, shape }) => ({
      type,
      base,
      amount,
      band,
      shape,
    }))
    persist([...presets.filter((p) => p.name !== limpio), { id: `p${Date.now()}`, name: limpio, effects: spec }])
    setName('')
    setNaming(false)
  }

  return (
    <div className="presets">
      <div className="presets-actions">
        <button className="add-effect-btn" onClick={rollChain} title="Cadena al azar">
          🎲 Dado
        </button>
        <button
          className="add-effect-btn"
          onClick={() => setNaming((v) => !v)}
          disabled={effects.length === 0}
          title="Guardar esta cadena como preset"
        >
          ＋ Preset
        </button>
      </div>

      {naming && (
        <div className="preset-name">
          <input
            autoFocus
            value={name}
            placeholder="Nombre del preset"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') guardar()
              if (e.key === 'Escape') setNaming(false)
            }}
          />
          <button className="icon-btn small" onClick={guardar} title="Guardar">
            ✓
          </button>
        </div>
      )}

      {presets.length > 0 && (
        <div className="preset-list">
          {presets.map((preset) => (
            <div key={preset.id} className="preset-row">
              <button
                className="preset-apply"
                onClick={() => applyChain(preset.effects as EffectSpec[])}
                title={`Sustituir la cadena por «${preset.name}» (${preset.effects.length} efectos)`}
              >
                {preset.name}
                <span className="preset-count">{preset.effects.length}</span>
              </button>
              <button
                className="icon-btn small"
                onClick={() => persist(presets.filter((p) => p.id !== preset.id))}
                title="Borrar preset"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
