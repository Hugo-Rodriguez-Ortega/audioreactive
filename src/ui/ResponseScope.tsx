import { useEffect, useRef } from 'react'
import { effectLevels, effectRaw } from '../engine/levels'
import type { Shape } from '../store/useStore'

const HEIGHT = 72 // px CSS (debe coincidir con el CSS)
const SECONDS = 3 // ventana de tiempo que se ve

/**
 * Osciloscopio de la respuesta de un efecto.
 *
 * Dibuja DOS líneas sobre los últimos segundos: la señal cruda que entra (gris)
 * y la que sale ya moldeada (morada). Los cinco mandos de ataque, caída, curva,
 * umbral y ganancia son invisibles sin esto: aquí se ve al momento que un
 * ataque corto hace pico, que una caída larga deja rastro o que el umbral está
 * cortando la señal entera.
 *
 * Se dibuja con su propio rAF y sin pasar por el estado de React: son 60
 * fotogramas por segundo y repintar el panel a ese ritmo no lo aguanta nadie.
 */
export function ResponseScope({ id, shape }: { id: string; shape: Shape }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Los valores vivos se leen del ref para que el bucle no dependa de props.
  const shapeRef = useRef(shape)
  shapeRef.current = shape

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const raw: number[] = []
    const shaped: number[] = []
    let cssW = 0
    let raf = 0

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

    // Cuántas muestras caben: una por fotograma a 60 fps.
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
      // El umbral, donde de verdad corta. En modo golpe no es un corte sino la
      // brusquedad exigida, así que ahí no se pinta.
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

      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [id])

  return (
    <div className="scope">
      <canvas ref={canvasRef} className="scope-canvas" />
      <div className="scope-legend">
        <span className="scope-raw">— entra</span>
        <span className="scope-shaped">— sale</span>
      </div>
    </div>
  )
}
