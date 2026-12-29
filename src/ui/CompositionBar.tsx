import { useState } from 'react'
import { t } from '../i18n'
import { alignSelection, distributeSelection, seleccionMovible } from '../engine/canvasDrag'
import { useStore } from '../store/useStore'
import { findNode } from '../store/tree'
import type { AlignOp, Axis } from '../engine/snap'
import type { Guides } from '../store/guides'

const ALIGN: [AlignOp, string, string][] = [
  ['left', t('Alinear a la izquierda'), 'M2 1v14M4 4h9M4 11h6'],
  ['hcenter', t('Centrar en horizontal'), 'M8 1v14M3 4h10M5 11h6'],
  ['right', t('Alinear a la derecha'), 'M14 1v14M3 4h9M6 11h6'],
  ['top', t('Alinear arriba'), 'M1 2h14M4 4v9M11 4v6'],
  ['vcenter', t('Centrar en vertical'), 'M1 8h14M4 3v10M11 5v6'],
  ['bottom', t('Alinear abajo'), 'M1 14h14M4 3v9M11 6v6'],
]

const DISTRIBUTE: [Axis, string, string][] = [
  ['x', t('Distribuir en horizontal (3 capas o más)'), 'M2 2v12M14 2v12M8 5v6'],
  ['y', t('Distribuir en vertical (3 capas o más)'), 'M2 2h12M2 14h12M5 8h6'],
]

const FIELDS: [keyof Guides & ('margin' | 'columns' | 'rows' | 'gutter'), string][] = [
  ['margin', t('Margen')],
  ['columns', t('Columnas')],
  ['rows', t('Filas')],
  ['gutter', t('Separación')],
]

const Glyph = ({ d }: { d: string }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d={d} />
  </svg>
)

function Field({ name, label }: { name: (typeof FIELDS)[number][0]; label: string }) {
  const value = useStore((s) => s.guides[name])
  // While typing, the field may be empty; the document only takes numbers.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="guides-field">
      <span>{label}</span>
      <input
        type="number"
        min={0}
        step={1}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value)
          // Changing the grid shows it: editing it blind makes no sense.
          if (e.target.value !== '')
            useStore.getState().setGuides({ [name]: Number(e.target.value), grid: true })
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  )
}

/** Composition aids over the canvas, and the «solo» notice. */
export function CompositionBar() {
  const snap = useStore((s) => s.guides.snap)
  const grid = useStore((s) => s.guides.grid)
  const movable = useStore(() => seleccionMovible().length)
  const soloName = useStore((s) => (s.soloId ? findNode(s.layers, s.soloId)?.name : undefined))
  const [open, setOpen] = useState(false)
  const { setGuides } = useStore.getState()

  return (
    <>
      <div
        className="composition-bar"
        role="toolbar"
        aria-label={t('Ayudas de composición')}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      >
        <button
          className={snap ? 'on' : ''}
          aria-pressed={snap}
          title={t('Guías magnéticas al mover · ⌘ mientras arrastras las suelta')}
          onClick={() => setGuides({ snap: !snap })}
        >
          {t('Imán')}
        </button>
        <button
          className={grid ? 'on' : ''}
          aria-pressed={grid}
          title={t('Mostrar el margen y la retícula')}
          onClick={() => setGuides({ grid: !grid })}
        >
          {t('Retícula')}
        </button>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {t('Ajustes')} ▾
        </button>
        <span className="sep" />
        {ALIGN.map(([op, label, d]) => (
          <button key={op} title={label} aria-label={label} disabled={movable < 1} onClick={() => alignSelection(op)}>
            <Glyph d={d} />
          </button>
        ))}
        <span className="sep" />
        {DISTRIBUTE.map(([axis, label, d]) => (
          <button key={axis} title={label} aria-label={label} disabled={movable < 3} onClick={() => distributeSelection(axis)}>
            <Glyph d={d} />
          </button>
        ))}
        {open && (
          <div className="guides-popover">
            <strong>{t('Margen y retícula (px)')}</strong>
            {FIELDS.map(([name, label]) => (
              <Field key={name} name={name} label={label} />
            ))}
          </div>
        )}
      </div>
      {soloName !== undefined && (
        <div className="solo-notice" role="status">
          {t('Solo «{0}» · la exportación incluye todas las capas', soloName)}
          <button onClick={() => useStore.setState({ soloId: null })}>{t('Salir')}</button>
        </div>
      )}
    </>
  )
}
