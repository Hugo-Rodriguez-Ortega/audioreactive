import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { findNode } from '../store/tree'
import { engineRef } from '../engine/VisualEngine'

/**
 * Editing a layer's text ON the canvas (a Phase 3 item, first version,
 * 2026-09-19).
 *
 * Double-clicking a text layer opens this box next to it; what you type shows
 * up on the canvas as you type it (with its font, its effects and its reaction
 * to sound), without going to the panel. It closes with Esc, ⌘Enter or by
 * clicking outside.
 *
 * It is an interface box and not a caret over the drawn letters: canvas text
 * goes through PixiJS with a different font and different metrics, and an HTML
 * caret on top would never land in the right place. A real caret over the
 * glyphs (selection, metrics, hit-testing) is still the big job.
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

  // Tucked under the layer's box, inside the canvas viewport.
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

  // Focus once the box is painted (before it has a position there is nothing
  // on screen to focus). Everything is selected: the usual thing when editing a
  // headline is to rewrite it.
  useEffect(() => {
    if (!pos) return
    area.current?.focus()
    area.current?.select()
  }, [pos])

  // The layer is gone (undo, delete): there is nothing left to edit.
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
        aria-label={t('Texto de la capa')}
      />
      <span className="hint no-margin">{t('Esc o ⌘Intro para terminar')}</span>
    </div>
  )
}
