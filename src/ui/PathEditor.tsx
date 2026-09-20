import { useEffect, useRef, useState } from 'react'
import { useStore, type Layer, type PathPoint } from '../store/useStore'
import { findNode } from '../store/tree'
import { engineRef } from '../engine/VisualEngine'
import { insertPoint, nearestOnPath, samplePath } from '../shapes/path'

/**
 * The pen: drawing and editing a PATH on the canvas (2026-09-19).
 *
 * It is an SVG layer on top of the canvas, like the selection frame, and for
 * the same reason: being outside the render, it cannot end up inside an
 * exported video.
 *
 * Drawing: each click drops a point where it lands — even if the layer is
 * moved, rotated or inside a group, the engine does the conversion; clicking
 * the first one closes it; Enter, Esc or a double click finish; ⌫ removes the
 * last one. Editing: points are dragged, ⌥ click removes one, clicking ON the
 * line inserts one there, and a click outside, Enter or Esc finish. Every new
 * point and every drag is one history entry.
 *
 * Inserting in the middle goes over the DRAWN line and not over the straight
 * segment joining two points: with smoothing they are not the same place, and
 * inserting on the straight one made the line jump away from where the cursor
 * was. The maths lives in `shapes/path.ts` (`nearestOnPath`), where it is
 * tested with no browser; here it is only run over the on-screen points, which
 * works because the transform from the layer to the screen is affine and a
 * Catmull-Rom curve survives that untouched.
 *
 * No Bézier handles on purpose: «Suavizado» makes the curve pass through the
 * points, which is what you expect when marking them, and one more layer of
 * controls to learn added nothing to a line that is going to move with the
 * music.
 */

const AGARRE = 9
/** How close to the line the cursor has to be for the ghost point to appear. */
const AGARRE_LINEA = 14
let gestos = 0

