import { useEffect, useRef, useState } from 'react'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { useStore, selectedLayer } from '../store/useStore'
import { MIN_SPAN, snapToBeat } from '../store/nodeSpan'
import { isGroup, type LayerNode } from '../store/tree'

/**
 * Los instantes con keyframe de un nodo, en todos sus mandos numéricos
 * (colocación, efectos, forma y texto), sin repetir.
 */
function keyTimes(node: LayerNode): number[] {
  const tiempos = new Set<number>()
  const mirar = (p: { kind: string; keys?: { t: number }[] }) => {
    if (p.kind === 'number') for (const k of p.keys ?? []) tiempos.add(Math.round(k.t * 1000) / 1000)
  }
  Object.values(node.transform).forEach(mirar)
  for (const fx of node.effects) Object.values(fx.params).forEach(mirar)
  if (!isGroup(node)) {
    if (node.shape) Object.values(node.shape.params).forEach(mirar)
    if (node.text) Object.values(node.text.params).forEach(mirar)
  }
  return [...tiempos].sort((a, b) => a - b)
}
import { useTick } from './clock'
import { togglePlayback } from './transport'
import { RecordButton } from './RecordButton'
import './live.css'

const HANDLE_HIT = 10 // margen de agarre de los corchetes (px)
const MIN_LOOP = 0.15 // duración mínima de la región (s)

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

