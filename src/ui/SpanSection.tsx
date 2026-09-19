import { useStore, type LayerNode } from '../store/useStore'
import { audioEngine } from '../engine/audio'
import { MIN_SPAN } from '../store/nodeSpan'
import { NumberValue } from './NumberValue'

/**
 * Cuándo aparece el nodo en la canción (punto 8 del plan, 2026-09-19).
 *
 * Fuera de su tramo la capa (o el grupo entero) no se dibuja, tampoco en el
 * export: es lo que hace que un corte seco sea tan fácil como duplicar una capa
 * y decir desde cuándo existe la copia. Los bordes también se arrastran en la
 * línea de tiempo, ajustados al pulso.
 *
 * «Desde la cabeza» es el gesto más habitual —«a partir de aquí»—, así que es
 * con lo que se enciende: el tramo nace en la cabeza de reproducción y llega
 * hasta el final.
 */
export function SpanSection({ node }: { node: LayerNode }) {
  const setNodeSpan = useStore((s) => s.setNodeSpan)
  const duration = useStore((s) => s.duration)
  const enDirecto = useStore((s) => s.audioSource === 'live')
  const span = node.span

  const cabeza = () => Math.max(0, Math.min(duration, audioEngine.currentTime))
  const sinAudio = !(duration > 0)

  return (
    <section className="group">
      <h2>Cuándo aparece</h2>

      <label className="check-row">
        <input
          type="checkbox"
          checked={span !== null}
          disabled={sinAudio}
          onChange={(e) => {
            if (!e.target.checked) return setNodeSpan(node.id, null)
            const desde = cabeza()
            setNodeSpan(node.id, {
              start: desde < duration - MIN_SPAN ? desde : 0,
              end: duration,
            })
          }}
        />
        <span>Solo en un tramo de la canción</span>
      </label>

      {sinAudio && <p className="hint no-margin">Carga un audio para colocar la capa en el tiempo.</p>}

      {span && !sinAudio && (
        <>
          <div className="slider-row span-row">
            <span>Desde</span>
            <NumberValue
              value={span.start}
              min={0}
              max={span.end - MIN_SPAN}
              step={0.01}
              unit=" s"
              onChange={(v) => setNodeSpan(node.id, { ...span, start: v })}
            />
            <button
              className="mini-btn"
              title="Poner el inicio en la cabeza de reproducción"
              onClick={() => setNodeSpan(node.id, { ...span, start: Math.min(cabeza(), span.end - MIN_SPAN) })}
            >
              ⇤ Cabeza
            </button>
          </div>
          <div className="slider-row span-row">
            <span>Hasta</span>
            <NumberValue
              value={span.end}
              min={span.start + MIN_SPAN}
              max={duration}
              step={0.01}
              unit=" s"
              onChange={(v) => setNodeSpan(node.id, { ...span, end: v })}
            />
            <button
              className="mini-btn"
              title="Poner el final en la cabeza de reproducción"
              onClick={() => setNodeSpan(node.id, { ...span, end: Math.max(cabeza(), span.start + MIN_SPAN) })}
            >
              Cabeza ⇥
            </button>
          </div>
          <p className="hint no-margin">
            {enDirecto
              ? 'En directo los tramos no se aplican: no hay canción en la que colocarlos.'
              : 'Fuera de este tramo no se dibuja, tampoco al exportar. En la línea de tiempo se arrastran sus bordes: se ajustan al pulso, con ⌥ quedan libres.'}
          </p>
        </>
      )}
    </section>
  )
}
