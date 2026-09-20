import { useEffect, useRef, useState } from 'react'
import { engineRef } from '../engine/VisualEngine'
import { seleccionMovible } from '../engine/canvasDrag'
import { useStore } from '../store/useStore'
import { findNode } from '../store/tree'
import { TRANSFORM_PARAM_MAP } from '../store/transform'
import type { LayerTransform } from '../store/tree'

/**
 * The selection frame, drawn ON TOP of the canvas.
 *
 * It is SVG over the canvas and not inside PixiJS on purpose. Put into the
 * engine's tree it would have to be excluded by hand from every export — and
 * from the trails, and the masks, and the clipping textures — and forgetting it
 * in one single place would be enough for the frame to end up baked into a
 * video. Outside the render that cannot happen: the engine does not even know it
 * exists.
 *
 * It follows what is SEEN, not what the document says: the box is measured
 * against the matrix the last frame was painted with, so a node whose scale
 * hangs off the kick has a frame that pulses with it. The handles, on the other
 * hand, write the channel's BASE, just as dragging and the sliders do.
 */

type Quad = { id: string; points: { x: number; y: number }[] }

/**
 * The same, for a gesture over SEVERAL layers at once.
 *
 * It keeps each node's starting point because everything is written as an
 * ABSOLUTE value against it, never as an increment over what was written the
 * frame before: with increments, a slow drag would accumulate rounding and the
 * selection would drift away from the mouse.
 */
type GestoConjunto = {
  canal: keyof LayerTransform
  /**
   * One key per gesture, so two drags in a row are two history entries. With a
   * fixed key, undo would take back both at once.
   */
  clave: string
  /** The selection's centre on screen, frozen on grab: it is the pivot. */
  cx: number
  cy: number
  ref: number
  dirX: number
  dirY: number
  ang0: number
  nodos: {
    id: string
    /** The dragged channel's value when the gesture started. */
    base: number
    baseX: number
    baseY: number
    /** The node's centre RELATIVE to the pivot, in screen pixels. */
    ex: number
    ey: number
  }[]
}

/** What the handle being dragged is doing. */
type Gesto = {
  canal: keyof LayerTransform
  /** The node's centre on screen, frozen on grab: it is the pivot. */
  cx: number
  cy: number
  /** The channel's value when the gesture started. */
  base: number
  /** The initial distance (or projection), which the factor is measured against. */
  ref: number
  /** The side's direction, for the handles that stretch along one axis. */
  dirX: number
  dirY: number
  /** The mouse's initial angle around the centre (rotation only). */
  ang0: number
}

const centroDe = (p: { x: number; y: number }[]) => ({
  x: (p[0].x + p[1].x + p[2].x + p[3].x) / 4,
  y: (p[0].y + p[1].y + p[2].y + p[3].y) / 4,
})

const medio = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
})

const acotar = (v: number, canal: keyof LayerTransform) => {
  const def = TRANSFORM_PARAM_MAP[canal]
  return Math.max(def.min, Math.min(def.max, v))
}

/**
 * The box that wraps several boxes, aligned to the screen.
 *
 * With one layer the frame follows its rotation, because there is one rotation
 * to follow. With several there is no such thing —each one can be turned a
 * different way— so the frame is the upright rectangle that contains them all,
 * which is what Figma and Illustrator draw and what makes the handles mean
 * something.
 */
const envolvente = (quads: Quad[]): Quad => {
  const puntos = quads.flatMap((q) => q.points)
  const xs = puntos.map((p) => p.x)
  const ys = puntos.map((p) => p.y)
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  return {
    id: CONJUNTO,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  }
}

/** The id of the frame that wraps the whole selection; no node has it. */
const CONJUNTO = '__conjunto__'

let gestosConjunto = 0

/** A rounded signature: it only repaints if the box really moved. */
const firma = (quads: Quad[]) =>
  quads
    .map((q) => `${q.id}:${q.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}`)
    .join('|')

