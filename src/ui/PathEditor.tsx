import { useEffect, useRef, useState } from 'react'
import { useStore, type Layer, type PathPoint } from '../store/useStore'
import { findNode } from '../store/tree'
import { engineRef } from '../engine/VisualEngine'

/**
 * La pluma: dibujar y editar un TRAZADO sobre el lienzo (2026-09-19).
 *
 * Es una capa SVG encima del lienzo, como el marco de selección, y por el mismo
 * motivo: fuera del render no puede acabar dentro de un vídeo exportado.
 *
 * Dibujando: cada clic pone un punto donde cae —aunque la capa esté movida,
 * girada o dentro de un grupo, la conversión la hace el motor—; clic en el
 * primero lo cierra; Intro, Esc o doble clic terminan; ⌫ quita el último.
 * Editando: los puntos se arrastran, ⌥ clic quita uno, y un clic fuera, Intro
 * o Esc terminan. Cada punto nuevo y cada arrastre son una entrada del
 * historial.
 *
 * Sin tiradores de Bézier a propósito: el «Suavizado» hace que la curva pase
 * por los puntos, que es lo que se espera al marcarlos, y una capa de mandos
 * más que aprender no aportaba nada a una línea que va a moverse con la música.
 */

const AGARRE = 9
let gestos = 0

export function PathEditor({ id, mode }: { id: string; mode: 'draw' | 'edit' }) {
  const puntos = useStore((s) => {
    const n = findNode(s.layers, id)
    return n && n.kind === 'layer' ? ((n as Layer).shape?.points ?? null) : null
  })
  const setPathPoints = useStore((s) => s.setPathPoints)
  const setPathEditing = useStore((s) => s.setPathEditing)
  const [pantalla, setPantalla] = useState<{ x: number; y: number }[]>([])
  const gesto = useRef<{ i: number; clave: string } | null>(null)

  // Los puntos en pantalla, remedidos cada fotograma: la capa puede moverse
  // (colocación modulada, zoom de la vista) mientras se edita.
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
    // Dos clics seguidos en el mismo sitio (el doble clic) dejan un punto
    // repetido que no dibuja nada: fuera.
    const limpios = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.3)
    if (limpios.length !== pts.length) st.setPathPoints(id, limpios)
    // Un trazado de menos de dos puntos no es nada: se quita en vez de dejar
    // una capa invisible en el panel.
    if (mode === 'draw' && limpios.length < 2) st.removeNode(id)
    setPathEditing(null)
  }

  // El teclado, en fase de CAPTURA: así ⌫ quita el último punto en vez de
  // llegar al atajo global que borra la capa entera.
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
        // Clic en el primero: se cierra y se termina.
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
      terminar()
      return
    }
    const local = engineRef.current?.shapePointFromClient(id, e.clientX, e.clientY)
    if (local) setPathPoints(id, [...puntos, local])
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesto.current
    if (!g) return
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
        onDoubleClick={() => mode === 'draw' && terminar()}
      >
        {pantalla.length > 1 && (
          <polyline className="path-guide" points={pantalla.map((p) => `${p.x},${p.y}`).join(' ')} />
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
          : 'Arrastra los puntos · ⌥ clic quita uno · clic fuera, Intro o Esc: terminar'}
      </p>
    </div>
  )
}
