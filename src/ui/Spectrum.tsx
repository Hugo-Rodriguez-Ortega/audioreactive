import { useEffect, useRef } from 'react'
import { audioEngine, FREQ_MIN, FREQ_MAX } from '../engine/audio'
import type { Band } from '../store/useStore'

const HEIGHT = 130 // alto en px CSS (debe coincidir con el CSS)
const HANDLE_HIT = 9 // margen de agarre de las asas (px)
const MIN_WIDTH = 0.02 // ancho mínimo de la selección en espacio normalizado

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

// Eje logarítmico: 0..1 <-> frecuencia (Hz).
const normFromFreq = (f: number) =>
  Math.log(f / FREQ_MIN) / Math.log(FREQ_MAX / FREQ_MIN)
const freqFromNorm = (n: number) =>
  FREQ_MIN * Math.pow(FREQ_MAX / FREQ_MIN, clamp(n, 0, 1))

const fmtHz = (f: number) =>
  f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)}k` : `${Math.round(f)}`

type DragMode = 'low' | 'high' | 'move' | null

interface SpectrumProps {
  band: Band
  onChange: (band: Band, coalesce: boolean) => void
}

/**
 * Analizador de espectro con selector de banda arrastrable.
 *
 * Dibuja el espectro en vivo (eje de frecuencias logarítmico) y una región
 * que el usuario ajusta: asas en los bordes para estrechar/ampliar y arrastre
 * central para mover. La energía dentro de esa región es la señal que modula
 * el efecto. La banda y su callback llegan por props (uno por efecto).
 *
 * El eje logarítmico no es decorativo: es el MISMO reparto con el que `energyOf`
 * pesa los bins al medir la banda. Lo que se ve y lo que se mide tienen que ser
 * la misma cosa, o la banda se ajusta contra una curva que miente.
 */
export function Spectrum({ band, onChange }: SpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Refs para que el bucle de dibujo (deps []) vea siempre el valor actual.
  const bandRef = useRef(band)
  bandRef.current = band
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const drag = useRef<{
    mode: DragMode
    startN: number
    nLow0: number
    nHigh0: number
  }>({ mode: null, startN: 0, nLow0: 0, nHigh0: 0 })

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const spectrum = new Uint8Array(new ArrayBuffer(audioEngine.binCount))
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

    function draw() {
      const band = bandRef.current
      audioEngine.readSpectrum(spectrum)
      const hzPerBin = audioEngine.sampleRate / 2 / spectrum.length

      ctx.clearRect(0, 0, cssW, HEIGHT)

      // Rejilla de referencia (100 Hz, 1k, 10k).
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'
      ctx.fillStyle = 'rgba(255,255,255,0.25)'
      ctx.font = '10px system-ui, sans-serif'
      ctx.lineWidth = 1
      for (const f of [100, 1000, 10000]) {
        const x = normFromFreq(f) * cssW
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, HEIGHT)
        ctx.stroke()
        ctx.fillText(fmtHz(f), x + 3, HEIGHT - 4)
      }

      // Curva del espectro (área rellena).
      //
      // Cada columna de píxel promedia TODOS los bins que le tocan, no el que
      // cae en su centro. En un eje logarítmico la parte alta comprime decenas
      // de bins en un píxel: quedarse con uno solo no dibuja el espectro, lo
      // muestrea al azar, y los agudos salían parpadeando y perdiendo picos
      // según qué bin tocara ese fotograma. Con la ventana de 4096 hay cuatro
      // veces más bins por columna, así que el efecto es cuatro veces peor.
      //
      // Y sobre todo: `energyOf` promedia esos mismos bins para medir la banda.
      // Si el dibujo enseñara uno suelto, el usuario estaría ajustando la banda
      // contra una curva que no es la que se mide.
      ctx.beginPath()
      ctx.moveTo(0, HEIGHT)
      const ultimoBin = spectrum.length - 1
      for (let x = 0; x <= cssW; x++) {
        const desde = freqFromNorm(x / cssW)
        const hasta = freqFromNorm((x + 1) / cssW)
        const primero = Math.min(ultimoBin, Math.round(desde / hzPerBin))
        const ultimo = Math.min(ultimoBin, Math.round(hasta / hzPerBin))
        let v = spectrum[primero]
        if (ultimo > primero) {
          let suma = 0
          for (let i = primero; i <= ultimo; i++) suma += spectrum[i]
          v = suma / (ultimo - primero + 1)
        }
        const y = HEIGHT - (v / 255) * HEIGHT
        ctx.lineTo(x, y)
      }
      ctx.lineTo(cssW, HEIGHT)
      ctx.closePath()
      ctx.fillStyle = 'rgba(139,92,246,0.35)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(196,181,253,0.9)'
      ctx.lineWidth = 1.5
      ctx.stroke()

      // Región de selección.
      const xLow = normFromFreq(band.low) * cssW
      const xHigh = normFromFreq(band.high) * cssW
      ctx.fillStyle = 'rgba(232,226,208,0.10)'
      ctx.fillRect(xLow, 0, xHigh - xLow, HEIGHT)
      ctx.strokeStyle = '#e8e2d0'
      ctx.lineWidth = 2
      for (const x of [xLow, xHigh]) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, HEIGHT)
        ctx.stroke()
      }
      // Etiquetas de los bordes.
      ctx.fillStyle = '#e8e2d0'
      ctx.font = '11px system-ui, sans-serif'
      ctx.fillText(`${fmtHz(band.low)}`, xLow + 4, 13)
      const hiLabel = `${fmtHz(band.high)}`
      ctx.fillText(hiLabel, xHigh - ctx.measureText(hiLabel).width - 4, 13)

      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)

    // --- Interacción ---
    function xToN(clientX: number) {
      const rect = canvas.getBoundingClientRect()
      return clamp((clientX - rect.left) / rect.width, 0, 1)
    }

    function onDown(e: PointerEvent) {
      const band = bandRef.current
      const n = xToN(e.clientX)
      const x = n * cssW
      const xLow = normFromFreq(band.low) * cssW
      const xHigh = normFromFreq(band.high) * cssW

      let mode: DragMode = null
      if (Math.abs(x - xLow) <= HANDLE_HIT) mode = 'low'
      else if (Math.abs(x - xHigh) <= HANDLE_HIT) mode = 'high'
      else if (x > xLow && x < xHigh) mode = 'move'

      if (!mode) return
      drag.current = {
        mode,
        startN: n,
        nLow0: normFromFreq(band.low),
        nHigh0: normFromFreq(band.high),
      }
      canvas.setPointerCapture(e.pointerId)
    }

    function onMove(e: PointerEvent) {
      const d = drag.current
      if (!d.mode) return
      const setBand = onChangeRef.current
      const band = bandRef.current
      const n = xToN(e.clientX)

      if (d.mode === 'low') {
        const nLow = clamp(n, 0, normFromFreq(band.high) - MIN_WIDTH)
        setBand({ low: freqFromNorm(nLow), high: band.high }, true)
      } else if (d.mode === 'high') {
        const nHigh = clamp(n, normFromFreq(band.low) + MIN_WIDTH, 1)
        setBand({ low: band.low, high: freqFromNorm(nHigh) }, true)
      } else {
        const width = d.nHigh0 - d.nLow0
        const nLow = clamp(d.nLow0 + (n - d.startN), 0, 1 - width)
        setBand({ low: freqFromNorm(nLow), high: freqFromNorm(nLow + width) }, true)
      }
    }

    function onUp(e: PointerEvent) {
      drag.current.mode = null
      canvas.releasePointerCapture(e.pointerId)
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
    }
  }, [])

  return <canvas ref={canvasRef} className="spectrum-canvas" />
}
