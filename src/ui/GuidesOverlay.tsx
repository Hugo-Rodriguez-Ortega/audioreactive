import { useEffect, useState } from 'react'
import { engineRef } from '../engine/VisualEngine'
import { snapLines } from '../engine/canvasDrag'
import { tracks } from '../engine/snap'
import { useStore } from '../store/useStore'

/**
 * Margin, grid and the magnet's lines, drawn ON TOP of the canvas in SVG, like
 * the selection frame and for the same reason: the engine never knows about
 * them, so no export, thumbnail or recording can contain them.
 */
export function GuidesOverlay() {
  const guides = useStore((s) => s.guides)
  const format = useStore((s) => s.format)
  const [view, setView] = useState('')

  // The view (zoom, pan, resize) and the magnet's lines, read once per frame;
  // React only repaints when something moved.
  useEffect(() => {
    let id = requestAnimationFrame(function tick() {
      id = requestAnimationFrame(tick)
      const r = engineRef.current?.stageRect()
      setView(r ? JSON.stringify([r.x, r.y, r.k, snapLines.x, snapLines.y]) : '')
    })
    return () => cancelAnimationFrame(id)
  }, [])

  if (!view) return null
  const [x, y, k, lineX, lineY] = JSON.parse(view) as [number, number, number, number | null, number | null]
  if (!guides.grid && lineX === null && lineY === null) return null

  const { width, height } = format
  const { margin, gutter } = guides
  const inside = 2 * margin < Math.min(width, height)
  const band = (key: string, bx: number, by: number, w: number, h: number) => (
    <rect key={key} className="band" x={x + bx * k} y={y + by * k} width={w * k} height={h * k} />
  )

  return (
    <svg className="guides-overlay" aria-hidden="true">
      {guides.grid && (
        <>
          {tracks(width, margin, guides.columns, gutter).map(([a, b]) =>
            band(`c${a}`, a, margin, b - a, height - 2 * margin),
          )}
          {tracks(height, margin, guides.rows, gutter).map(([a, b]) =>
            band(`r${a}`, margin, a, width - 2 * margin, b - a),
          )}
          {margin > 0 && inside && (
            <rect
              className="margin"
              x={x + margin * k}
              y={y + margin * k}
              width={(width - 2 * margin) * k}
              height={(height - 2 * margin) * k}
            />
          )}
        </>
      )}
      {lineX !== null && <line className="snap" x1={lineX} x2={lineX} y1="0" y2="100%" />}
      {lineY !== null && <line className="snap" y1={lineY} y2={lineY} x1="0" x2="100%" />}
    </svg>
  )
}
