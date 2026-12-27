import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { audioEngine } from '../engine/audio'
import { startRealtimeRecording, type RealtimeRecording } from '../engine/exporter'
import { pickRecordingFormat } from '../engine/recordingFormat'
import { SaveCancelled, pickSaveTarget, type SaveTarget } from '../engine/saveTarget'
import { useStore } from '../store/useStore'
import { useTick } from './clock'

/**
 * ⏺ Record: what you see and what you hear, in real time, until you press
 * stop.
 *
 * It is the way to keep a live take: an incoming camera or music cannot be
 * rewound to compute it frame by frame the way the export does. It works with a
 * file too — it plays from wherever it is and records to the end of the track
 * or until you stop — which is the «one-pass recording».
 *
 * While recording it is marked as an export in progress: that reuses every
 * guard that already exists (no changing project, format or source).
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
  /** With a file: the track was started for this recording. */
  const sonando = useRef(false)
  /** Time spent with the tab hidden, during which the browser freezes drawing. */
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
          t('La pestaña dejó de verse durante {0} s mientras grababas: en ese tramo el ', segundos) +
            t('navegador deja de dibujar y el vídeo sale congelado. Mantén la pestaña visible al grabar.'),
        )
      }
    } catch (error) {
      s.setAudioError(
        t('No se ha podido guardar la grabación{0}', error instanceof Error ? `: ${error.message}` : '.'),
      )
    } finally {
      destino.current = null
      useStore.getState().setRecording(null)
      useStore.getState().setExporting(false)
      setParando(false)
    }
  }

  // With a file, the recording ends with the track (Hugo's decision).
  useEffect(() => {
    if (grabacion.current && sonando.current && !isPlaying) void parar()
  }, [isPlaying])

  // Counting the time the tab is hidden while recording.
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
      s.setAudioError(t('Este navegador no puede grabar vídeo. Prueba con Chrome actualizado.'))
      return
    }

    // The destination is asked for FIRST, inside the click (see `saveTarget.ts`).
    let target: SaveTarget
    try {
      target = await pickSaveTarget({
        baseName: `audioreactive-directo-${sello()}`,
        extension: formato.extension,
        mimeType: formato.mimeType.split(';')[0],
        description: t('Vídeo'),
        rememberAs: 'media',
      })
    } catch (error) {
      if (error instanceof SaveCancelled) return
      s.setAudioError(error instanceof Error ? error.message : t('No se ha podido preparar el fichero.'))
      return
    }

    destino.current = target
    oculta.current = { desde: 0, total: 0 }
    s.setExporting(true)
    try {
      // With the folder picker, chunks go to disk as they come out: an hour of
      // live input does not fit in a tab's memory.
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
        .setAudioError(error instanceof Error ? error.message : t('No se ha podido empezar a grabar.'))
    }
  }

  if (recording) {
    return (
      <button
        className="record-btn on"
        onClick={() => void parar()}
        disabled={parando}
        aria-label={t('Parar la grabación')}
        title={t('Grabando en {0}', recording.fileName)}
      >
        ■ <span ref={contador}>{t('0:00 · 0 MB')}</span>
      </button>
    )
  }

  return (
    <button
      className="record-btn"
      onClick={() => void empezar()}
      disabled={!puede || isExporting || parando}
      aria-label={t('Grabar')}
      title={
        puede
          ? t('Graba lo que se ve y lo que suena hasta que pulses parar')
          : enDirecto
            ? t('Activa la entrada en directo para poder grabar')
            : t('Carga un audio para poder grabar')
      }
    >
      {t('⏺ Grabar')}
    </button>
  )
}
