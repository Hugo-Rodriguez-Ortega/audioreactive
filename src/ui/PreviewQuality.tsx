import { t } from '../i18n'
import { useRef, useState } from 'react'
import { useStore, PREVIEW_QUALITIES } from '../store/useStore'
import { useTick } from './clock'
import { engineRef } from '../engine/VisualEngine'
import { EFFECT_MAP } from '../effects/registry'

/**
 * Frames-per-second counter.
 *
 * Without this, "it feels slow" is a hunch: you cannot tell whether you have
 * room left for another effect or are already choking the card. It touches the
 * DOM from its own rAF — putting it in React state would repaint the whole
 * panel several times a second, which is exactly what is being measured.
 */
function Fps() {
  const salida = useRef<HTMLSpanElement>(null)
  const cuenta = useRef({ frames: 0, desde: 0 })

  useTick((ahora) => {
    const c = cuenta.current
    if (!c.desde) c.desde = ahora
    c.frames++
    // Averaged every half second: frame by frame the number dances so much it
    // cannot be read.
    if (ahora - c.desde >= 500) {
      const fps = Math.round((c.frames * 1000) / (ahora - c.desde))
      if (salida.current) {
        salida.current.textContent = `${fps} fps`
        // Below 30 the work already feels uncomfortable.
        salida.current.dataset.nivel = fps >= 50 ? 'bien' : fps >= 30 ? 'justo' : 'mal'
      }
      c.frames = 0
      c.desde = ahora
    }
  })

  return <span className="fps" ref={salida} data-nivel="bien" />
}

/**
 * What zoom the stage is seen at, and a click to fit it back into the
 * viewport.
 *
 * Same deal as the fps counter: the number changes with every pinch, so it is
 * written to the DOM from the central clock instead of going through React
 * state. 100 % is one stage pixel per screen pixel.
 */
function ZoomPill() {
  const salida = useRef<HTMLButtonElement>(null)

  useTick(() => {
    const pct = engineRef.current?.zoomPercent()
    if (!salida.current || pct === undefined) return
    const texto = `${pct} %`
    if (salida.current.textContent !== texto) salida.current.textContent = texto
  })

  return (
    <button
      ref={salida}
      className="icon-btn zoom-pill"
      onClick={() => engineRef.current?.fitView()}
      title={t('Zoom de la vista · clic para ajustar la mesa al hueco (⌘0)')}
    />
  )
}

/**
 * Preview quality, over the canvas.
 *
 * Every filter is a full-screen pass at the format's resolution TIMES the
 * screen's density: at 1080p on a Retina, 3840×2160 per pass. With a long
 * chain that does not hold up, and the only way out used to be lowering the
 * stage size — which changes the project.
 *
 * This only affects what you see while working: **the export does not look at
 * it**, and that is why it is not part of the project but of this machine's
 * preferences.
 */
export function PreviewQuality() {
  const previewQuality = useStore((s) => s.previewQuality)
  const setPreviewQuality = useStore((s) => s.setPreviewQuality)
  const [costes, setCostes] = useState<{ id: string; type: string; ms: number }[] | null>(null)
  const [midiendo, setMidiendo] = useState(false)

  /**
   * Measures what each effect on the selected layer costs.
   *
   * On demand and not continuously: the measurement switches effects off and on
   * and draws dozens of frames, so doing it while you work would stutter and
   * would be measuring the act of measuring.
   */
  async function medir() {
    const engine = engineRef.current
    if (!engine || midiendo) return
    setMidiendo(true)
    try {
      setCostes(await engine.benchmarkChain())
    } finally {
      setMidiendo(false)
    }
  }

  return (
    <div className="preview-quality">
      <Fps />
      <ZoomPill />
      <button
        className="icon-btn"
        onClick={medir}
        disabled={midiendo}
        title={t('Mide cuánto cuesta cada efecto de la capa seleccionada, apagándolos de uno en uno')}
      >
        {midiendo ? '…' : '⏱'}
      </button>
      <label>
        <span className="sr-only">{t('Calidad de previsualización')}</span>
        <select
          value={previewQuality}
          onChange={(e) => setPreviewQuality(Number(e.target.value))}
          title={t('Solo afecta a lo que ves mientras trabajas; el export va siempre a resolución completa')}
        >
          {PREVIEW_QUALITIES.map((q) => (
            <option key={q.value} value={q.value}>
              {q.label}
            </option>
          ))}
        </select>
      </label>

      {costes && (
        <div className="coste-lista">
          {costes.length === 0 ? (
            <span className="coste-fila">{t('La capa seleccionada no tiene efectos')}</span>
          ) : (
            costes.map((c) => (
              <span key={c.id} className="coste-fila">
                <span>{EFFECT_MAP[c.type]?.label ?? c.type}</span>
                {/* Se marca a partir de 4 ms, que es la CUARTA parte del
                    presupuesto de un fotograma a 60 fps (16,6 ms). Con un listón
                    más bajo se marcaba todo, y una advertencia que sale siempre
                    deja de ser una advertencia.

                    Dos decimales: por debajo de 0,01 ms la medida es ruido, y
                    fingir más precisión sería mentir. */}
                <b data-caro={c.ms >= 4 ? 'si' : undefined}>{c.ms.toFixed(2)} {t('ms')}</b>
              </span>
            ))
          )}
          <button className="coste-cerrar" onClick={() => setCostes(null)}>
            {t('cerrar')}
          </button>
        </div>
      )}
    </div>
  )
}
