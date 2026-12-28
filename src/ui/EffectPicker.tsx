import { t } from '../i18n'
import { useRef, useState } from 'react'
import { CATEGORIES as TODAS, EFFECTS as CATALOGO, isGroupEffect, type Category } from '../effects/registry'
import { Icon, type IconName } from './Icon'

/**
 * The picker for ADDING effects (item 3 of the plan, 2026-09-19).
 *
 * There used to be one button per effect always on screen, in four blocks above
 * the chain: with more than fifty of them, the layer's chain — the thing you
 * actually edit — ended up at the bottom of the panel. Now it is one button
 * that opens a search box with the categories, and it closes when you are done.
 *
 * It stays OPEN after adding: building a chain means adding several in a row,
 * and closing it each time would force you to reopen it just as often. It
 * closes with ✕, with Esc or by pressing the button again. Enter adds the
 * first match, so it can be driven from the keyboard.
 */

const ICONO: Record<Category, IconName> = {
  Color: 'droplet',
  'Luz y sombra': 'sun',
  Desenfoque: 'aperture',
  Distorsión: 'wind',
  'Textura y señal': 'tv',
  'Copias y simetría': 'copy',
  'Tiempo y rastro': 'clock',
  Profundidad: 'layers',
  Grupo: 'film',
}

// Group effects are not part of the chain: they have their own section above it.
const EFFECTS = CATALOGO.filter((e) => !isGroupEffect(e.type))
const CATEGORIES = TODAS.filter((c) => EFFECTS.some((e) => e.category === c))

/** No case, no accents: «distorsion» has to find «Distorsión». */
const plano = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function EffectPicker({ onAdd }: { onAdd: (type: string) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [categoria, setCategoria] = useState<Category | null>(null)
  const [ultimo, setUltimo] = useState<string | null>(null)
  const campo = useRef<HTMLInputElement>(null)

  const q = plano(busqueda.trim())
  const encajan = EFFECTS.filter(
    (e) =>
      (!categoria || e.category === categoria) &&
      (!q || plano(e.label).includes(q) || plano(t(e.category)).includes(q) || plano(e.type).includes(q)),
  )

  const añadir = (type: string, label: string) => {
    onAdd(type)
    setUltimo(label)
  }

  const cerrar = () => {
    setAbierto(false)
    setBusqueda('')
    setUltimo(null)
  }

  return (
    <div className="effect-picker">
      <button
        className={`add-effect-toggle${abierto ? ' abierto' : ''}`}
        onClick={() => (abierto ? cerrar() : setAbierto(true))}
        aria-expanded={abierto}
      >
        <Icon name="plus" size={14} />
        {t('Añadir efecto')}
      </button>

      {abierto && (
        <div className="picker-body" onKeyDown={(e) => e.key === 'Escape' && cerrar()}>
          <div className="picker-search">
            <Icon name="search" size={14} />
            <input
              ref={campo}
              autoFocus
              type="text"
              placeholder={t('Buscar efecto…')}
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && encajan[0]) {
                  añadir(encajan[0].type, encajan[0].label)
                  setBusqueda('')
                }
              }}
            />
            <button className="icon-btn small" onClick={cerrar} title={t('Cerrar (Esc)')} aria-label={t('Cerrar')}>
              <Icon name="x" size={14} />
            </button>
          </div>

          <div className="picker-chips">
            <button
              className={`chip${categoria === null ? ' active' : ''}`}
              onClick={() => setCategoria(null)}
            >
              {t('Todos')}
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                className={`chip${categoria === c ? ' active' : ''}`}
                onClick={() => setCategoria(categoria === c ? null : c)}
                title={t(c)}
              >
                <Icon name={ICONO[c]} size={12} />
                {t(c)}
              </button>
            ))}
          </div>

          {encajan.length === 0 && <p className="hint no-margin">{t('Ningún efecto se llama así.')}</p>}

          {CATEGORIES.filter((c) => encajan.some((e) => e.category === c)).map((c) => (
            <div key={c} className="picker-group">
              <label className="field-label category-label">
                <Icon name={ICONO[c]} size={12} />
                {t(c)}
              </label>
              <div className="add-effects">
                {encajan
                  .filter((e) => e.category === c)
                  .map((e) => (
                    <button key={e.type} className="add-effect-btn" onClick={() => añadir(e.type, e.label)}>
                      + {e.label}
                    </button>
                  ))}
              </div>
            </div>
          ))}

          <p className="hint no-margin picker-foot" aria-live="polite">
            {ultimo ? t('Añadido «{0}» arriba de la cadena.', ultimo) : t('Intro añade el primero · Esc cierra.')}
          </p>
        </div>
      )}
    </div>
  )
}
