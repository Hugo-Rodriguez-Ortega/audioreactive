import { useRef, useState } from 'react'
import { useStore, type Lfo, type LfoPoint } from '../store/useStore'
import { customWave, lfoPhase } from '../engine/lfo'
import { audioEngine } from '../engine/audio'
import { useTick } from './clock'

/**
 * Editor de la curva de un LFO dibujado a mano (punto 9 del plan, 2026-09-19).
 *
 * El recuadro es UN ciclo: de izquierda a derecha la fase (0 → 1) y de abajo
 * arriba el valor (0 → 1). La curva sigue siendo una función del tiempo de
 * canción —puntos interpolados, repetidos en cada ciclo—, que es la condición
 * que hace que pausar, el scrub y el export sigan coincidiendo.
 *
 *  - Arrastrar un punto lo mueve (sin pasar a sus vecinos, o la curva se
 *    doblaría hacia atrás).
 *  - Arrastrar en vacío DIBUJA: lo que se barre se sustituye por el trazo.
 *  - Doble clic en un punto lo quita (quedan al menos dos).
 *
 * Un gesto es una entrada del historial: el trazo entero se deshace de una vez.
 */

const ANCHO = 240
const ALTO = 90
const AGARRE = 7
/** Cada cuánto se toma un punto al dibujar (en fase): 48 por ciclo. */
const PASO_TRAZO = 1 / 48

const acotar = (v: number) => Math.max(0, Math.min(1, v))
let gestos = 0

export function LfoCurveEditor({ lfo }: { lfo: Lfo }) {
  const setLfo = useStore((s) => s.setLfo)
  const tempo = useStore((s) => s.tempo)
  const puntos = lfo.points ?? []
  const svg = useRef<SVGSVGElement>(null)
  const gesto = useRef<
    | { tipo: 'punto'; i: number }
    | { tipo: 'trazo'; desde: number; hasta: number; trazo: LfoPoint[] }
    | null
  >(null)

  // Por dónde va el ciclo AHORA: un punto que recorre la curva.
  const [fase, setFase] = useState(0)
  useTick(() => {
    const f = lfoPhase(lfo, tempo, audioEngine.currentTime)
    if (Math.abs(f - fase) > 0.004) setFase(f)
  })

  const aPantalla = (p: LfoPoint) => ({ x: p.x * ANCHO, y: (1 - p.y) * ALTO })
  const enCurva = (e: React.PointerEvent): LfoPoint => {
    const caja = svg.current!.getBoundingClientRect()
    return {
      x: acotar((e.clientX - caja.left) / caja.width),
      y: acotar(1 - (e.clientY - caja.top) / caja.height),
    }
  }
  // Todo el gesto es UNA entrada del historial, y el siguiente gesto, otra.
  const clave = useRef('')
  const guardar = (nuevos: LfoPoint[]) => setLfo(lfo.id, { points: nuevos }, clave.current)

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = enCurva(e)
    const caja = svg.current!.getBoundingClientRect()
    const i = puntos.findIndex((q) => {
      const s = aPantalla(q)
      return Math.hypot(s.x - p.x * ANCHO, s.y - (1 - p.y) * ALTO) <= AGARRE * (ANCHO / caja.width)
    })
    svg.current!.setPointerCapture(e.pointerId)
    clave.current = `lfo:${lfo.id}:curva:${++gestos}`
    if (i >= 0) {
      gesto.current = { tipo: 'punto', i }
      return
    }
    gesto.current = { tipo: 'trazo', desde: p.x, hasta: p.x, trazo: [p] }
    pintarTrazo()
  }

  /** Sustituye lo barrido por el trazo, conservando lo de fuera. */
  function pintarTrazo() {
    const g = gesto.current
    if (!g || g.tipo !== 'trazo') return
    const a = Math.min(g.desde, g.hasta)
    const b = Math.max(g.desde, g.hasta)
    const fuera = puntos.filter((q) => q.x < a - 1e-6 || q.x > b + 1e-6)
    const nuevos = [...fuera, ...g.trazo].sort((m, n) => m.x - n.x)
    const unicos: LfoPoint[] = []
    for (const q of nuevos) {
      if (unicos.length && Math.abs(unicos[unicos.length - 1].x - q.x) < 1e-4) continue
      unicos.push(q)
    }
    if (unicos.length >= 2) guardar(unicos)
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gesto.current
    if (!g) return
    const p = enCurva(e)
    if (g.tipo === 'punto') {
      const antes = puntos[g.i - 1]
      const despues = puntos[g.i + 1]
      const x = Math.max(antes ? antes.x + 0.005 : 0, Math.min(despues ? despues.x - 0.005 : 1, p.x))
      guardar(puntos.map((q, j) => (j === g.i ? { x, y: p.y } : q)))
      return
    }
    // Un punto cada PASO_TRAZO de fase: el ratón manda muchos más eventos de
    // los que hacen falta para describir la curva.
    const ultimo = g.trazo[g.trazo.length - 1]
    if (Math.abs(p.x - ultimo.x) < PASO_TRAZO) return
    g.trazo.push(p)
    g.desde = Math.min(g.desde, p.x)
    g.hasta = Math.max(g.hasta, p.x)
    pintarTrazo()
  }

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    gesto.current = null
    if (svg.current?.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId)
  }

  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const caja = svg.current!.getBoundingClientRect()
    const x = (e.clientX - caja.left) * (ANCHO / caja.width)
    const y = (e.clientY - caja.top) * (ALTO / caja.height)
    const i = puntos.findIndex((q) => {
      const s = aPantalla(q)
      return Math.hypot(s.x - x, s.y - y) <= AGARRE
    })
    if (i >= 0 && puntos.length > 2) setLfo(lfo.id, { points: puntos.filter((_, j) => j !== i) })
  }

  // La curva, muestreada: así se ve también el tramo que cruza el final.
  const trazo = Array.from({ length: 97 }, (_, k) => {
    const x = k / 96
    const s = aPantalla({ x, y: customWave(puntos, x) })
    return `${k === 0 ? 'M' : 'L'}${s.x.toFixed(1)},${s.y.toFixed(1)}`
  }).join(' ')
  const cursor = aPantalla({ x: fase, y: customWave(puntos, fase) })

  return (
    <svg
      ref={svg}
      className="lfo-curve"
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={onDoubleClick}
      role="img"
      aria-label="Curva del LFO: arrastra para dibujar"
    >
      <line x1="0" y1={ALTO / 2} x2={ANCHO} y2={ALTO / 2} className="lfo-curve-mid" />
      <path d={trazo} className="lfo-curve-line" />
      {puntos.map((q, i) => {
        const s = aPantalla(q)
        return <circle key={i} cx={s.x} cy={s.y} r={3} className="lfo-curve-point" />
      })}
      <circle cx={cursor.x} cy={cursor.y} r={4} className="lfo-curve-now" />
    </svg>
  )
}