export function PathEditor({ id, mode }: { id: string; mode: 'draw' | 'edit' }) {
  const puntos = useStore((s) => {
    const n = findNode(s.layers, id)
    return n && n.kind === 'layer' ? ((n as Layer).shape?.points ?? null) : null
  })
  // The shape's own settings, read from the document (not modulated): the line
  // is edited as it was set up, and the ghost has to fall where the guide is
  // drawn.
  //
  // One selector per value, and each returns a NUMBER: a selector that builds an
  // object returns a different one on every call, and Zustand 5 —which compares
  // by identity— then re-renders without end until React gives up. It cost an
  // afternoon once; it is not worth saving a line here.
  const base = (s: ReturnType<typeof useStore.getState>, k: string) => {
    const n = findNode(s.layers, id)
    if (!n || n.kind !== 'layer' || !n.shape) return 0
    const p = n.shape.params[k]
    return p && p.kind === 'number' ? p.base : 0
  }
  const suavizado = useStore((s) => base(s, 'smooth'))
  const cerrado = useStore((s) => Math.round(base(s, 'closed')) === 1)
  const setPathPoints = useStore((s) => s.setPathPoints)
  const setPathEditing = useStore((s) => s.setPathEditing)
  const [pantalla, setPantalla] = useState<{ x: number; y: number }[]>([])
  /** Where a point would be inserted if you clicked now (editing, over the line). */
  const [fantasma, setFantasma] = useState<{ x: number; y: number; segmento: number } | null>(null)
  const gesto = useRef<{ i: number; clave: string } | null>(null)

  // The points on screen, re-measured every frame: the layer can move
  // (modulated placement, view zoom) while it is being edited.
  useEffect(() => {
    let vivo = true
    let anterior = ''
    const tick = () => {
      if (!vivo) return
      requestAnimationFrame(tick)
      const engine = engineRef.current
      const lista = useStore.getState()
      const n = findNode(lista.layers, id)
      const pts = n && n.kind === 'layer' ? (n.shape?.points ?? []) : []
      if (!engine) return
      const nuevos = pts.map((p) => engine.shapePointToHost(id, p) ?? { x: 0, y: 0 })
      const firma = nuevos.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
      if (firma === anterior) return
      anterior = firma
      setPantalla(nuevos)
    }
    requestAnimationFrame(tick)
    return () => {
      vivo = false
    }
  }, [id])

  const terminar = () => {
    const st = useStore.getState()
    const n = findNode(st.layers, id)
    const pts = n && n.kind === 'layer' ? (n.shape?.points ?? []) : []
    // Two clicks in a row on the same spot (the double click) leave a repeated
    // point that draws nothing: out it goes.
    const limpios = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.3)
    if (limpios.length !== pts.length) st.setPathPoints(id, limpios)
    // A path with fewer than two points is nothing: it is removed instead of
    // leaving an invisible layer in the panel.
    if (mode === 'draw' && limpios.length < 2) st.removeNode(id)
    setPathEditing(null)
  }

  // The keyboard, in the CAPTURE phase: that way ⌫ removes the last point
  // instead of reaching the global shortcut that deletes the whole layer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        terminar()
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && mode === 'draw') {
        e.preventDefault()
        e.stopImmediatePropagation()
        const st = useStore.getState()
        const n = findNode(st.layers, id)
        const pts = n && n.kind === 'layer' ? (n.shape?.points ?? []) : []
        if (pts.length) st.setPathPoints(id, pts.slice(0, -1))
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  })

  if (puntos === null) return null

  const tocado = (x: number, y: number) =>
    pantalla.findIndex((p) => Math.hypot(p.x - x, p.y - y) <= AGARRE)

  const enSvg = (e: React.PointerEvent | React.MouseEvent) => {
    const caja = (e.currentTarget as SVGElement).getBoundingClientRect()
    return { x: e.clientX - caja.left, y: e.clientY - caja.top }
  }

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const p = enSvg(e)
    const i = tocado(p.x, p.y)
    if (i >= 0) {
      if (mode === 'draw' && i === 0 && puntos.length >= 3) {
        // Clicking the first one: it closes and finishes.
        const st = useStore.getState()
        st.selectLayer(id)
        st.setShapeBase('closed', 1)
        terminar()
        return
      }
      if (mode === 'edit' && e.altKey && puntos.length > 2) {
        setPathPoints(id, puntos.filter((_, j) => j !== i))
        return
      }
      gesto.current = { i, clave: `path:${id}:${++gestos}` }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (mode === 'edit') {
      // On the line: a point is inserted there and the gesture goes on dragging
      // it, so placing it and adjusting it is one move and one history entry.
      if (fantasma) {
        const caja = (e.currentTarget as SVGElement).getBoundingClientRect()
        const local = engineRef.current?.shapePointFromClient(
          id,
          caja.left + fantasma.x,
          caja.top + fantasma.y,
        )
        if (local) {
          const nuevos = insertPoint(puntos, fantasma.segmento, local)
          setPathPoints(id, nuevos)
          setFantasma(null)
          gesto.current = { i: fantasma.segmento + 1, clave: `path:${id}:${++gestos}` }
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }
      }
      terminar()
      return
    }
    const local = engineRef.current?.shapePointFromClient(id, e.clientX, e.clientY)
    if (local) setPathPoints(id, [...puntos, local])
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesto.current
    if (!g) {
      // Not dragging: offer the spot on the line where a point would be
      // inserted. Not over an existing point, where the click already means
      // «drag this one» (or «remove it», with ⌥).
      if (mode !== 'edit' || pantalla.length < 2) return
      const p = enSvg(e)
      if (tocado(p.x, p.y) >= 0) {
        if (fantasma) setFantasma(null)
        return
      }
      const cerca = nearestOnPath(pantalla, cerrado, suavizado, p)
      const vale = cerca && cerca.dist <= AGARRE_LINEA
      if (!vale) {
        if (fantasma) setFantasma(null)
        return
      }
      if (
        !fantasma ||
        fantasma.segmento !== cerca.segmento ||
        Math.hypot(fantasma.x - cerca.punto.x, fantasma.y - cerca.punto.y) > 0.5
      ) {
        setFantasma({ x: cerca.punto.x, y: cerca.punto.y, segmento: cerca.segmento })
      }
      return
    }
    const local = engineRef.current?.shapePointFromClient(id, e.clientX, e.clientY)
    if (!local) return
    setPathPoints(
      id,
      puntos.map((q, j): PathPoint => (j === g.i ? local : q)),
      g.clave,
    )
  }

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    gesto.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  return (
    <div className="path-editor">
      <svg
        className="path-editor-svg"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => setFantasma(null)}
        onDoubleClick={() => mode === 'draw' && terminar()}
      >
        {pantalla.length > 1 && (
          <polyline
            className="path-guide"
            points={samplePath(pantalla, cerrado, suavizado)
              .map((p) => `${p.x},${p.y}`)
              .join(' ')}
          />
        )}
        {fantasma && !gesto.current && (
          <circle cx={fantasma.x} cy={fantasma.y} r={5} className="path-point fantasma" />
        )}
        {pantalla.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === 0 && mode === 'draw' && pantalla.length >= 3 ? 7 : 5}
            className={`path-point${i === 0 ? ' primero' : ''}`}
          />
        ))}
      </svg>
      <p className="path-help">
        {mode === 'draw'
          ? 'Clic: añadir punto · clic en el primero: cerrar · ⌫ quita el último · Intro o doble clic: terminar'
          : 'Arrastra los puntos · clic en la línea: añade uno · ⌥ clic quita uno · clic fuera, Intro o Esc: terminar'}
      </p>
    </div>
  )
}
