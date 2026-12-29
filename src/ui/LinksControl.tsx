import { t } from '../i18n'
import { decodeLinks } from '../effects/types'
import { linkableTo, resolveLinks } from '../store/groupLinks'
import { allNodes } from '../store/tree'
import { useStore } from '../store/useStore'
import { Icon } from './Icon'

/** Layers from outside the group that its effect also uses. */
export function LinksControl({
  effectId,
  label,
  value,
  onChange,
}: {
  effectId: string
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const layers = useStore((s) => s.layers)
  const nodos = allNodes(layers)
  const grupo = nodos.find((n) => n.effects.some((e) => e.id === effectId))
  if (!grupo) return null
  // A deleted layer simply goes: undoing brings it back, and its link with it.
  const enlazadas = decodeLinks(value).flatMap((id) => nodos.find((n) => n.id === id) ?? [])
  const activas = new Set(resolveLinks(layers).ofGroup.get(grupo.id)?.map((l) => l.node.id))
  const guardar = (ids: string[]) => onChange(ids.length ? JSON.stringify(ids) : '')
  const ids = enlazadas.map((n) => n.id)

  return (
    <div className="links">
      <div className="slider-row">
        <span>{label}</span>
        <select
          className="source-select"
          value=""
          aria-label={label}
          onChange={(e) => guardar([...ids.filter((id) => id !== e.target.value), e.target.value])}
        >
          <option value="">{t('Enlazar…')}</option>
          {linkableTo(layers, grupo.id).map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </div>
      {enlazadas.map((n) => (
        <div key={n.id} className="link-row">
          <span className="weight-name">{n.name}</span>
          {!activas.has(n.id) && grupo.effects.some((e) => e.id === effectId && e.enabled) && (
            <span className="hint no-margin">{t('no se puede usar aquí')}</span>
          )}
          <button
            className="icon-btn small"
            onClick={() => guardar(ids.filter((id) => id !== n.id))}
            title={t('Desenlazar')}
            aria-label={`${t('Desenlazar')}: ${n.name}`}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
      <p className="hint no-margin">
        {t('Una capa enlazada pasa a ser una pieza más: deja de verse en su sitio.')}
      </p>
    </div>
  )
}
