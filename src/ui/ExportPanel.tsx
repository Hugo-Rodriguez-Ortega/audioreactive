import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { hasVisibleCamera } from '../store/tree'
import { useMaxTextureSize } from './useMaxTextureSize'
import {
  exportFrame,
  exportVideo,
  exportVideoOffline,
  exportPngSequence,
  supportsMp4,
  supportsOffline,
  supportedCodecs,
  supportsAlphaVideo,
  type CodecOption,
  suggestedBitrate,
  IS_VIDEO,
  IS_SEQUENCE,
  type ExportFormat,
} from '../engine/exporter'
import {
  SaveCancelled,
  pickSaveTarget,
  type WritableSink,
  pickSequenceTarget,
  supportsFilePicker,
  supportsDirectoryPicker,
  type SaveTarget,
} from '../engine/saveTarget'

const FPS_OPTIONS = [24, 30, 60]

const FORMAT_LABELS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: 'mp4', label: t('MP4'), hint: t('Vídeo H.264 + AAC') },
  { id: 'seq', label: t('Secuencia PNG'), hint: t('Un PNG por fotograma, para After Effects o Resolve') },
  { id: 'png', label: t('PNG'), hint: t('Fotograma actual, sin pérdida') },
  { id: 'jpeg', label: t('JPEG'), hint: t('Fotograma actual, más ligero') },
]

// Computed once: they do not change during the session.
const MP4_OK = supportsMp4()
const OFFLINE_OK = supportsOffline()
const PICKER_OK = supportsFilePicker()
/**
 * The sequence REQUIRES being able to choose a folder. Without that API the
 * alternative would be firing off thousands of separate downloads, which no
 * browser allows and no user would want: it says it cannot be done instead of
 * offering a button it cannot honour. It also requires the offline render, which
 * is where the frames with exact timings come from.
 */
const SEQ_OK = supportsDirectoryPicker() && supportsOffline()

function fmtSecs(s: number) {
  if (!isFinite(s) || s <= 0) return '0:00'
  const m = Math.floor(s / 60)
  const r = Math.round(s % 60)
  return `${m}:${r.toString().padStart(2, '0')}`
}

/**
 * Exporting the canvas: an MP4 video of the stretch marked by the brackets (or
 * of the whole audio if the loop is off) or the current frame as PNG/JPEG.
 * Always at the stage format's real resolution.
 */
/**
 * The progress bar. While rendering frame by frame it sits in a modal dialog:
 * an edit made half way would end up inside the file. Recording in real time
 * stays unlocked, since moving controls is the point of it.
 */
