import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { useStore, selectedLayer } from '../store/useStore'
import { MIN_SPAN, snapToBeat } from '../store/nodeSpan'
import { isGroup, type LayerNode } from '../store/tree'

/**
 * A node's keyframed instants, across all its numeric controls (placement,
 * effects, shape and text), deduplicated.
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
    if (node.gradient) Object.values(node.gradient.params).forEach(mirar)
  }
  return [...tiempos].sort((a, b) => a - b)
}
import { useTick } from './clock'
import { togglePlayback } from './transport'
import { RecordButton } from './RecordButton'
import './live.css'

const HANDLE_HIT = 10 // grab margin for the brackets (px)
const MIN_LOOP = 0.15 // minimum region length (s)

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

function fmtTime(t: number): string {
  if (!isFinite(t) || t < 0) return '0:00'
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

type DragMode = 'in' | 'out' | 'scrub' | 'spanIn' | 'spanOut' | 'key' | null

/** Diamond-dragging gestures: one per gesture, so it is undone in one go. */
let gestosClave = 0

/** What is coming in live and since when. */
function LiveStrip() {
  const live = useStore((s) => s.live)
  const tiempo = useRef<HTMLSpanElement>(null)
  // The counter runs on the central clock and writes to the DOM: repainting the
  // whole bar through React on every frame adds nothing.
  useTick(() => {
    if (tiempo.current) tiempo.current.textContent = fmtTime(audioEngine.liveElapsed)
  })

  if (live.status === 'on') {
    return (
      <div className="live-strip on">
        <span className="live-dot">●</span>{t('EN DIRECTO ·')} <span ref={tiempo}>0:00</span> · {live.label}
      </div>
    )
  }
  return (
    <div className={`live-strip ${live.status}`}>
      {live.status === 'requesting'
        ? t('Abriendo la entrada en directo…')
        : live.status === 'error'
          ? t('Directo cortado · vuelve a activarlo en el panel Audio')
          : t('Directo parado · actívalo en el panel Audio')}
    </div>
  )
}

/**
 * The transport bar: play/pause + a timeline with loop brackets.
 *
 * The brackets mark off the region that plays: on reaching the out bracket,
 * playback goes back to the in one. Dragging a bracket switches the loop on; the
 * ⟲ button switches it off without losing the selection.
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
  // The selected layer's span (item 8 of the plan): it is drawn over the bar
  // and its edges can be dragged. Only the selected one's, so the bar does not
  // fill with stripes nobody can attribute.
  const nodo = useStore(selectedLayer)
  const span = nodo?.span ?? null
  const setNodeSpan = useStore((s) => s.setNodeSpan)
  const moveNodeKeys = useStore((s) => s.moveNodeKeys)
  const copyNodeKeys = useStore((s) => s.copyNodeKeys)
  /** The diamond being dragged: where it is now, whether it moved, and the gesture's key. */
  const rombo = useRef<{ t: number; movido: boolean; duplicado: boolean; clave: string; x0: number } | null>(null)
  const tempo = useStore((s) => s.tempo)
  // When the selected layer has keyframes, on any of its controls.
  const tiemposClave = nodo ? keyTimes(nodo) : []

  const [time, setTime] = useState(0)
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragMode>(null)

  // `loopEnd: null` means "to the end"; it is resolved once the duration is known.
  const inT = loopStart
  const outT = loopEnd ?? duration

  // Refreshing the position while it plays, on the central clock.
  useTick(() => {
    if (drag.current !== 'scrub') setTime(audioEngine.currentTime)
    // The duration only changes when audio is loaded; publish it if it is new.
    const d = audioEngine.duration
    if (d !== useStore.getState().duration) setDuration(d)
  })

  // Passes the region to the audio engine (which is what makes the loop jump).
  useEffect(() => {
    audioEngine.setLoop(
      loopEnabled && duration > 0
        ? { start: loopStart, end: loopEnd ?? duration }
        : null,
    )
  }, [loopEnabled, loopStart, loopEnd, duration])

  // During an export the exporter is in charge: the bar becomes read-only.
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

    // The brackets first: they are small targets and take priority over
    // dragging the playhead.
    // The layer span's edges come before the loop brackets: if they coincide,
    // what is being edited is the selected layer.
    let mode: DragMode = 'scrub'
    // A keyframe diamond (the bar's top row) comes before anything else.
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
      // It is not a drag until the mouse really moves: a still click means «go
      // here», and with snapping on, a click on a diamond that is off the beat
      // would move it by accident.
      if (!r.movido && Math.abs(clientX - r.x0) < 3) return
      if (Math.abs(destino - r.t) > 1e-6) {
        // ⌘ duplicates instead of moving, just as in the lanes: once only, and
        // the copy is dragged afterwards.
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
      // To the beat, which is where you cut on music; with ⌥, wherever it lands.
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
      // Paused, the visual jumps to that instant's frame (analysed from the
      // samples): you choose the frame by looking at it, not by guessing.
      if (!useStore.getState().isPlaying) void engineRef.current?.previewAt(t)
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (drag.current) applyDrag(e.clientX, e.altKey, e.metaKey || e.ctrlKey)
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    // Clicking a diamond without dragging it: the playhead goes to that keyframe.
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
    Live there is no timeline: nothing to play, rewind or loop. The bar becomes
    a statement of what is playing and since when, and it keeps Record, which is
    exactly what you do with a live take.
  */
  if (enDirecto) {
    return (
      <footer className="transport">
        <button className="transport-play" disabled aria-label={t('Reproducir')}>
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
        aria-label={isPlaying ? t('Pausar') : t('Reproducir')}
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
            ? t('Bucle activo · reproduce solo la región marcada')
            : t('Reproducir en bucle la región marcada')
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
              title={t('{0} aparece de {1} a {2}', nodo?.name ?? t('Capa'), fmtTime(span.start), fmtTime(span.end))}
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
          title={t('Entrada del bucle · {0}', fmtTime(inT))}
        >
          <span>[</span>
        </div>
        <div
          className={`bracket out ${loopEnabled ? 'on' : ''}`}
          style={{ left: `${pct(outT)}%` }}
          title={t('Salida del bucle · {0}', fmtTime(outT))}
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
