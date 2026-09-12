import { useRef, useState } from 'react'
import { useStore, PREVIEW_QUALITIES } from '../store/useStore'
import { useTick } from './clock'
import { engineRef } from '../engine/VisualEngine'
import { EFFECT_MAP } from '../effects/registry'

/**
 * Contador de fotogramas por segundo.
 *
 * Sin esto, "va lento" es una sensación: no sabes si te sobra margen para
 * añadir otro efecto o si ya estás ahogando la tarjeta. Toca el DOM desde su
 * propio rAF — meterlo en el estado de React repintaría el panel entero varias
 * veces por segundo, que es justo lo que se quiere medir.
 */
function Fps() {
  const salida = useRef<HTMLSpanElement>(null)
  const cuenta = useRef({ frames: 0, desde: 0 })

  useTick((ahora) => {
    const c = cuenta.current
    if (!c.desde) c.desde = ahora
    c.frames++
    // Se promedia cada medio segundo: fotograma a fotograma el número baila
    // tanto que no se puede leer.
    if (ahora - c.desde >= 500) {
      const fps = Math.round((c.frames * 1000) / (ahora - c.desde))
      if (salida.current) {
        salida.current.textContent = `${fps} fps`
        // Por debajo de 30 el trabajo ya se nota incómodo.
        salida.current.dataset.nivel = fps >= 50 ? 'bien' : fps >= 30 ? 'justo' : 'mal'
      }
      c.frames = 0
      c.desde = ahora
    }
  })

  return <span className="fps" ref={salida} data-nivel="bien" />
}

/**
 * A qué zoom se ve la mesa, y un clic para volver a ajustarla al hueco.
 *
 * Mismo trato que el contador de fps: el número cambia con cada pellizco, así
 * que se escribe en el DOM desde el reloj central en vez de pasar por el estado
 * de React. El 100 % es un píxel de mesa por píxel de pantalla.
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
      title="Zoom de la vista · clic para ajustar la mesa al hueco (⌘0)"
    />
  )
}

/**
 * Calidad de la previsualización, sobre el lienzo.
 *
 * Cada filtro es una pasada a pantalla completa a la resolución del formato POR
 * la densidad de la pantalla: en 1080p sobre una Retina, 3840×2160 por pasada.
 * Con una cadena larga eso no se sostiene, y la única salida era bajar el
 * tamaño de la mesa — que cambia el proyecto.
 *
 * Esto solo afecta a lo que ves mientras trabajas: **el export no lo mira**, y
 * por eso no forma parte del proyecto sino de las preferencias de esta máquina.
 */
export function PreviewQuality() {
  const previewQuality = useStore((s) => s.previewQuality)
  const setPreviewQuality = useStore((s) => s.setPreviewQuality)
  const [costes, setCostes] = useState<{ id: string; type: string; ms: number }[] | null>(null)
  const [midiendo, setMidiendo] = useState(false)

  /**
   * Mide cuánto cuesta cada efecto de la capa seleccionada.
   *
   * Bajo demanda y no en continuo: la medida apaga y enciende efectos y dibuja
   * decenas de fotogramas, así que hacerlo mientras se trabaja daría tirones y
   * mediría el propio hecho de estar midiendo.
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
        title="Mide cuánto cuesta cada efecto de la capa seleccionada, apagándolos de uno en uno"
      >
        {midiendo ? '…' : '⏱'}
      </button>
      <label>
        <span className="sr-only">Calidad de previsualización</span>
        <select
          value={previewQuality}
          onChange={(e) => setPreviewQuality(Number(e.target.value))}
          title="Solo afecta a lo que ves mientras trabajas; el export va siempre a resolución completa"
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
            <span className="coste-fila">La capa seleccionada no tiene efectos</span>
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
                <b data-caro={c.ms >= 4 ? 'si' : undefined}>{c.ms.toFixed(2)} ms</b>
              </span>
            ))
          )}
          <button className="coste-cerrar" onClick={() => setCostes(null)}>
            cerrar
          </button>
        </div>
      )}
    </div>
  )
}
