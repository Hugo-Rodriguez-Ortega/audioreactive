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
  { id: 'mp4', label: 'MP4', hint: 'Vídeo H.264 + AAC' },
  { id: 'seq', label: 'Secuencia PNG', hint: 'Un PNG por fotograma, para After Effects o Resolve' },
  { id: 'png', label: 'PNG', hint: 'Fotograma actual, sin pérdida' },
  { id: 'jpeg', label: 'JPEG', hint: 'Fotograma actual, más ligero' },
]

// Se calculan una vez: no cambian durante la sesión.
const MP4_OK = supportsMp4()
const OFFLINE_OK = supportsOffline()
const PICKER_OK = supportsFilePicker()
/**
 * La secuencia EXIGE poder elegir una carpeta. Sin esa API la alternativa sería
 * lanzar miles de descargas sueltas, que ningún navegador permite y ningún
 * usuario querría: se dice que no se puede en vez de ofrecer un botón que no
 * puede cumplir. También exige el render offline, que es de donde salen los
 * fotogramas con tiempos exactos.
 */
const SEQ_OK = supportsDirectoryPicker() && supportsOffline()

function fmtSecs(s: number) {
  if (!isFinite(s) || s <= 0) return '0:00'
  const m = Math.floor(s / 60)
  const r = Math.round(s % 60)
  return `${m}:${r.toString().padStart(2, '0')}`
}

