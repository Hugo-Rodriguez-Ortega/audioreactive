import { t } from '../i18n'
import { useStore, type LayerNode } from '../store/useStore'
import { audioEngine } from '../engine/audio'
import { MIN_SPAN } from '../store/nodeSpan'
import { NumberValue } from './NumberValue'

/**
 * When the node shows up in the song (item 8 of the plan, 2026-09-19).
 *
 * Outside its span the layer (or the whole group) is not drawn, not in the
 * export either: that is what makes a hard cut as easy as duplicating a layer
 * and saying from when the copy exists. The edges can also be dragged on the
 * timeline, snapped to the beat.
 *
 * «From the playhead» is the most common gesture — «from here on» — so that is
 * what it switches on with: the span is born at the playhead and runs to the
 * end.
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
      <h2>{t('Cuándo aparece')}</h2>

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
        <span>{t('Solo en un tramo de la canción')}</span>
      </label>

      {sinAudio && <p className="hint no-margin">{t('Carga un audio para colocar la capa en el tiempo.')}</p>}

      {span && !sinAudio && (
        <>
          <div className="slider-row span-row">
            <span>{t('Desde')}</span>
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
              title={t('Poner el inicio en la cabeza de reproducción')}
              onClick={() => setNodeSpan(node.id, { ...span, start: Math.min(cabeza(), span.end - MIN_SPAN) })}
            >
              {t('⇤ Cabeza')}
            </button>
          </div>
          <div className="slider-row span-row">
            <span>{t('Hasta')}</span>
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
              title={t('Poner el final en la cabeza de reproducción')}
              onClick={() => setNodeSpan(node.id, { ...span, end: Math.max(cabeza(), span.start + MIN_SPAN) })}
            >
              {t('Cabeza ⇥')}
            </button>
          </div>
          <p className="hint no-margin">
            {enDirecto
              ? t('En directo los tramos no se aplican: no hay canción en la que colocarlos.')
              : t('Fuera de este tramo no se dibuja, tampoco al exportar. En la línea de tiempo se arrastran sus bordes: se ajustan al pulso, con ⌥ quedan libres.')}
          </p>
        </>
      )}
    </section>
  )
}
