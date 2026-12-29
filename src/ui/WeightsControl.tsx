import { t } from '../i18n'
import { decodeWeights } from '../effects/types'
import { resolveLinks } from '../store/groupLinks'
import { allNodes, isGroup } from '../store/tree'
import { useStore } from '../store/useStore'

/** How often each child of the group comes out: one slider per child. */
export function WeightsControl({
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
  const grupo = allNodes(layers).find((n) => n.effects.some((e) => e.id === effectId))
  if (!grupo || !isGroup(grupo)) return null
  // A mask is not a content of its own: it clips the one below.
  const enlaces = resolveLinks(layers).ofGroup.get(grupo.id) ?? []
  const todos = [...grupo.children, ...enlaces.map((l) => l.node)]
  const hijos = [
    ...grupo.children.filter((c) => c.visible && !c.maskMode),
    ...enlaces.filter((l) => l.shown).map((l) => l.node),
  ]
  const pesos = decodeWeights(value)
  const peso = (id: string) => pesos[id] ?? 1
  const total = hijos.reduce((suma, c) => suma + peso(c.id), 0)

  return (
    <>
      <span className="param-name">{label}</span>
      {hijos.length === 0 && (
        <p className="hint no-margin">{t('El grupo no tiene ninguna capa visible que emitir.')}</p>
      )}
      {hijos.map((c) => (
        <div key={c.id} className="weight-row">
          <div className="slider-row">
            <span className="weight-name">{c.name}</span>
            <span>{total > 0 ? Math.round((peso(c.id) / total) * 100) : 0} %</span>
          </div>
          <input
            type="range"
            min={0}
            max={5}
            step={0.1}
            value={peso(c.id)}
            aria-label={`${label}: ${c.name}`}
            onChange={(e) =>
              // Only this group's pieces are kept: the ones deleted go here.
              onChange(
                JSON.stringify({
                  ...Object.fromEntries(
                    todos.filter((x) => x.id in pesos).map((x) => [x.id, pesos[x.id]]),
                  ),
                  [c.id]: Number(e.target.value),
                }),
              )
            }
          />
        </div>
      ))}
    </>
  )
}