/**
 * Export del lienzo: vídeo MP4 del fragmento marcado con los corchetes (o del
 * audio entero si el bucle está apagado) o el fotograma actual como PNG/JPEG.
 * Siempre a la resolución real del formato de mesa.
 */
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
  // Supermuestreo: dibujar al doble y reducir es lo que iguala el vídeo con lo
  // que ves en pantalla, porque tu monitor ya hace eso mismo.
  const [scale, setScale] = useState(2)
  const glLost = useStore((s) => s.glLost)
  /**
   * Los códecs que ESTA máquina puede codificar, preguntados al navegador.
   *
   * Vacío mientras se pregunta; si al final no hay ninguno, el selector no se
   * enseña y se exporta con lo de siempre. Nunca se enseña una lista fija: lo
   * que un contenedor sabe empaquetar no es lo que el navegador sabe codificar.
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

  // Tope de la tarjeta gráfica. Al supermuestrear se dibuja a `lado x escala`,
  // así que el limite se comprueba sobre ESE tamaño y no sobre el del formato.
  const maxLado = useMaxTextureSize()
  const ladoMayor = Math.max(format.width, format.height) * scale
  const sePasaDeGpu = ladoMayor > maxLado

  /**
   * Si la tarjeta gráfica pierde el contexto a mitad de un render, el bucle
   * seguiría pidiendo fotogramas a un motor muerto y la barra de progreso se
   * quedaría subiendo sobre imágenes vacías. Se corta como si el usuario
   * hubiera cancelado: no se escribe nada y el aviso lo da la propia pantalla.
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
  // La imagen no necesita audio: se puede exportar el fotograma sin cargar nada.
  const esSecuencia = IS_SEQUENCE[target]
  // En directo no hay pista que recorrer: el vídeo y la secuencia se hacen con
  // ⏺ Grabar. El fotograma suelto sí vale.
  // Con una cámara a la vista, nada fotograma a fotograma: la cámara no se
  // puede rebobinar (decisión de Hugo). El vídeo en tiempo real sí.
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
     * Pasarse del tope de textura NO da un error claro: salen fotogramas negros
     * o se cae el contexto de WebGL, y en un render largo eso se descubre al
     * abrir el fichero. Un formato de 2000x2000 a x3 son 6000 px, que ya no
     * entran en una tarjeta de 4096 — y esa combinación es de las que se eligen
     * sin pensar, porque cada ajuste por separado parece razonable.
     */
    if (sePasaDeGpu) {
      setError(
        `A calidad x${scale} se dibujaria a ${format.width * scale}x${format.height * scale}, ` +
          `y esta tarjeta grafica no pasa de ${maxLado} px por lado. ` +
          `Baja la calidad o el tamano del formato.`,
      )
      return
    }

    /**
     * La secuencia pide una CARPETA, no un fichero, así que va por su camino —
     * pero con la misma regla: el destino se elige dentro del clic, antes de
     * renderizar nada.
     */
    if (IS_SEQUENCE[target]) {
      let carpeta
      try {
        carpeta = await pickSequenceTarget('media')
      } catch (e) {
        if (!(e instanceof SaveCancelled)) setError(e instanceof Error ? e.message : String(e))
        return
      }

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
        // `null` = cancelado a mitad. Los fotogramas ya escritos se quedan: son
        // válidos, y borrarlos por nuestra cuenta sería decidir por el usuario
        // que no le sirven.
        if (escritos !== null) {
          setStage(`${escritos} fotogramas en «${carpeta.folderName}»`)
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setExporting(false)
        setExportProgress(0)
      }
      return
    }

    // El destino se pide AQUÍ, lo primero, aprovechando el gesto del clic: si se
    // pidiera al acabar el render, la activación habría caducado y el navegador
    // rechazaría el diálogo. Y si cancelas, no se renderiza para nada.
    let destino: SaveTarget
    try {
      destino = await pickSaveTarget(
        target === 'mp4'
          ? {
              baseName: `${baseName}-${fps}fps`,
              // La extensión sigue al contenedor del códec elegido: un WebM con
              // extensión .mp4 lo rechazan los reproductores y el sistema.
              extension: codec?.container === 'webm' ? 'webm' : 'mp4',
              mimeType: codec?.container === 'webm' ? 'video/webm' : 'video/mp4',
              description: codec?.container === 'webm' ? 'Vídeo WebM' : 'Vídeo MP4',
              rememberAs: 'media',
            }
          : {
              baseName,
              extension: target === 'png' ? 'png' : 'jpg',
              mimeType: target === 'png' ? 'image/png' : 'image/jpeg',
              description: target === 'png' ? 'Imagen PNG' : 'Imagen JPEG',
              rememberAs: 'media',
            },
      )
    } catch (e) {
      // Cancelar no es fallar: no se cuenta nada y no se exporta.
      if (!(e instanceof SaveCancelled)) {
        setError(e instanceof Error ? e.message : String(e))
      }
      return
    }

    // Comprobación explícita (y no `!isVideo`) para que TypeScript acote el tipo.
    if (target === 'png' || target === 'jpeg') {
      try {
        await destino.write(await exportFrame(target, scale))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
      return
    }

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
      // Offline y con carpeta elegida, el vídeo se escribe en el fichero según
      // se codifica en vez de juntarse entero en memoria (ver exporter).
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
      // Sin blob = export cancelado a mitad: no se escribe nada, para no dejar
      // un fichero vacío donde el usuario esperaba su vídeo. Con el fichero ya
      // abierto, se aborta (abajo) y el navegador lo descarta.
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      // Cancelado o fallido con el fichero abierto: fuera, sin dejarlo a medias.
      if (sink) await sink.abort().catch(() => {})
      setExporting(false)
      setExportProgress(0)
      setStage(null)
      setPlaying(false)
    }
  }

  return (
    <section className="group">
      <h2>Exportar</h2>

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
                  ? 'Tu navegador no admite grabar MP4'
                  : f.id === 'seq' && !SEQ_OK
                    ? 'La secuencia necesita poder elegir una carpeta de destino, y este navegador no lo permite'
                    : f.hint
              }
            >
              {f.label}
            </button>
          )
        })}
      </div>

      <div className="export-summary">
        <span>{isVideo || esSecuencia ? 'Fragmento' : 'Captura'}</span>
        <span className="export-value">
          {isVideo || esSecuencia
            ? `${loopEnabled ? `${fmtSecs(range.start)} – ${fmtSecs(range.end)}` : 'Audio completo'} · ${fmtSecs(secs)}`
            : 'Fotograma actual'}
        </span>
      </div>
      {esSecuencia && (
        <p className="hint no-margin">
          {Math.max(1, Math.round(secs * fps)).toLocaleString('es')} archivo
          {Math.round(secs * fps) === 1 ? '' : 's'} numerado
          {Math.round(secs * fps) === 1 ? '' : 's'} en la carpeta que elijas, sin audio. Se
          escriben según salen, así que una secuencia larga no llena la memoria.
        </p>
      )}
      <div className="export-summary">
        <span>Resolución</span>
        <span className="export-value">
          {format.width} × {format.height}
        </span>
      </div>

      <label className="field-label export-fps quality-row">
        <span>Calidad</span>
        <select
          value={scale}
          onChange={(e) => setScale(Number(e.target.value))}
          disabled={isExporting || (isVideo && !offline)}
          /* La secuencia siempre va por el render offline, así que el
             supermuestreo se puede elegir igual que en el vídeo offline. */
          title="Dibuja a más resolución y reduce al guardar: bordes más finos"
        >
          <option value={1}>Normal</option>
          <option value={2}>Alta (×2)</option>
          <option value={3}>Máxima (×3)</option>
        </select>
      </label>

      {sePasaDeGpu && (
        <p className="export-error no-margin">
          A esta calidad se dibujaría a {format.width * scale}×{format.height * scale}, por encima
          de los {maxLado} px por lado de esta tarjeta gráfica. Baja la calidad o el tamaño del
          formato.
        </p>
      )}

      {isVideo && offline && codecs.length > 1 && (
        <label className="field-label export-fps">
          <span>Códec</span>
          <select
            value={codecId}
            onChange={(e) => setCodecId(e.target.value)}
            disabled={isExporting}
            title={codec?.hint}
          >
            {codecs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} · {c.container === 'webm' ? 'WebM' : 'MP4'}
              </option>
            ))}
          </select>
        </label>
      )}

      {(isVideo || esSecuencia) && (
        <label className="field-label export-fps">
          <span>Fotogramas por segundo</span>
          <select
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
            disabled={isExporting}
          >
            {FPS_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f} fps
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
            <span>Incluir audio</span>
          </label>

          <label className="check-row">
            <input
              type="checkbox"
              checked={offline}
              onChange={(e) => setOffline(e.target.checked)}
              disabled={isExporting || !OFFLINE_OK}
            />
            <span>Procesar antes de exportar</span>
          </label>
        </>
      )}

      {isExporting ? (
        <>
          <div className="export-bar">
            <div className="export-bar-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <button className="load-btn" onClick={() => (cancelled.current = true)}>
            Cancelar · {stage ? `${stage} ` : ''}
            {Math.round(progress * 100)}%
          </button>
        </>
      ) : (
        <button className="play-btn" onClick={onExport} disabled={!canExport}>
          {isVideo ? '⏺ Exportar vídeo' : esSecuencia ? '⤓ Exportar secuencia' : '⤓ Guardar fotograma'}
        </button>
      )}

      {error && <p className="export-error">{error}</p>}

      {!isExporting && (
        <p className="hint no-margin">
          {PICKER_OK
            ? 'Al pulsar, primero eliges dónde guardarlo y después empieza el proceso.'
            : 'Este navegador no deja elegir carpeta: el archivo irá a tus Descargas.'}
        </p>
      )}

      {isVideo && alfaPosible === false && (
        <p className="hint no-margin">
          Este navegador no sabe codificar vídeo con transparencia (el alfa de WebM va en un
          flujo VP9 aparte y su codificador no lo admite). Si necesitas fondo transparente, usa
          la <b>secuencia PNG</b>: la lleva de serie y es lo que piden After Effects y Resolve.
        </p>
      )}

      {camaraBloquea && !enDirecto && (
        <p className="hint warn-hint">
          Hay una cámara en directo en la mesa, y la cámara no se puede procesar fotograma a
          fotograma: usa ⏺ Grabar{isVideo ? ' o desmarca «Procesar antes de exportar»' : ''}.
        </p>
      )}

      {(isVideo || esSecuencia) && enDirecto && (
        <p className="hint warn-hint">
          Con el audio en directo no hay pista que recorrer fotograma a fotograma: usa ⏺ Grabar en
          la barra de abajo para grabar lo que pasa.
        </p>
      )}

      {(isVideo || esSecuencia) && !enDirecto && !audioName && (
        <p className="hint">
          Carga un MP3 para poder exportar {esSecuencia ? 'la secuencia' : 'vídeo'}: el fragmento
          y los tiempos salen de la pista.
        </p>
      )}

      <p className="hint">
        {esSecuencia
          ? `Un PNG por fotograma, numerados para que entren en orden en el montaje. Sin pérdida y con transparencia si la capa la tiene. A calidad ×${scale} se dibuja a ${format.width * scale}×${format.height * scale} y se reduce al guardar.`
          : !isVideo
          ? 'Guarda el fotograma que se ve ahora mismo en la mesa. Pon la reproducción en el instante que quieras (o pausa) y púlsalo.'
          : offline
            ? `Analiza el audio entero y dibuja fotograma a fotograma, con tiempos exactos. A calidad ×${scale} dibuja a ${format.width * scale}×${format.height * scale} y reduce al guardar, que es lo que iguala el vídeo con la previsualización. ${(suggestedBitrate(format.width, format.height, fps) / 1e6).toFixed(0)} Mbps.`
            : `Graba en directo lo que se ve, así que tarda lo que dure el fragmento (${fmtSecs(secs)}) y cualquier tirón queda grabado. Mantén la pestaña visible.`}
      </p>
    </section>
  )
}
