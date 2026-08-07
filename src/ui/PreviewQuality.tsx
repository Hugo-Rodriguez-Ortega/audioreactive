import { useRef } from 'react'
import { useStore, PREVIEW_QUALITIES } from '../store/useStore'
import { useTick } from './clock'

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

  return (
    <div className="preview-quality">
      <Fps />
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
    </div>
  )
}