function ExportProgress({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  if (!locked) return <>{children}</>
  return (
    <dialog
      className="export-lock"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      // Escape would unlock the editor with the render still running.
      onCancel={(e) => e.preventDefault()}
    >
      <p className="hint no-margin">{t('Exportando: la edición queda bloqueada hasta que termine.')}</p>
      {children}
    </dialog>
  )
}

export function ExportPanel() {
  const audioName = useStore((s) => s.audioName)
  const duration = useStore((s) => s.duration)
  const format = useStore((s) => s.format)
  const loopEnabled = useStore((s) => s.loopEnabled)
  const loopStart = useStore((s) => s.loopStart)
  const loopEnd = useStore((s) => s.loopEnd)
  const isExporting = useStore((s) => s.isExporting)
  const progress = useStore((s) => s.exportProgress)
  const setExporting = useStore((s) => s.setExporting)
  const setExportProgress = useStore((s) => s.setExportProgress)
  const setPlaying = useStore((s) => s.setPlaying)
  const enDirecto = useStore((s) => s.audioSource === 'live')
  const hayCamara = useStore((s) => hasVisibleCamera(s.layers))

  const [fps, setFps] = useState(30)
  const [target, setTarget] = useState<ExportFormat>(MP4_OK ? 'mp4' : 'png')
  const [withAudio, setWithAudio] = useState(true)
  const [offline, setOffline] = useState(OFFLINE_OK)
  // True only while THIS panel renders frame by frame: live recording also
  // counts as exporting, and it must stay playable.
  const [locked, setLocked] = useState(false)
  // Supersampling: drawing at double and scaling down is what makes the video
  // match what you see on screen, because your monitor already does the same.
  const [scale, setScale] = useState(2)
  const glLost = useStore((s) => s.glLost)
  /**
   * The codecs THIS machine can encode, asked of the browser.
   *
   * Empty while asking; if in the end there is none, the picker is not shown and
   * it exports with the usual. A fixed list is never shown: what a container
   * knows how to package is not what the browser knows how to encode.
   */
  const [codecs, setCodecs] = useState<CodecOption[]>([])
  const [codecId, setCodecId] = useState('avc')
  const [alfaPosible, setAlfaPosible] = useState<boolean | null>(null)
  useEffect(() => {
    void supportedCodecs().then(setCodecs)
    void supportsAlphaVideo().then(setAlfaPosible)
  }, [])
  const codec = codecs.find((c) => c.id === codecId)

  const [stage, setStage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cancelled = useRef(false)

  // The graphics card's cap. When supersampling it draws at `side × scale`, so
  // the limit is checked against THAT size and not the format's.
  const maxLado = useMaxTextureSize()
  const ladoMayor = Math.max(format.width, format.height) * scale
  const sePasaDeGpu = ladoMayor > maxLado

  /**
   * If the graphics card loses its context mid-render, the loop would go on
   * asking a dead engine for frames and the progress bar would keep rising over
   * empty images. It is cut short as if the user had cancelled: nothing is
   * written and the warning comes from the screen itself.
   */
  useEffect(() => {
    if (glLost) cancelled.current = true
  }, [glLost])

  const isVideo = IS_VIDEO[target]
  const range = loopEnabled
    ? { start: loopStart, end: loopEnd ?? duration }
    : { start: 0, end: duration }
  const secs = Math.max(0, range.end - range.start)
  const baseName = `audioreactive-${format.width}x${format.height}`
  // The image needs no audio: the frame can be exported with nothing loaded.
  const esSecuencia = IS_SEQUENCE[target]
  // Live there is no track to walk: video and sequence are done with ⏺ Record.
  // A single frame does work.
  // With a camera in view, nothing frame by frame: a camera cannot be rewound
  // (Hugo's decision). Real-time video does work.
  const camaraBloquea = hayCamara && (esSecuencia || (isVideo && offline))
  const canExport = isVideo
    ? !enDirecto && !!audioName && secs > 0 && MP4_OK && !camaraBloquea
    : esSecuencia
      ? !enDirecto && !!audioName && secs > 0 && SEQ_OK && !camaraBloquea
      : true

  async function onExport() {
    setError(null)
    cancelled.current = false

    /**
     * Going past the texture cap does NOT give a clear error: the frames come
     * out black or the WebGL context falls over, and on a long render that is
     * discovered when opening the file. A 2000×2000 format at ×3 is 6000 px,
     * which no longer fits a 4096 card — and that combination is one of the ones
     * chosen without thinking, because each setting on its own looks
     * reasonable.
     */
    if (sePasaDeGpu) {
      setError(
        t('A calidad x{0} se dibujaria a {1}x{2}, ', scale, format.width * scale, format.height * scale) +
          t('y esta tarjeta grafica no pasa de {0} px por lado. ', maxLado) +
          t('Baja la calidad o el tamano del formato.'),
      )
      return
    }

    /**
     * The sequence asks for a FOLDER, not a file, so it goes its own way — but
     * under the same rule: the destination is chosen inside the click, before
     * rendering anything.
     */
    if (IS_SEQUENCE[target]) {
      let carpeta
      try {
        carpeta = await pickSequenceTarget('media')
      } catch (e) {
        if (!(e instanceof SaveCancelled)) setError(e instanceof Error ? e.message : String(e))
        return
      }

      setLocked(true)
      setExporting(true)
      setExportProgress(0)
      try {
        const escritos = await exportPngSequence({
          range,
          fps,
          scale,
          baseName,
          target: carpeta,
          onStage: setStage,
          onProgress: setExportProgress,
          isCancelled: () => cancelled.current,
        })
        // `null` = cancelled half way. The frames already written stay: they
        // are valid, and deleting them on our own would be deciding for the user
        // that they are of no use.
        if (escritos !== null) {
          setStage(t('{0} fotogramas en «{1}»', escritos, carpeta.folderName))
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setExporting(false)
        setLocked(false)
        setExportProgress(0)
      }
      return
    }

    // The destination is asked for HERE, first of all, making use of the click
    // gesture: asked for when the render finished, the activation would have
    // expired and the browser would refuse the dialog. And if you cancel,
    // nothing is rendered for nothing.
    let destino: SaveTarget
    try {
      destino = await pickSaveTarget(
        target === 'mp4'
          ? {
              baseName: `${baseName}-${fps}fps`,
              // The extension follows the chosen codec's container: a WebM with
              // an .mp4 extension is rejected by players and by the system.
              extension: codec?.container === 'webm' ? 'webm' : 'mp4',
              mimeType: codec?.container === 'webm' ? 'video/webm' : 'video/mp4',
              description: codec?.container === 'webm' ? t('Vídeo WebM') : t('Vídeo MP4'),
              rememberAs: 'media',
            }
          : {
              baseName,
              extension: target === 'png' ? 'png' : 'jpg',
              mimeType: target === 'png' ? 'image/png' : 'image/jpeg',
              description: target === 'png' ? t('Imagen PNG') : t('Imagen JPEG'),
              rememberAs: 'media',
            },
      )
    } catch (e) {
      // Cancelling is not failing: nothing is reported and nothing is exported.
      if (!(e instanceof SaveCancelled)) {
        setError(e instanceof Error ? e.message : String(e))
      }
      return
    }

    // An explicit check (and not `!isVideo`) so TypeScript narrows the type.
    if (target === 'png' || target === 'jpeg') {
      try {
        await destino.write(await exportFrame(target, scale))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
      return
    }

    setLocked(offline)
    setExporting(true)
    setExportProgress(0)
    setPlaying(!offline)
    let sink: WritableSink | null = null
    try {
      const common = {
        range,
        fps,
        withAudio,
        onProgress: setExportProgress,
        isCancelled: () => cancelled.current,
      }
      // Offline and with a folder chosen, the video is written into the file as
      // it encodes instead of being joined whole in memory (see exporter).
      sink = offline && destino.openStream ? await destino.openStream() : null
      const blob = offline
        ? await exportVideoOffline({
            ...common,
            onStage: setStage,
            scale,
            bitrate: suggestedBitrate(format.width, format.height, fps),
            codec,
            sink: sink ?? undefined,
          })
        : await exportVideo(common)
      if (blob === 'en-disco') {
        await sink?.close()
        sink = null
      } else if (blob) {
        await destino.write(blob)
      }
      // No blob = an export cancelled half way: nothing is written, so as not
      // to leave an empty file where the user expected their video. With the
      // file already open, it is aborted (below) and the browser discards it.
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      // Cancelled or failed with the file open: out it goes, not left half done.
      if (sink) await sink.abort().catch(() => {})
      setExporting(false)
      setLocked(false)
      setExportProgress(0)
      setStage(null)
      setPlaying(false)
    }
  }

  return (
    <section className="group">
      <h2>{t('Exportar')}</h2>

      <div className="container-selector">
        {FORMAT_LABELS.map((f) => {
          const noPuede = (f.id === 'mp4' && !MP4_OK) || (f.id === 'seq' && !SEQ_OK)
          return (
            <button
              key={f.id}
              className={`container-btn ${target === f.id ? 'active' : ''}`}
              onClick={() => setTarget(f.id)}
              disabled={isExporting || noPuede}
              title={
                f.id === 'mp4' && !MP4_OK
                  ? t('Tu navegador no admite grabar MP4')
                  : f.id === 'seq' && !SEQ_OK
                    ? t('La secuencia necesita poder elegir una carpeta de destino, y este navegador no lo permite')
                    : f.hint
              }
            >
              {f.label}
            </button>
          )
        })}
      </div>

      <div className="export-summary">
        <span>{isVideo || esSecuencia ? t('Fragmento') : t('Captura')}</span>
        <span className="export-value">
          {isVideo || esSecuencia
            ? `${loopEnabled ? `${fmtSecs(range.start)} – ${fmtSecs(range.end)}` : 'Audio completo'} · ${fmtSecs(secs)}`
            : t('Fotograma actual')}
        </span>
      </div>
      {esSecuencia && (
        <p className="hint no-margin">
          {Math.max(1, Math.round(secs * fps)).toLocaleString('es')} {t('archivo')}
          {Math.round(secs * fps) === 1 ? '' : 's'} {t('numerado')}
          {Math.round(secs * fps) === 1 ? '' : 's'} {t('en la carpeta que elijas, sin audio. Se escriben según salen, así que una secuencia larga no llena la memoria.')}
        </p>
      )}
      <div className="export-summary">
        <span>{t('Resolución')}</span>
        <span className="export-value">
          {format.width} × {format.height}
        </span>
      </div>

      <label className="field-label export-fps quality-row">
        <span>{t('Calidad')}</span>
        <select
          value={scale}
          onChange={(e) => setScale(Number(e.target.value))}
          disabled={isExporting || (isVideo && !offline)}
          /* The sequence always goes through the offline render, so the
             supersampling can be chosen just as in the offline video. */
          title={t('Dibuja a más resolución y reduce al guardar: bordes más finos')}
        >
          <option value={1}>{t('Normal')}</option>
          <option value={2}>{t('Alta (×2)')}</option>
          <option value={3}>{t('Máxima (×3)')}</option>
        </select>
      </label>

      {sePasaDeGpu && (
        <p className="export-error no-margin">
          {t('A esta calidad se dibujaría a')} {format.width * scale}×{format.height * scale}{t(', por encima de los')} {maxLado} {t('px por lado de esta tarjeta gráfica. Baja la calidad o el tamaño del formato.')}
        </p>
      )}

      {isVideo && offline && codecs.length > 1 && (
        <label className="field-label export-fps">
          <span>{t('Códec')}</span>
          <select
            value={codecId}
            onChange={(e) => setCodecId(e.target.value)}
            disabled={isExporting}
            title={codec?.hint}
          >
            {codecs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} · {c.container === 'webm' ? t('WebM') : t('MP4')}
              </option>
            ))}
          </select>
        </label>
      )}

      {(isVideo || esSecuencia) && (
        <label className="field-label export-fps">
          <span>{t('Fotogramas por segundo')}</span>
          <select
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
            disabled={isExporting}
          >
            {FPS_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f} {t('fps')}
              </option>
            ))}
          </select>
        </label>
      )}

      {isVideo && (
        <>

          <label className="check-row">
            <input
              type="checkbox"
              checked={withAudio}
              onChange={(e) => setWithAudio(e.target.checked)}
              disabled={isExporting}
            />
            <span>{t('Incluir audio')}</span>
          </label>

          <label className="check-row">
            <input
              type="checkbox"
              checked={offline}
              onChange={(e) => setOffline(e.target.checked)}
              disabled={isExporting || !OFFLINE_OK}
            />
            <span>{t('Procesar antes de exportar')}</span>
          </label>
        </>
      )}

      {isExporting ? (
        <ExportProgress locked={locked}>
          <div className="export-bar">
            <div className="export-bar-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <button className="load-btn" onClick={() => (cancelled.current = true)}>
            {t('Cancelar ·')} {stage ? `${stage} ` : ''}
            {Math.round(progress * 100)}%
          </button>
        </ExportProgress>
      ) : (
        <button className="play-btn" onClick={onExport} disabled={!canExport}>
          {isVideo ? t('⏺ Exportar vídeo') : esSecuencia ? t('⤓ Exportar secuencia') : t('⤓ Guardar fotograma')}
        </button>
      )}

      {error && <p className="export-error">{error}</p>}

      {!isExporting && (
        <p className="hint no-margin">
          {PICKER_OK
            ? t('Al pulsar, primero eliges dónde guardarlo y después empieza el proceso.')
            : t('Este navegador no deja elegir carpeta: el archivo irá a tus Descargas.')}
        </p>
      )}

      {isVideo && alfaPosible === false && (
        <p className="hint no-margin">
          {t('Este navegador no sabe codificar vídeo con transparencia (el alfa de WebM va en un flujo VP9 aparte y su codificador no lo admite). Si necesitas fondo transparente, usa la')} <b>{t('secuencia PNG')}</b>{t(': la lleva de serie y es lo que piden After Effects y Resolve.')}
        </p>
      )}

      {camaraBloquea && !enDirecto && (
        <p className="hint warn-hint">
          {t('Hay una cámara en directo en la mesa, y la cámara no se puede procesar fotograma a fotograma: usa ⏺ Grabar')}{isVideo ? t(' o desmarca «Procesar antes de exportar»') : ''}.
        </p>
      )}

      {(isVideo || esSecuencia) && enDirecto && (
        <p className="hint warn-hint">
          {t('Con el audio en directo no hay pista que recorrer fotograma a fotograma: usa ⏺ Grabar en la barra de abajo para grabar lo que pasa.')}
        </p>
      )}

      {(isVideo || esSecuencia) && !enDirecto && !audioName && (
        <p className="hint">
          {t('Carga un MP3 para poder exportar')} {esSecuencia ? t('la secuencia') : t('vídeo')}{t(': el fragmento y los tiempos salen de la pista.')}
        </p>
      )}

      <p className="hint">
        {esSecuencia
          ? t('Un PNG por fotograma, numerados para que entren en orden en el montaje. Sin pérdida y con transparencia si la capa la tiene. A calidad ×{0} se dibuja a {1}×{2} y se reduce al guardar.', scale, format.width * scale, format.height * scale)
          : !isVideo
          ? t('Guarda el fotograma que se ve ahora mismo en la mesa. Pon la reproducción en el instante que quieras (o pausa) y púlsalo.')
          : offline
            ? t('Analiza el audio entero y dibuja fotograma a fotograma, con tiempos exactos. A calidad ×{0} dibuja a {1}×{2} y reduce al guardar, que es lo que iguala el vídeo con la previsualización. {3} Mbps.', scale, format.width * scale, format.height * scale, (suggestedBitrate(format.width, format.height, fps) / 1e6).toFixed(0))
            : t('Graba en directo lo que se ve, así que tarda lo que dure el fragmento ({0}) y cualquier tirón queda grabado. Mantén la pestaña visible.', fmtSecs(secs))}
      </p>
    </section>
  )
}
