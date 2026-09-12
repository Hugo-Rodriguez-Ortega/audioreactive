import { useRef, useEffect } from 'react'
import { PixiCanvas } from './engine/PixiCanvas'
import { Timeline } from './ui/Timeline'
import { EffectsPanel } from './ui/EffectsPanel'
import { ExportPanel } from './ui/ExportPanel'
import { LayersPanel } from './ui/LayersPanel'
import { audioEngine } from './engine/audio'
import { FLECHAS, nudgeSelection } from './engine/canvasDrag'
import { engineRef } from './engine/VisualEngine'
import { autoGainDb } from './engine/loudness'
import { useStore, FORMATS, MAX_CANVAS, MIN_CANVAS } from './store/useStore'
import {
  useSession,
  rememberAudio,
  duplicateLayerImage,
  forgetLayerImage,
} from './store/useSession'
import { ProjectsPanel } from './ui/ProjectsPanel'
import { TempoPanel } from './ui/TempoPanel'
import { PreviewQuality } from './ui/PreviewQuality'
import { useMaxTextureSize } from './ui/useMaxTextureSize'
import './App.css'

export default function App() {
  const format = useStore((s) => s.format)
  const setFormat = useStore((s) => s.setFormat)
  const canvasColor = useStore((s) => s.canvasColor)
  const setCanvasColor = useStore((s) => s.setCanvasColor)
  const audioName = useStore((s) => s.audioName)
  const setAudioName = useStore((s) => s.setAudioName)
  const setPlaying = useStore((s) => s.setPlaying)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const copySelection = useStore((s) => s.copySelection)
  const pasteClipboard = useStore((s) => s.pasteClipboard)
  const duplicateSelected = useStore((s) => s.duplicateSelected)
  const removeSelectedNodes = useStore((s) => s.removeSelectedNodes)
  const removeSelectedEffects = useStore((s) => s.removeSelectedEffects)
  const selectEffects = useStore((s) => s.selectEffects)

  const glLost = useStore((s) => s.glLost)
  const audioError = useStore((s) => s.audioError)
  const setAudioError = useStore((s) => s.setAudioError)
  const autoGain = useStore((s) => s.autoGain)
  const setAutoGain = useStore((s) => s.setAutoGain)
  const trackLufs = useStore((s) => s.trackLufs)
  // Cuántos dB se están corrigiendo AHORA MISMO: 0 si está apagado o si la
  // pista todavía no se ha medido.
  const correccionDb = autoGain && trackLufs !== null ? autoGainDb(trackLufs) : 0
  const setFormatSize = useStore((s) => s.setFormatSize)
  const audioInput = useRef<HTMLInputElement>(null)

  // Tope real de la GPU: pasarse no da un error claro, salen texturas negras.
  // Por el hook y no leyendo `engineRef` aquí: el motor no existe en el primer
  // render, y sin suscripción el aviso se quedaba con el valor de reserva.
  const maxLado = Math.min(MAX_CANVAS, useMaxTextureSize())
  const megapixeles = (format.width * format.height) / 1e6

  // Restaura la sesión anterior y la mantiene guardada.
  useSession()

  /**
   * ÚNICO sitio que decide cuánto se corrige.
   *
   * La medida la hace el worker y el ajuste vive en el documento; juntarlos aquí
   * evita que dos sitios manden sobre el mismo número. Vuelve a correr al
   * apagar el interruptor, y entonces deja la corrección en 0.
   */
  useEffect(() => {
    audioEngine.setAutoGainDb(correccionDb)
  }, [correccionDb])

  // Reset del play cuando el audio termina.
  useEffect(() => {
    audioEngine.onEnded(() => setPlaying(false))
  }, [setPlaying])

  // Atajos de teclado: deshacer/rehacer, copiar/pegar/duplicar y borrar.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // No secuestrar nada dentro de un campo del formulario.
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      // Esc: soltar la selección de efectos (⌘C vuelve a copiar capas).
      if (e.key === 'Escape') {
        selectEffects([])
        return
      }

      // Flechas: empujar la selección por la mesa, lo mismo que arrastrarla.
      const flecha = FLECHAS[e.key]
      if (flecha && !e.metaKey && !e.ctrlKey) {
        if (nudgeSelection(flecha, e.shiftKey, e.altKey)) e.preventDefault()
        return
      }

      // ⌫/Supr: borra la selección — efectos si los hay, capas si no.
      if (!e.metaKey && !e.ctrlKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault()
        if (useStore.getState().selectedEffectIds.length > 0) {
          removeSelectedEffects()
        } else {
          for (const id of removeSelectedNodes()) forgetLayerImage(id)
        }
        return
      }

      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'c') {
        e.preventDefault()
        copySelection()
      } else if (key === 'v') {
        e.preventDefault()
        // Las capas pegadas duplican su fichero guardado bajo el id nuevo.
        for (const [oldId, newId] of pasteClipboard()) {
          void duplicateLayerImage(oldId, newId)
        }
      } else if (key === 'd') {
        e.preventDefault()
        for (const [oldId, newId] of duplicateSelected()) {
          void duplicateLayerImage(oldId, newId)
        }
      } else if (key === '=' || key === '+' || key === '-' || key === '0' || key === '1') {
        // Zoom de la vista. Se le quitan al navegador, que haría zoom de la
        // interfaz entera en vez del lienzo.
        e.preventDefault()
        const engine = engineRef.current
        if (key === '-') engine?.zoomBy(0.8)
        else if (key === '0') engine?.fitView()
        else if (key === '1') engine?.zoomToActualPixels()
        else engine?.zoomBy(1.25)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    undo,
    redo,
    copySelection,
    pasteClipboard,
    duplicateSelected,
    removeSelectedNodes,
    removeSelectedEffects,
    selectEffects,
  ])

  async function onAudioFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setAudioError(null)
    setPlaying(false)
    // El nombre se pone YA: cargar un archivo largo tarda un momento y quedarse
    // sin señal de que ha pasado algo es la misma sensación de avería que se
    // quiere quitar de en medio.
    setAudioName(file.name)
    try {
      // La pista se da por cargada cuando el navegador confirma que sabe leerla.
      // Si no puede (AIFF, ALAC…), `loadFile` lo intenta rescatar y, si tampoco,
      // lanza con el motivo ya escrito para enseñarlo.
      await audioEngine.loadFile(file)
      rememberAudio(file)
    } catch (error) {
      setAudioName(null)
      setAudioError(error instanceof Error ? error.message : 'No se ha podido cargar el audio.')
    }
  }

  return (
    <div className="app">
      {/*
        La tarjeta gráfica ha perdido el contexto de WebGL. Sin este aviso la
        aplicación se queda enseñando el último fotograma, sin error y sin nada
        que se mueva: parece colgada. Rehacer texturas, shaders y estelas es un
        trabajo que hoy no se hace, así que lo honesto es decirlo y pedir que se
        recargue — el proyecto está guardado, no se pierde nada.
      */}
      {glLost && (
        <div className="gl-lost" role="alert">
          La tarjeta gráfica ha reiniciado el contexto de vídeo y la
          previsualización se ha detenido. Recarga la página para seguir: tu
          proyecto está guardado. Si pasa al exportar, prueba con menos calidad
          o un formato más pequeño.
        </div>
      )}

      {/*
        Todo fallo de sonido acaba aquí. Antes no acababa en ningún sitio: el
        botón de reproducir se quedaba apagado y no había forma de saber que el
        archivo era de un formato que este navegador no lee.
      */}
      {audioError && (
        <div className="audio-error" role="alert">
          <span>{audioError}</span>
          <a href="/diagnostico.html" target="_blank" rel="noreferrer">
            Comprobar el sonido
          </a>
          <button
            className="icon-btn"
            onClick={() => setAudioError(null)}
            aria-label="Cerrar el aviso"
          >
            ✕
          </button>
        </div>
      )}
      <header className="topbar">
        <span className="brand">audioreactive</span>
        <span className="tag">boceto · efectos</span>
        <div className="history">
          <button
            className="icon-btn"
            onClick={undo}
            disabled={!canUndo}
            title="Deshacer (⌘Z)"
          >
            ↶
          </button>
          <button
            className="icon-btn"
            onClick={redo}
            disabled={!canRedo}
            title="Rehacer (⌘⇧Z)"
          >
            ↷
          </button>
        </div>
      </header>

      <div className="body">
        <aside className="panel">
          <ProjectsPanel />

          <section className="group">
            <h2>Audio</h2>
            <button className="load-btn" onClick={() => audioInput.current?.click()}>
              🎵 {audioName ? 'Cambiar audio' : 'Cargar MP3'}
            </button>
            {audioName && <p className="filename">{audioName}</p>}

            {/*
              El auto-gain estaba funcionando sin que se viera por ninguna parte:
              corregía la reacción de todos los efectos y no había forma de saber
              cuánto ni de apagarlo. Un ajuste que cambia el resultado y no se
              puede ni ver ni desactivar es indistinguible de un fallo.
            */}
            <label className="check-row" title="Iguala cuánto reaccionan los efectos entre temas de volumen distinto. No cambia el volumen al que suena la música.">
              <input
                type="checkbox"
                checked={autoGain}
                onChange={(e) => setAutoGain(e.target.checked)}
              />
              <span>Igualar volumen entre temas</span>
            </label>
            {/* Basta con que haya pista o medida: colgarlo del nombre del
                fichero dejaba el dato escondido cuando el audio se carga por
                cualquier vía que no lo rellene. */}
            {(audioName || trackLufs !== null) && (
              <p className="hint no-margin">
                {trackLufs === null
                  ? 'Midiendo la sonoridad…'
                  : autoGain
                    ? `${trackLufs.toFixed(1)} LUFS · corrigiendo ${correccionDb >= 0 ? '+' : ''}${correccionDb.toFixed(1)} dB`
                    : `${trackLufs.toFixed(1)} LUFS · sin corregir`}
                {autoGain && Math.abs(correccionDb) >= 12 && ' (al tope)'}
              </p>
            )}
          </section>

          {/* Debajo del audio a propósito: el pulso es una propiedad de la
              canción, y ahí es donde se va a buscar. */}
          <TempoPanel />

          <LayersPanel />

          <section className="group">
            <h2>Formato de mesa</h2>
            <div className="format-list">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  className={`format-btn ${f.id === format.id ? 'active' : ''}`}
                  onClick={() => setFormat(f)}
                >
                  <span className="format-label">{f.label}</span>
                  <span className="format-dims">
                    {f.width} × {f.height}
                  </span>
                </button>
              ))}
            </div>

            <div className="size-row">
              <label className="size-field">
                <span>Ancho</span>
                <input
                  type="number"
                  min={MIN_CANVAS}
                  max={maxLado}
                  step={2}
                  value={format.width}
                  onChange={(e) => setFormatSize(Number(e.target.value), format.height)}
                />
              </label>
              <span className="size-x">×</span>
              <label className="size-field">
                <span>Alto</span>
                <input
                  type="number"
                  min={MIN_CANVAS}
                  max={maxLado}
                  step={2}
                  value={format.height}
                  onChange={(e) => setFormatSize(format.width, Number(e.target.value))}
                />
              </label>
            </div>
            <p className="hint no-margin size-note">
              {megapixeles.toFixed(1)} Mpx · máximo {maxLado} px por lado en esta
              tarjeta gráfica. Los lados van a número par: H.264 no admite
              impares y fallaría el export de vídeo.
              {megapixeles > 4 && ' Ojo: a este tamaño los filtros y las estelas van a pesar bastante.'}
            </p>

            <label className="field-label color-row">
              <span>Color de mesa</span>
              <input
                type="color"
                value={canvasColor}
                onChange={(e) => setCanvasColor(e.target.value, true)}
              />
            </label>
          </section>

          <ExportPanel />
        </aside>

        <main className="stage-area">
          <PixiCanvas />
          <PreviewQuality />
        </main>

        <EffectsPanel />
      </div>

      <Timeline />

      <input
        ref={audioInput}
        type="file"
        accept="audio/*"
        hidden
        onChange={onAudioFile}
      />
    </div>
  )
}
