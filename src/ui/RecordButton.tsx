import { useEffect, useRef, useState } from 'react'
import { audioEngine } from '../engine/audio'
import { startRealtimeRecording, type RealtimeRecording } from '../engine/exporter'
import { pickRecordingFormat } from '../engine/recordingFormat'
import { SaveCancelled, pickSaveTarget, type SaveTarget } from '../engine/saveTarget'
import { useStore } from '../store/useStore'
import { useTick } from './clock'

/**
 * ⏺ Grabar: lo que se ve y lo que suena, en tiempo real, hasta pulsar parar.
 *
 * Es la forma de guardar un directo: la cámara o la música que entra no se
 * pueden rebobinar para calcularlas fotograma a fotograma como hace el export.
 * Con un fichero también sirve —reproduce desde donde esté y graba hasta el
 * final de la pista o hasta parar—, que es la «grabación de una pasada».
 *
 * Mientras graba se marca como export en curso: así se reutilizan todas las
 * guardas que ya existen (no cambiar de proyecto, de formato ni de fuente).
 */

const FPS = 30

const dos = (n: number) => String(n).padStart(2, '0')
const sello = () => {
  const d = new Date()
  return `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}`
}
const duracion = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${dos(s % 60)}`
}
const tamano = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`

export function RecordButton() {
  const enDirecto = useStore((s) => s.audioSource === 'live')
  const directoActivo = useStore((s) => s.live.status === 'on')
  const audioName = useStore((s) => s.audioName)
  const duration = useStore((s) => s.duration)
  const isExporting = useStore((s) => s.isExporting)
  const isPlaying = useStore((s) => s.isPlaying)
  const recording = useStore((s) => s.recording)

  const grabacion = useRef<RealtimeRecording | null>(null)
  const destino = useRef<SaveTarget | null>(null)
  /** Con fichero: la pista se puso a sonar para esta grabación. */
  const sonando = useRef(false)
  /** Tiempo con la pestaña oculta, en el que el navegador congela el dibujo. */
  const oculta = useRef({ desde: 0, total: 0 })
  const contador = useRef<HTMLSpanElement>(null)
  const [parando, setParando] = useState(false)

  const puede = enDirecto ? directoActivo : !!audioName && duration > 0

  useTick(() => {
    const g = grabacion.current
    const r = useStore.getState().recording
    if (!g || !r || !contador.current) return
    contador.current.textContent = `${duracion(performance.now() - r.startedAt)} · ${tamano(g.bytes)}`
  })

  async function parar() {
    const g = grabacion.current
    if (!g) return
    grabacion.current = null
    setParando(true)
    const s = useStore.getState()
    if (sonando.current) {
      sonando.current = false
      audioEngine.pause()
      s.setPlaying(false)
    }
    try {
      const blob = await g.stop()
      if (blob) await destino.current?.write(blob)
      const segundos = Math.round(oculta.current.total / 1000)
      if (segundos >= 1) {
        s.setAudioError(
          `La pestaña dejó de verse durante ${segundos} s mientras grababas: en ese tramo el ` +
            'navegador deja de dibujar y el vídeo sale congelado. Mantén la pestaña visible al grabar.',
        )
      }
    } catch (error) {
      s.setAudioError(
        `No se ha podido guardar la grabación${error instanceof Error ? `: ${error.message}` : '.'}`,
      )
    } finally {
      destino.current = null
      useStore.getState().setRecording(null)
      useStore.getState().setExporting(false)
      setParando(false)
    }
  }

  // Con fichero, la grabación se acaba con la pista (decisión de Hugo).
  useEffect(() => {
    if (grabacion.current && sonando.current && !isPlaying) void parar()
  }, [isPlaying])

  // Contar el tiempo con la pestaña oculta mientras se graba.
  useEffect(() => {
    if (!recording) return
    const alCambiar = () => {
      const o = oculta.current
      if (document.visibilityState === 'hidden') {
        o.desde = performance.now()
      } else if (o.desde) {
        o.total += performance.now() - o.desde
        o.desde = 0
      }
    }
    document.addEventListener('visibilitychange', alCambiar)
    return () => document.removeEventListener('visibilitychange', alCambiar)
  }, [recording])

  async function empezar() {
    const s = useStore.getState()
    const formato =
      typeof MediaRecorder === 'undefined'
        ? null
        : pickRecordingFormat(true, (t) => MediaRecorder.isTypeSupported(t))
    if (!formato) {
      s.setAudioError('Este navegador no puede grabar vídeo. Prueba con Chrome actualizado.')
      return
    }

    // El destino se pide lo PRIMERO, dentro del clic (ver `saveTarget.ts`).
    let target: SaveTarget
    try {
      target = await pickSaveTarget({
        baseName: `audioreactive-directo-${sello()}`,
        extension: formato.extension,
        mimeType: formato.mimeType.split(';')[0],
        description: 'Vídeo',
        rememberAs: 'media',
      })
    } catch (error) {
      if (error instanceof SaveCancelled) return
      s.setAudioError(error instanceof Error ? error.message : 'No se ha podido preparar el fichero.')
      return
    }

    destino.current = target
    oculta.current = { desde: 0, total: 0 }
    s.setExporting(true)
    try {
      // Con el selector de carpeta, los trozos van al disco según salen: una
      // hora de directo no cabe en la memoria de una pestaña.
      const sink = target.openStream ? await target.openStream() : undefined
      if (!enDirecto) {
        await audioEngine.play()
        useStore.getState().setPlaying(true)
        sonando.current = true
      }
      grabacion.current = startRealtimeRecording({ fps: FPS, withAudio: true, format: formato, sink })
      useStore.getState().setRecording({ startedAt: performance.now(), fileName: target.fileName })
    } catch (error) {
      if (sonando.current) {
        sonando.current = false
        audioEngine.pause()
        useStore.getState().setPlaying(false)
      }
      destino.current = null
      useStore.getState().setExporting(false)
      useStore
        .getState()
        .setAudioError(error instanceof Error ? error.message : 'No se ha podido empezar a grabar.')
    }
  }

  if (recording) {
    return (
      <button
        className="record-btn on"
        onClick={() => void parar()}
        disabled={parando}
        aria-label="Parar la grabación"
        title={`Grabando en ${recording.fileName}`}
      >
        ■ <span ref={contador}>0:00 · 0 MB</span>
      </button>
    )
  }

  return (
    <button
      className="record-btn"
      onClick={() => void empezar()}
      disabled={!puede || isExporting || parando}
      aria-label="Grabar"
      title={
        puede
          ? 'Graba lo que se ve y lo que suena hasta que pulses parar'
          : enDirecto
            ? 'Activa la entrada en directo para poder grabar'
            : 'Carga un audio para poder grabar'
      }
    >
      ⏺ Grabar
    </button>
  )
}
