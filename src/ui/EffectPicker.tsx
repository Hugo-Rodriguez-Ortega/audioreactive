import { useRef, useState } from 'react'
import { CATEGORIES, EFFECTS, type Category } from '../effects/registry'
import { Icon, type IconName } from './Icon'

/**
 * El selector para AÑADIR efectos (punto 3 del plan, 2026-09-19).
 *
 * Antes había un botón por efecto siempre a la vista, en cuatro bloques por
 * encima de la cadena: con más de cincuenta, la cadena de la capa —lo que de
 * verdad se edita— quedaba al fondo del panel. Ahora es un botón que abre un
 * buscador con las categorías, y se cierra cuando se termina.
 *
 * Se queda ABIERTO al añadir: montar una cadena es añadir varios seguidos, y
 * cerrarlo en cada uno obligaría a reabrirlo otras tantas veces. Se cierra con
 * ✕, con Esc o volviendo a pulsar el botón. Intro añade el primero que
 * encaje con la búsqueda, para ir de teclado.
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
}

/** Sin mayúsculas ni tildes: «distorsion» tiene que encontrar «Distorsión». */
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
      (!q || plano(e.label).includes(q) || plano(e.category).includes(q) || plano(e.type).includes(q)),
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
        Añadir efecto
      </button>

      {abierto && (
        <div className="picker-body" onKeyDown={(e) => e.key === 'Escape' && cerrar()}>
          <div className="picker-search">
            <Icon name="search" size={14} />
            <input
              ref={campo}
              autoFocus
              type="text"
              placeholder="Buscar efecto…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && encajan[0]) {
                  añadir(encajan[0].type, encajan[0].label)
                  setBusqueda('')
                }
              }}
            />
            <button className="icon-btn small" onClick={cerrar} title="Cerrar (Esc)" aria-label="Cerrar">
              <Icon name="x" size={14} />
            </button>
          </div>

          <div className="picker-chips">
            <button
              className={`chip${categoria === null ? ' active' : ''}`}
              onClick={() => setCategoria(null)}
            >
              Todos
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                className={`chip${categoria === c ? ' active' : ''}`}
                onClick={() => setCategoria(categoria === c ? null : c)}
                title={c}
              >
                <Icon name={ICONO[c]} size={12} />
                {c}
              </button>
            ))}
          </div>

          {encajan.length === 0 && <p className="hint no-margin">Ningún efecto se llama así.</p>}

          {CATEGORIES.filter((c) => encajan.some((e) => e.category === c)).map((c) => (
            <div key={c} className="picker-group">
              <label className="field-label category-label">
                <Icon name={ICONO[c]} size={12} />
                {c}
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
            {ultimo ? `Añadido «${ultimo}» arriba de la cadena.` : 'Intro añade el primero · Esc cierra.'}
          </p>
        </div>
      )}
    </div>
  )
}
