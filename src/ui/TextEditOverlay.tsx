import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { findNode } from '../store/tree'
import { engineRef } from '../engine/VisualEngine'

/**
 * Editar el texto de una capa SOBRE el lienzo (punto de la Fase 3, primera
 * versión, 2026-09-19).
 *
 * Doble clic en una capa de texto abre este cuadro pegado a ella; lo que se
 * escribe se ve en el lienzo mientras se escribe (con su fuente, sus efectos y
 * su reacción al sonido), sin ir al panel. Se cierra con Esc, ⌘Intro o
 * haciendo clic fuera.
 *
 * Es un cuadro de la interfaz y no un cursor sobre las letras dibujadas: el
 * texto del lienzo pasa por PixiJS con otra fuente y otras métricas, y un
 * cursor HTML encima nunca caería en su sitio. El cursor de verdad sobre los
 * glifos (selección, métricas, hit-testing) sigue siendo la partida grande.
 */
export function TextEditOverlay({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const valor = useStore((s) => {
    const n = findNode(s.layers, nodeId)
    const p = n && n.kind === 'layer' ? n.text?.params.content : null
    return p && p.kind === 'text' ? p.value : null
  })
  const setTextContent = useStore((s) => s.setTextContent)
  const area = useRef<HTMLTextAreaElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null)

  // Pegado debajo de la caja de la capa, dentro del hueco del lienzo.
  useEffect(() => {
    const engine = engineRef.current
    const q = engine?.selectionQuads([nodeId])[0]
    const host = engine?.app.canvas.parentElement
    if (!q || !host) return
    const xs = q.points.map((p) => p.x)
    const ys = q.points.map((p) => p.y)
    const width = Math.max(240, Math.min(480, Math.max(...xs) - Math.min(...xs)))
    const left = Math.max(8, Math.min(host.clientWidth - width - 8, Math.min(...xs)))
    const top = Math.max(8, Math.min(host.clientHeight - 120, Math.max(...ys) + 8))
    setPos({ left, top, width })
  }, [nodeId])

  // El foco, cuando el cuadro ya está pintado (antes de tener posición no hay
  // nada en pantalla que enfocar). Se selecciona todo: lo normal al editar un
  // titular es reescribirlo.
  useEffect(() => {
    if (!pos) return
    area.current?.focus()
    area.current?.select()
  }, [pos])

  // La capa desapareció (deshacer, borrar): no queda nada que editar.
  useEffect(() => {
    if (valor === null) onClose()
  }, [valor, onClose])

  if (valor === null || !pos) return null
  return (
    <div className="text-edit-overlay" style={{ left: pos.left, top: pos.top, width: pos.width }}>
      <textarea
        ref={area}
        value={valor}
        rows={Math.min(6, Math.max(2, valor.split('\n').length))}
        onChange={(e) => setTextContent(e.target.value)}
        onBlur={onClose}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault()
            onClose()
          }
        }}
        aria-label="Texto de la capa"
      />
      <span className="hint no-margin">Esc o ⌘Intro para terminar</span>
    </div>
  )
}