function fmtTime(t: number): string {
  if (!isFinite(t) || t < 0) return '0:00'
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

type DragMode = 'in' | 'out' | 'scrub' | 'spanIn' | 'spanOut' | 'key' | null

/** Gestos de arrastrar rombos: uno por gesto, para deshacerlo de una vez. */
let gestosClave = 0

/** Qué está entrando en directo y desde cuándo. */
function LiveStrip() {
  const live = useStore((s) => s.live)
  const tiempo = useRef<HTMLSpanElement>(null)
  // El contador va por el reloj central y escribe en el DOM: repintar la barra
  // entera por React en cada fotograma no aporta nada.
  useTick(() => {
    if (tiempo.current) tiempo.current.textContent = fmtTime(audioEngine.liveElapsed)
  })

  if (live.status === 'on') {
    return (
      <div className="live-strip on">
        <span className="live-dot">●</span>EN DIRECTO · <span ref={tiempo}>0:00</span> · {live.label}
      </div>
    )
  }
  return (
    <div className={`live-strip ${live.status}`}>
      {live.status === 'requesting'
        ? 'Abriendo la entrada en directo…'
        : live.status === 'error'
          ? 'Directo cortado · vuelve a activarlo en el panel Audio'
          : 'Directo parado · actívalo en el panel Audio'}
    </div>
  )
}

/**
 * Barra de transporte: play/pausa + línea de tiempo con corchetes de bucle.
 *
 * Los corchetes delimitan la región que suena: al llegar al corchete de salida
 * la reproducción vuelve al de entrada. Arrastrar un corchete activa el bucle;
 * el botón ⟲ lo desactiva sin perder la selección.
 */
export function Timeline() {
  const audioName = useStore((s) => s.audioName)
  const isPlaying = useStore((s) => s.isPlaying)
  const enDirecto = useStore((s) => s.audioSource === 'live')
  const loopEnabled = useStore((s) => s.loopEnabled)
  const setLoopEnabled = useStore((s) => s.setLoopEnabled)
  const loopStart = useStore((s) => s.loopStart)
  const loopEnd = useStore((s) => s.loopEnd)
  const setLoopRange = useStore((s) => s.setLoopRange)

  const duration = useStore((s) => s.duration)
  const setDuration = useStore((s) => s.setDuration)
  const isExporting = useStore((s) => s.isExporting)
  // El tramo de la capa seleccionada (punto 8 del plan): se dibuja encima de la
  // barra y sus bordes se arrastran. Solo el de la seleccionada, para no llenar
  // la barra de rayas que no se sabe de quién son.
  const nodo = useStore(selectedLayer)
  const span = nodo?.span ?? null
  const setNodeSpan = useStore((s) => s.setNodeSpan)
  const moveNodeKeys = useStore((s) => s.moveNodeKeys)
  const copyNodeKeys = useStore((s) => s.copyNodeKeys)
  /** El rombo que se arrastra: dónde está ahora, si se ha movido y la clave del gesto. */
  const rombo = useRef<{ t: number; movido: boolean; duplicado: boolean; clave: string; x0: number } | null>(null)
  const tempo = useStore((s) => s.tempo)
  // Cuándo tiene keyframes la capa seleccionada, en cualquiera de sus mandos.
  const tiemposClave = nodo ? keyTimes(nodo) : []

  const [time, setTime] = useState(0)
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragMode>(null)

  // `loopEnd: null` significa "hasta el final"; se resuelve al saber la duración.
  const inT = loopStart
  const outT = loopEnd ?? duration

  // Refresco de la posición mientras suena, por el reloj central.
  useTick(() => {
    if (drag.current !== 'scrub') setTime(audioEngine.currentTime)
    // La duración solo cambia al cargar un audio; publicarla si es nueva.
    const d = audioEngine.duration
    if (d !== useStore.getState().duration) setDuration(d)
  })

  // Traslada la región al motor de audio (que es quien hace saltar el bucle).
  useEffect(() => {
    audioEngine.setLoop(
      loopEnabled && duration > 0
        ? { start: loopStart, end: loopEnd ?? duration }
        : null,
    )
  }, [loopEnabled, loopStart, loopEnd, duration])

  // Durante el export manda el exportador: la barra queda en solo lectura.
  const disabled = !audioName || duration === 0 || isExporting
  const pct = (t: number) => (duration > 0 ? clamp(t / duration, 0, 1) * 100 : 0)

  function timeAt(clientX: number) {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp((clientX - rect.left) / rect.width, 0, 1) * duration
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return
    const rect = trackRef.current!.getBoundingClientRect()
    const x = e.clientX - rect.left
    const xIn = (inT / duration) * rect.width
    const xOut = (outT / duration) * rect.width

    // Primero los corchetes: son objetivos pequeños y tienen prioridad sobre
    // el arrastre de la cabeza de reproducción.
    // Los bordes del tramo de la capa van antes que los corchetes del bucle:
    // si coinciden, lo que se está editando es la capa seleccionada.
    let mode: DragMode = 'scrub'
    // Un rombo de keyframe (fila de arriba de la barra) va antes que nada.
    const y = e.clientY - rect.top
    const tocado =
      y < rect.height / 2
        ? tiemposClave.find((t) => Math.abs(x - (t / duration) * rect.width) <= HANDLE_HIT / 2 + 2)
        : undefined
    if (tocado !== undefined) {
      mode = 'key'
      rombo.current = { t: tocado, movido: false, duplicado: false, clave: `keys:${++gestosClave}`, x0: e.clientX }
    } else if (span && Math.abs(x - (span.start / duration) * rect.width) <= HANDLE_HIT) mode = 'spanIn'
    else if (span && Math.abs(x - (span.end / duration) * rect.width) <= HANDLE_HIT) mode = 'spanOut'
    else if (Math.abs(x - xIn) <= HANDLE_HIT) mode = 'in'
    else if (Math.abs(x - xOut) <= HANDLE_HIT) mode = 'out'

    drag.current = mode
    trackRef.current!.setPointerCapture(e.pointerId)
    applyDrag(e.clientX, e.altKey, e.metaKey || e.ctrlKey)
  }

  function applyDrag(clientX: number, libre = false, duplicar = false) {
    const t = timeAt(clientX)
    if (drag.current === 'key') {
      const r = rombo.current
      if (!r || !nodo) return
      const destino = clamp(libre ? t : snapToBeat(t, tempo.bpm, tempo.offset), 0, duration)
      // Hasta que el ratón no se mueve de verdad no es un arrastre: un clic
      // quieto es «ir aquí», y con el imán al pulso un clic sobre un rombo que
      // no está en el pulso lo movería sin querer.
      if (!r.movido && Math.abs(clientX - r.x0) < 3) return
      if (Math.abs(destino - r.t) > 1e-6) {
        // ⌘ duplica en vez de mover, igual que en los carriles: una sola vez,
        // y después se arrastra la copia.
        if (duplicar && !r.duplicado) {
          copyNodeKeys(nodo.id, r.t, destino, r.clave)
          r.duplicado = true
        } else {
          moveNodeKeys(nodo.id, r.t, destino, r.clave)
        }
        r.t = destino
        r.movido = true
      }
      return
    }
    if ((drag.current === 'spanIn' || drag.current === 'spanOut') && span && nodo) {
      // Al pulso, que es donde se corta sobre música; con ⌥, donde caiga.
      const pegado = libre ? t : snapToBeat(t, tempo.bpm, tempo.offset)
      if (drag.current === 'spanIn') {
        setNodeSpan(nodo.id, { ...span, start: clamp(pegado, 0, span.end - MIN_SPAN) })
      } else {
        setNodeSpan(nodo.id, { ...span, end: clamp(pegado, span.start + MIN_SPAN, duration) })
      }
      return
    }
    if (drag.current === 'in') {
      setLoopRange(clamp(t, 0, outT - MIN_LOOP), loopEnd)
      setLoopEnabled(true)
    } else if (drag.current === 'out') {
      setLoopRange(loopStart, clamp(t, inT + MIN_LOOP, duration))
      setLoopEnabled(true)
    } else if (drag.current === 'scrub') {
      setTime(t)
      audioEngine.seek(t)
      // En pausa, el visual salta al fotograma de ese instante (analizado de
      // las muestras): eliges el fotograma mirándolo, no adivinando.
      if (!useStore.getState().isPlaying) void engineRef.current?.previewAt(t)
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (drag.current) applyDrag(e.clientX, e.altKey, e.metaKey || e.ctrlKey)
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    // Clic en un rombo sin arrastrarlo: la cabeza va a ese keyframe.
    if (drag.current === 'key' && rombo.current && !rombo.current.movido) {
      const t = rombo.current.t
      setTime(t)
      audioEngine.seek(t)
      if (!useStore.getState().isPlaying) void engineRef.current?.previewAt(t)
    }
    rombo.current = null
    drag.current = null
    trackRef.current!.releasePointerCapture(e.pointerId)
  }

  /*
    En directo no hay línea de tiempo: nada que reproducir, rebobinar ni meter en
    bucle. La barra pasa a decir qué está sonando y desde cuándo, y conserva
    Grabar, que es justo lo que se hace con un directo.
  */
  if (enDirecto) {
    return (
      <footer className="transport">
        <button className="transport-play" disabled aria-label="Reproducir">
          ▶
        </button>
        <RecordButton />
        <LiveStrip />
      </footer>
    )
  }

  return (
    <footer className="transport">
      <button
        className="transport-play"
        onClick={() => void togglePlayback()}
        disabled={disabled}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
      >
        {isPlaying ? '⏸' : '▶'}
      </button>

      <RecordButton />

      <button
        className={`loop-btn ${loopEnabled ? 'active' : ''}`}
        onClick={() => setLoopEnabled(!loopEnabled)}
        disabled={disabled}
        title={
          loopEnabled
            ? 'Bucle activo · reproduce solo la región marcada'
            : 'Reproducir en bucle la región marcada'
        }
      >
        ⟲
      </button>

      <span className="time">{fmtTime(time)}</span>

      <div
        className={`track ${disabled ? 'disabled' : ''}`}
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <div className="track-rail" />

        {/* Región de bucle entre los corchetes */}
        <div
          className={`track-loop ${loopEnabled ? 'on' : ''}`}
          style={{ left: `${pct(inT)}%`, width: `${pct(outT) - pct(inT)}%` }}
        />

        {/* Tramo de la capa seleccionada, con sus bordes */}
        {span && duration > 0 && (
          <>
            <div
              className="track-span"
              style={{ left: `${pct(span.start)}%`, width: `${pct(span.end) - pct(span.start)}%` }}
              title={`${nodo?.name ?? 'Capa'} aparece de ${fmtTime(span.start)} a ${fmtTime(span.end)}`}
            />
            <div className="span-edge in" style={{ left: `${pct(span.start)}%` }} />
            <div className="span-edge out" style={{ left: `${pct(span.end)}%` }} />
          </>
        )}

        {/* Keyframes de la capa seleccionada */}
        {duration > 0 &&
          tiemposClave.map((t) => (
            <div key={t} className="track-key" style={{ left: `${pct(t)}%` }} />
          ))}

        {/* Parte ya reproducida */}
        <div className="track-progress" style={{ width: `${pct(time)}%` }} />

        {/* Cabeza de reproducción */}
        <div className="track-playhead" style={{ left: `${pct(time)}%` }} />

        {/* Corchetes de entrada y salida */}
        <div
          className={`bracket in ${loopEnabled ? 'on' : ''}`}
          style={{ left: `${pct(inT)}%` }}
          title={`Entrada del bucle · ${fmtTime(inT)}`}
        >
          <span>[</span>
        </div>
        <div
          className={`bracket out ${loopEnabled ? 'on' : ''}`}
          style={{ left: `${pct(outT)}%` }}
          title={`Salida del bucle · ${fmtTime(outT)}`}
        >
          <span>]</span>
        </div>
      </div>

      <span className="time">{fmtTime(duration)}</span>

      {loopEnabled && (
        <span className="loop-info">
          {fmtTime(inT)} – {fmtTime(outT)}
        </span>
      )}
    </footer>
  )
}
