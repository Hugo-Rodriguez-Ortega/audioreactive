import { t } from '../i18n'
import { useState } from 'react'
import { useStore, type EffectInstance } from '../store/useStore'
import { loadPresets, savePresets, type Preset } from '../store/persist'
import type { EffectSpec } from '../effects/random'

/**
 * Chain presets and the dice.
 *
 * A preset is one layer's chain saved under a name in this browser, reusable on
 * any layer and in any session — unlike copy/paste, which only lives while the
 * tab is open.
 *
 * Careful: applying a preset or rolling the dice REPLACES the layer's chain
 * (⌘Z undoes it). Pasting with ⌘V, on the other hand, adds to it. They are
 * different gestures on purpose.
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
    // The chain is saved WITHOUT ids: the store assigns them when applying it.
    const spec = effects.map(({ type, params, random }) => ({ type, params, random }))
    persist([...presets.filter((p) => p.name !== limpio), { id: `p${Date.now()}`, name: limpio, effects: spec }])
    setName('')
    setNaming(false)
  }

  return (
    <div className="presets">
      <div className="presets-actions">
        <button className="add-effect-btn" onClick={rollChain} title={t('Cadena al azar')}>
          {t('🎲 Dado')}
        </button>
        <button
          className="add-effect-btn"
          onClick={() => setNaming((v) => !v)}
          disabled={effects.length === 0}
          title={t('Guardar esta cadena como preset')}
        >
          {t('＋ Preset')}
        </button>
      </div>

      {naming && (
        <div className="preset-name">
          <input
            autoFocus
            value={name}
            placeholder={t('Nombre del preset')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') guardar()
              if (e.key === 'Escape') setNaming(false)
            }}
          />
          <button className="icon-btn small" onClick={guardar} title={t('Guardar')}>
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
                title={t('Sustituir la cadena por «{0}» ({1} efectos)', preset.name, preset.effects.length)}
              >
                {preset.name}
                <span className="preset-count">{preset.effects.length}</span>
              </button>
              <button
                className="icon-btn small"
                onClick={() => persist(presets.filter((p) => p.id !== preset.id))}
                title={t('Borrar preset')}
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