export function SelectionFrame() {
  const activo = useStore((s) => s.selectedLayerId)
  // With the pen running, the path's points are what you touch: the frame and
  // its handles would only get in the way.
  const conPluma = useStore((s) => s.pathEditing !== null)
  const [quads, setQuads] = useState<Quad[]>([])
  const gesto = useRef<Gesto | null>(null)
  const gestoConjunto = useRef<GestoConjunto | null>(null)

  /*
    It is re-measured every frame and the signature is compared before touching
    state. Without that comparison React would repaint the frame 60 times a
    second even with nothing moving; with it, a still montage costs no render.
  */
  useEffect(() => {
    let vivo = true
    let anterior = ''
    const tick = () => {
      if (!vivo) return
      requestAnimationFrame(tick)
      const engine = engineRef.current
      if (!engine) return
      const nuevos = engine.selectionQuads(seleccionMovible())
      const f = firma(nuevos)
      if (f === anterior) return
      anterior = f
      setQuads(nuevos)
    }
    requestAnimationFrame(tick)
    return () => {
      vivo = false
    }
  }, [])

  /**
   * The gesture over the WHOLE selection.
   *
   * Scaling a selection is not «scale each layer»: they also have to move apart
   * from the common centre, or four layers scaled by 1.5 come out the same size
   * as before with the gaps between them untouched. Each node therefore gets
   * two things in the same write — its channel and its position — which is also
   * what keeps the whole gesture as ONE history entry.
   */
  const empezarConjunto = (
    e: React.PointerEvent<SVGElement>,
    canal: keyof LayerTransform,
    punto: { x: number; y: number },
    centro: { x: number; y: number },
  ) => {
    e.stopPropagation()
    e.preventDefault()
    const layers = useStore.getState().layers
    const caja = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
    const cx = centro.x + caja.left
    const cy = centro.y + caja.top
    const px = punto.x + caja.left
    const py = punto.y + caja.top
    const dx = px - cx
    const dy = py - cy
    const largo = Math.hypot(dx, dy) || 1

    const nodos = quads
      .filter((q) => q.id !== CONJUNTO)
      .map((q) => {
        const nodo = findNode(layers, q.id)
        if (!nodo) return null
        const c = centroDe(q.points)
        return {
          id: q.id,
          base: nodo.transform[canal].base,
          baseX: nodo.transform.x.base,
          baseY: nodo.transform.y.base,
          ex: c.x + caja.left - cx,
          ey: c.y + caja.top - cy,
        }
      })
      .filter((n): n is NonNullable<typeof n> => n !== null)
    if (nodos.length === 0) return

    gestoConjunto.current = {
      canal,
      clave: `tr:conjunto:${++gestosConjunto}`,
      cx,
      cy,
      ref: largo,
      dirX: dx / largo,
      dirY: dy / largo,
      ang0: Math.atan2(dy, dx),
      nodos,
    }
    ;(e.currentTarget as SVGElement).setPointerCapture(e.pointerId)
  }

  const moverConjunto = (e: React.PointerEvent<SVGElement>) => {
    const g = gestoConjunto.current
    if (!g) return
    const engine = engineRef.current
    if (!engine) return
    const dx = e.clientX - g.cx
    const dy = e.clientY - g.cy

    if (g.canal === 'rotation') {
      const grados = ((Math.atan2(dy, dx) - g.ang0) * 180) / Math.PI
      const paso = e.shiftKey ? Math.round(grados / 15) * 15 : grados
      const rad = (paso * Math.PI) / 180
      const cos = Math.cos(rad)
      const sen = Math.sin(rad)
      useStore.getState().transformNodes(
        g.nodos.map((n) => {
          // Where its centre lands after turning around the common pivot.
          const nx = n.ex * cos - n.ey * sen
          const ny = n.ex * sen + n.ey * cos
          const d = engine.dragDelta(n.id, nx - n.ex, ny - n.ey)
          return {
            id: n.id,
            canales: {
              rotation: acotar(n.base + paso, 'rotation'),
              x: acotar(n.baseX + d.dx, 'x'),
              y: acotar(n.baseY + d.dy, 'y'),
            },
          }
        }),
        g.clave,
      )
      return
    }

    const avance = g.canal === 'scale' ? Math.hypot(dx, dy) : dx * g.dirX + dy * g.dirY
    const factor = Math.max(avance / g.ref, 0)
    // A side only pushes along ITS axis: the other one stays where it was.
    const ejeX = g.canal !== 'stretchY'
    const ejeY = g.canal !== 'stretchX'
    useStore.getState().transformNodes(
      g.nodos.map((n) => {
        const d = engine.dragDelta(
          n.id,
          ejeX ? n.ex * (factor - 1) : 0,
          ejeY ? n.ey * (factor - 1) : 0,
        )
        return {
          id: n.id,
          canales: {
            [g.canal]: acotar(n.base * factor, g.canal),
            x: acotar(n.baseX + d.dx, 'x'),
            y: acotar(n.baseY + d.dy, 'y'),
          },
        }
      }),
      g.clave,
    )
  }

  const soltarConjunto = (e: React.PointerEvent<SVGElement>) => {
    if (!gestoConjunto.current) return
    gestoConjunto.current = null
    const el = e.currentTarget as SVGElement
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  }

  const empezar = (
    e: React.PointerEvent<SVGElement>,
    canal: keyof LayerTransform,
    punto: { x: number; y: number },
    centro: { x: number; y: number },
  ) => {
    // Without this the gesture would reach the canvas too and the handle would
    // MOVE the layer as well as scaling it.
    e.stopPropagation()
    e.preventDefault()
    const nodo = activo ? findNode(useStore.getState().layers, activo) : null
    if (!nodo) return

    // The handle is grabbed in canvas-viewport coordinates, but the mouse is
    // read in window coordinates: the offset is kept so apples can be compared
    // with apples throughout the gesture.
    const caja = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
    const cx = centro.x + caja.left
    const cy = centro.y + caja.top
    const px = punto.x + caja.left
    const py = punto.y + caja.top

    const dx = px - cx
    const dy = py - cy
    const largo = Math.hypot(dx, dy) || 1
    gesto.current = {
      canal,
      cx,
      cy,
      base: nodo.transform[canal].base,
      ref: largo,
      dirX: dx / largo,
      dirY: dy / largo,
      ang0: Math.atan2(dy, dx),
    }
    ;(e.currentTarget as SVGElement).setPointerCapture(e.pointerId)
  }

  const mover = (e: React.PointerEvent<SVGElement>) => {
    const g = gesto.current
    if (!g) return
    const dx = e.clientX - g.cx
    const dy = e.clientY - g.cy
    const set = useStore.getState().setTransformBase

    if (g.canal === 'rotation') {
      const grados = ((Math.atan2(dy, dx) - g.ang0) * 180) / Math.PI
      const bruto = g.base + grados
      // ⇧ snaps to 15° steps: round angles do not happen by hand.
      set('rotation', acotar(e.shiftKey ? Math.round(bruto / 15) * 15 : bruto, 'rotation'))
      return
    }

    /*
      Scaling measures the DISTANCE to the centre; stretching measures only
      how far it advances along its side's direction. It is the difference
      between pulling a corner — which grows the whole thing — and pulling a
      side, which only widens it that way.
    */
    const avance =
      g.canal === 'scale' ? Math.hypot(dx, dy) : dx * g.dirX + dy * g.dirY
    const factor = avance / g.ref
    // Crossing the centre would give a negative factor and the layer would come
    // out flipped with no way back: the channel stops at its minimum.
    set(g.canal, acotar(g.base * Math.max(factor, 0), g.canal))
  }

  const soltar = (e: React.PointerEvent<SVGElement>) => {
    if (!gesto.current) return
    gesto.current = null
    const el = e.currentTarget as SVGElement
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  }

  if (quads.length === 0 || conPluma) return null

  /*
    With several layers marked, the handles belong to the WHOLE selection and
    not to the active one. Leaving them on the active layer was what made a
    corner scale only one of the four (Hugo, 2026-09-20): the frames said
    «these four» and the handles did something else.

    Each layer's own frame stays drawn, thinner, because it is what tells you
    what is marked when the layers are far apart and the wrapping box is huge.
  */
  const varias = quads.length > 1
  const principal = varias ? envolvente(quads) : quads.find((q) => q.id === activo)

  return (
    <svg className="selection-frame">
      {quads.map((q) => (
        <polygon
          key={q.id}
          className={`marco${!varias && q.id === activo ? ' activo' : ''}`}
          points={q.points.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      ))}
      {varias && principal && (
        <polygon
          className="marco conjunto"
          points={principal.points.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      )}

      {principal && (
        <Asas
          quad={principal}
          empezar={varias ? empezarConjunto : empezar}
          mover={varias ? moverConjunto : mover}
          soltar={varias ? soltarConjunto : soltar}
        />
      )}
    </svg>
  )
}

/**
 * The active node's handles.
 *
 * The corners scale (uniformly) and the sides stretch along their axis, which is
 * exactly the split the Placement channels already have: `scale`, `stretchX` and
 * `stretchY`. Rotation has no handle of its own — it happens OUTSIDE the
 * corners, in an invisible zone drawn BEFORE them so that, where they overlap,
 * the scaling handle wins.
 */
function Asas({
  quad,
  empezar,
  mover,
  soltar,
}: {
  quad: Quad
  empezar: (
    e: React.PointerEvent<SVGElement>,
    canal: keyof LayerTransform,
    punto: { x: number; y: number },
    centro: { x: number; y: number },
  ) => void
  mover: (e: React.PointerEvent<SVGElement>) => void
  soltar: (e: React.PointerEvent<SVGElement>) => void
}) {
  const [tl, tr, br, bl] = quad.points
  const centro = centroDe(quad.points)

  // The sides, in the node's LOCAL semantics: top and bottom stretch in Y, left
  // and right in X. That way the split does not depend on how it is rotated.
  const lados: { p: { x: number; y: number }; canal: keyof LayerTransform }[] = [
    { p: medio(tl, tr), canal: 'stretchY' },
    { p: medio(tr, br), canal: 'stretchX' },
    { p: medio(br, bl), canal: 'stretchY' },
    { p: medio(bl, tl), canal: 'stretchX' },
  ]

  /** The rotation point: the corner, pushed 16 px outwards from the centre. */
  const fuera = (p: { x: number; y: number }) => {
    const dx = p.x - centro.x
    const dy = p.y - centro.y
    const d = Math.hypot(dx, dy) || 1
    return { x: p.x + (dx / d) * 16, y: p.y + (dy / d) * 16 }
  }

  /*
    The key is the handle's PLACE (corner 0, side 2…), never its coordinates.
    With a key that depends on the position, moving the handle destroys and
    recreates it — and the pointer capture goes with it, so the gesture would be
    cut off on the first pixel of the drag.
  */
  const asa = (
    clave: string,
    p: { x: number; y: number },
    canal: keyof LayerTransform,
    clase: string,
    r: number,
  ) => (
    <circle
      key={clave}
      className={clase}
      cx={p.x}
      cy={p.y}
      r={r}
      onPointerDown={(e) => empezar(e, canal, p, centro)}
      onPointerMove={mover}
      onPointerUp={soltar}
      onPointerCancel={soltar}
    />
  )

  return (
    <>
      {[tl, tr, br, bl].map((p, i) => asa(`girar-${i}`, fuera(p), 'rotation', 'asa-girar', 11))}
      {lados.map(({ p, canal }, i) => asa(`lado-${i}`, p, canal, 'asa asa-lado', 5))}
      {[tl, tr, br, bl].map((p, i) => asa(`esquina-${i}`, p, 'scale', 'asa asa-esquina', 5))}
    </>
  )
}
