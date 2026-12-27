import { t } from '../i18n'
import { useEffect, useRef } from 'react'
import { effectLevels, effectRaw } from '../engine/levels'
import type { Shape } from '../store/useStore'
import { subscribeTick } from './clock'

const HEIGHT = 72 // CSS px (must match the CSS)
const SECONDS = 3 // the time window on screen

/**
 * An oscilloscope of an effect's response.
 *
 * It draws TWO lines over the last few seconds: the raw signal going in (grey)
 * and the shaped one coming out (purple). The five controls for attack, decay,
 * curve, threshold and gain are invisible without this: here you see at once
 * that a short attack spikes, that a long decay leaves a trail, or that the
 * threshold is cutting the whole signal off.
 *
 * It draws on its own rAF and never goes through React state: this is 60 frames
 * per second, and repainting the panel at that rate is more than anyone can
 * take.
 */
export function ResponseScope({ id, shape }: { id: string; shape: Shape }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Live values are read from the ref so the loop does not depend on props.
  const shapeRef = useRef(shape)
  shapeRef.current = shape

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const raw: number[] = []
    const shaped: number[] = []
    let cssW = 0

    function resize() {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      cssW = rect.width
      canvas.width = Math.round(rect.width * dpr)
      canvas.height = Math.round(HEIGHT * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    // How many samples fit: one per frame at 60 fps.
    const samples = Math.round(SECONDS * 60)

    function line(values: number[], color: string, width: number) {
      ctx.beginPath()
      values.forEach((v, i) => {
        const x = (i / (samples - 1)) * cssW
        const y = HEIGHT - 2 - v * (HEIGHT - 6)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    }

    function draw() {
      raw.push(effectRaw.get(id) ?? 0)
      shaped.push(effectLevels.get(id) ?? 0)
      while (raw.length > samples) raw.shift()
      while (shaped.length > samples) shaped.shift()

      ctx.clearRect(0, 0, cssW, HEIGHT)

      const { mode, threshold } = shapeRef.current
      // The threshold, where it really cuts. In beat mode it is not a cut but
      // the sharpness required, so it is not drawn there.
      if (mode === 'follow' && threshold > 0) {
        const y = HEIGHT - 2 - threshold * (HEIGHT - 6)
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'
        ctx.setLineDash([3, 3])
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(cssW, y)
        ctx.stroke()
        ctx.setLineDash([])
      }

      line(raw, 'rgba(255,255,255,0.28)', 1)
      line(shaped, '#8b5cf6', 1.75)

    }

    const baja = subscribeTick(draw)
    return () => {
      baja()
      window.removeEventListener('resize', resize)
    }
  }, [id])

  return (
    <div className="scope">
      <canvas ref={canvasRef} className="scope-canvas" />
      <div className="scope-legend">
        <span className="scope-raw">{t('— entra')}</span>
        <span className="scope-shaped">{t('— sale')}</span>
      </div>
    </div>
  )
}
