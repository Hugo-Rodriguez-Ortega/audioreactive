import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore, type Layer, type PathPoint } from '../store/useStore'
import { findNode } from '../store/tree'
import { engineRef } from '../engine/VisualEngine'
import {
  esManual,
  handlesAuto,
  insertPoint,
  nearestOnPath,
  samplePath,
  setHandle,
  togglePointCorner,
} from '../shapes/path'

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
 * Bézier handles (2026-09-20, Hugo's call: complete ones, Illustrator style).
 * The point selected while editing shows its two handles; dragging one bends
 * the curve and the opposite handle follows, in line, keeping its own length —
 * ⌥ while dragging breaks that and makes a corner with two different curves. A
 * double click on a point switches it between CORNER (handles at zero, a
 * vertex) and AUTOMATIC (no handles: it follows «Suavizado», which is how every
 * point behaved before this existed and why an old project opens identical).
 *
 * The handles travel to the screen as VECTORS —`toHost(point + handle)` minus
 * `toHost(point)`— because they are stored relative to their point. That is
 * also what makes them survive the layer being moved, scaled or rotated
 * without touching them.
 */

const AGARRE = 9
/** How close to the line the cursor has to be for the ghost point to appear. */
const AGARRE_LINEA = 14
/** Two clicks on the same point within this are a double click, in ms. */
const DOBLE_CLIC = 400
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
  const [pantalla, setPantalla] = useState<PathPoint[]>([])
  /** Where a point would be inserted if you clicked now (editing, over the line). */
  const [fantasma, setFantasma] = useState<
    { x: number; y: number; segmento: number; u: number } | null
  >(null)
  /** The point whose handles are shown. Only one at a time, as in any vector editor. */
  const [elegido, setElegido] = useState<number | null>(null)
  const gesto = useRef<{ i: number; clave: string } | null>(null)
  /** The last click on a point, to spot the double one. */
  const ultimoEnPunto = useRef<{ i: number; t: number } | null>(null)
  /** A handle being dragged: which point, which side, and where it started. */
  const gestoTirador = useRef<{
    i: number
    lado: 'in' | 'out'
    clave: string
    base: { hIn: { x: number; y: number }; hOut: { x: number; y: number } }
  } | null>(null)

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
      const nuevos: PathPoint[] = pts.map((p) => {
        const base = engine.shapePointToHost(id, p) ?? { x: 0, y: 0 }
        // A handle is a VECTOR, so it is converted as the difference between
        // its tip and its point: that way it inherits the layer's rotation and
        // scale without inheriting its position twice.
        const vector = (h?: { x: number; y: number }) => {
          if (!h) return undefined
          const punta = engine.shapePointToHost(id, { x: p.x + h.x, y: p.y + h.y })
          return punta ? { x: punta.x - base.x, y: punta.y - base.y } : undefined
        }
        return { x: base.x, y: base.y, hIn: vector(p.hIn), hOut: vector(p.hOut) }
      })
      const firma = nuevos
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.hIn?.x.toFixed(1) ?? '-'},${p.hIn?.y.toFixed(1) ?? '-'},${p.hOut?.x.toFixed(1) ?? '-'},${p.hOut?.y.toFixed(1) ?? '-'}`)
        .join(' ')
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
      /*
        Two clicks on the same point: corner ⇄ automatic.

        It is counted by hand instead of using `onDoubleClick` because this very
        handler calls `preventDefault()` —it has to, or the drag selects text
        and the canvas gets the gesture too— and that stops the browser from
        ever producing the double click.
      */
      if (mode === 'edit') {
        const ahora = Date.now()
        const previo = ultimoEnPunto.current
        ultimoEnPunto.current = { i, t: ahora }
        if (previo && previo.i === i && ahora - previo.t < DOBLE_CLIC) {
          ultimoEnPunto.current = null
          setPathPoints(id, togglePointCorner(puntos, i))
          setElegido(i)
          return
        }
      }
      if (mode === 'edit') setElegido(i)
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
          const nuevos = insertPoint(puntos, fantasma.segmento, local, {
            cerrado,
            suavizado,
            u: fantasma.u,
          })
          setPathPoints(id, nuevos)
          setFantasma(null)
          setElegido(fantasma.segmento + 1)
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
        setFantasma({
          x: cerca.punto.x,
          y: cerca.punto.y,
          segmento: cerca.segmento,
          u: cerca.u,
        })
      }
      return
    }
    const local = engineRef.current?.shapePointFromClient(id, e.clientX, e.clientY)
    if (!local) return
    setPathPoints(
      id,
      // Only the position: the handles are relative, so they travel with the
      // point. Writing `local` whole would wipe them out on the first drag.
      puntos.map((q, j): PathPoint => (j === g.i ? { ...q, x: local.x, y: local.y } : q)),
      g.clave,
    )
  }

  /**
   * Grabbing a handle. If the point was automatic, what it HAD is written down
   * first (both handles), so the curve carries on from where it was instead of
   * jumping.
   */
  const onDownTirador = (e: React.PointerEvent<SVGElement>, i: number, lado: 'in' | 'out') => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    gestoTirador.current = {
      i,
      lado,
      clave: `path:${id}:tirador:${++gestos}`,
      base: handlesAuto(puntos, cerrado, suavizado, i),
    }
    ;(e.currentTarget as SVGElement).setPointerCapture(e.pointerId)
  }

  const onMoveTirador = (e: React.PointerEvent<SVGElement>) => {
    const g = gestoTirador.current
    if (!g) return
    e.stopPropagation()
    const punta = engineRef.current?.shapePointFromClient(id, e.clientX, e.clientY)
    const punto = puntos[g.i]
    if (!punta || !punto) return
    setPathPoints(
      id,
      setHandle(
        puntos,
        g.i,
        g.lado,
        { x: punta.x - punto.x, y: punta.y - punto.y },
        e.altKey,
        g.base,
      ),
      g.clave,
    )
  }

  const onUpTirador = (e: React.PointerEvent<SVGElement>) => {
    if (!gestoTirador.current) return
    e.stopPropagation()
    gestoTirador.current = null
    const el = e.currentTarget as SVGElement
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  }

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    gesto.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  /*
    The handles that are shown: those of the selected point, and only while
    editing. A point that has never been touched has none written down, so the
    ones the curve is ALREADY using are shown — that is what you grab to shape
    it for the first time.

    They are worked out over the on-screen points, which is legitimate because
    the transform from the layer to the screen is affine: a cubic survives it
    and so do its controls.
  */
  const tiradores =
    mode === 'edit' && elegido !== null && pantalla[elegido] && pantalla.length > 1
      ? (() => {
          const p = pantalla[elegido]
          const auto = handlesAuto(pantalla, cerrado, suavizado, elegido)
          return {
            i: elegido,
            p,
            hIn: p.hIn ?? auto.hIn,
            hOut: p.hOut ?? auto.hOut,
          }
        })()
      : null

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
        {tiradores && (
          <g className="path-handles">
            {(['in', 'out'] as const).map((lado) => {
              const h = lado === 'in' ? tiradores.hIn : tiradores.hOut
              const punta = { x: tiradores.p.x + h.x, y: tiradores.p.y + h.y }
              return (
                <g key={lado}>
                  <line
                    className="path-handle-line"
                    x1={tiradores.p.x}
                    y1={tiradores.p.y}
                    x2={punta.x}
                    y2={punta.y}
                  />
                  <circle
                    className="path-handle"
                    cx={punta.x}
                    cy={punta.y}
                    r={5}
                    onPointerDown={(e) => onDownTirador(e, tiradores.i, lado)}
                    onPointerMove={onMoveTirador}
                    onPointerUp={onUpTirador}
                    onPointerCancel={onUpTirador}
                  />
                </g>
              )
            })}
          </g>
        )}
        {pantalla.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === 0 && mode === 'draw' && pantalla.length >= 3 ? 7 : 5}
            className={`path-point${i === 0 ? ' primero' : ''}${
              mode === 'edit' && i === elegido ? ' elegido' : ''
            }${esManual(puntos[i]) ? ' manual' : ''}`}
          />
        ))}
      </svg>
      <p className="path-help">
        {mode === 'draw'
          ? t('Clic: añadir punto · clic en el primero: cerrar · ⌫ quita el último · Intro o doble clic: terminar')
          : t('Arrastra los puntos y sus tiradores · ⌥ arrastrando rompe la curva · doble clic: esquina ⇄ curva · clic en la línea añade un punto · ⌥ clic quita uno · clic fuera, Intro o Esc: terminar')}
      </p>
    </div>
  )
}
