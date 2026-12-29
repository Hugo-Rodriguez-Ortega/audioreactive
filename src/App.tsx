import { lang, setLang, type Lang } from './i18n'
import { t } from './i18n'
import { useRef, useEffect } from 'react'
import { PixiCanvas } from './engine/PixiCanvas'
import { CompositionBar } from './ui/CompositionBar'
import { KeyframeLanes } from './ui/KeyframeLanes'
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
} from './store/useSession'
import { useProjects } from './store/useProjects'
import { ProjectsPanel } from './ui/ProjectsPanel'
import { TempoPanel } from './ui/TempoPanel'
import { AudioPanel } from './ui/AudioPanel'
import { PreviewQuality } from './ui/PreviewQuality'
import { useMaxTextureSize } from './ui/useMaxTextureSize'
import { NumberValue } from './ui/NumberValue'
import { isTyping } from './ui/isTyping'
import { isLocked } from './ui/isLocked'
import './App.css'

export default function App() {
  const format = useStore((s) => s.format)
  const setFormat = useStore((s) => s.setFormat)
  const canvasColor = useStore((s) => s.canvasColor)
  const setCanvasColor = useStore((s) => s.setCanvasColor)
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
  const saveError = useProjects((s) => s.saveError)
  const loadedId = useProjects((s) => s.loadedId)
  const openElsewhere = useProjects((s) => s.openElsewhere)
  const audioError = useStore((s) => s.audioError)
  const setAudioError = useStore((s) => s.setAudioError)
  const autoGain = useStore((s) => s.autoGain)
  const trackLufs = useStore((s) => s.trackLufs)
  // How many dB are being corrected RIGHT NOW: 0 if it is off or if the track
  // has not been measured yet.
  const correccionDb = autoGain && trackLufs !== null ? autoGainDb(trackLufs) : 0
  const setFormatSize = useStore((s) => s.setFormatSize)
  const audioInput = useRef<HTMLInputElement>(null)

  // The GPU's real limit: going over it does not give a clear error, it gives
  // black textures. Through the hook and not by reading `engineRef` here: the
  // engine does not exist on the first render, and with no subscription the
  // notice was stuck with the fallback value.
  const maxLado = Math.min(MAX_CANVAS, useMaxTextureSize())
  const megapixeles = (format.width * format.height) / 1e6

  // Restores the previous session and keeps it saved.
  useSession()

  /**
   * The ONE place that decides how much is corrected.
   *
   * The worker does the measuring and the setting lives in the document;
   * joining them here keeps two places from ruling over the same number. It
   * runs again when the switch is turned off, and then leaves the correction at
   * 0.
   */
  useEffect(() => {
    audioEngine.setAutoGainDb(correccionDb)
  }, [correccionDb])

  // Resetting play when the audio ends.
  useEffect(() => {
    audioEngine.onEnded(() => setPlaying(false))
  }, [setPlaying])

  // Files dropped anywhere load through the same inputs as the buttons. Without
  // this the browser opens the file and the session is gone.
  useEffect(() => {
    const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const onDragOver = (e: DragEvent) => {
      if (carriesFiles(e)) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      if (isLocked()) return e.preventDefault()
      if (!carriesFiles(e)) return
      e.preventDefault()
      const layers = new DataTransfer()
      const audio = new DataTransfer()
      for (const file of e.dataTransfer!.files) {
        ;(file.type.startsWith('audio/') ? audio : layers).items.add(file)
      }
      const deliver = (input: HTMLInputElement | null, data: DataTransfer) => {
        if (!input || data.files.length === 0) return
        input.files = data.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
      }
      deliver(document.querySelector('#layer-files'), layers)
      deliver(audioInput.current, audio)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  // Keyboard shortcuts: undo/redo, copy/paste/duplicate and delete.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isLocked()) return
      // Do not hijack anything inside a form field.
      if (isTyping(e.target)) return
      const tag = (e.target as HTMLElement | null)?.tagName

      // Esc: drop the effect selection (⌘C copies layers again).
      if (e.key === 'Escape') {
        selectEffects([])
        return
      }

      // Arrows: nudge the selection around the stage, the same as dragging it.
      const flecha = FLECHAS[e.key]
      // A focused slider or list keeps its arrows.
      if (flecha && !e.metaKey && !e.ctrlKey && tag !== 'INPUT' && tag !== 'SELECT') {
        if (nudgeSelection(flecha, e.shiftKey, e.altKey)) e.preventDefault()
        return
      }

      // ⌫/Del: deletes the selection — effects if there are any, layers if not.
      if (!e.metaKey && !e.ctrlKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault()
        if (useStore.getState().selectedEffectIds.length > 0) {
          removeSelectedEffects()
        } else {
          removeSelectedNodes()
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
        // Pasted layers duplicate their saved file under the new id.
        for (const [oldId, newId] of pasteClipboard()) {
          void duplicateLayerImage(oldId, newId)
        }
      } else if (key === 'd') {
        e.preventDefault()
        for (const [oldId, newId] of duplicateSelected()) {
          void duplicateLayerImage(oldId, newId)
        }
      } else if (key === '=' || key === '+' || key === '-' || key === '0' || key === '1') {
        // View zoom. Taken away from the browser, which would zoom the whole
        // interface instead of the canvas.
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
    // The name goes up RIGHT AWAY: loading a long file takes a moment, and
    // being left with no sign that anything happened is the same feeling of
    // breakage this is meant to get rid of.
    setAudioName(file.name)
    try {
      // The track counts as loaded when the browser confirms it can read it. If
      // it cannot (AIFF, ALAC…), `loadFile` tries to rescue it and, failing
      // that, throws with the reason already written out to be shown.
      await audioEngine.loadFile(file)
      rememberAudio(file)
    } catch (error) {
      setAudioName(null)
      setAudioError(error instanceof Error ? error.message : t('No se ha podido cargar el audio.'))
    }
  }

  return (
    <div className="app">
      {/*
        The graphics card has lost the WebGL context. Without this notice the
        application sits there showing the last frame, with no error and nothing
        moving: it looks hung. Rebuilding textures, shaders and trails is work
        that is not done today, so the honest thing is to say so and ask for a
        reload — the project is saved, nothing is lost.
      */}
      {saveError && (
        <div className="gl-lost" role="alert">
          {saveError}
          {openElsewhere && (
            <>
              {' '}
              <button onClick={() => void useProjects.getState().takeControl()}>
                {t('Editar aquí (se abre lo último guardado)')}
              </button>
            </>
          )}
        </div>
      )}

      {glLost && (
        <div className="gl-lost" role="alert">
          {t('La tarjeta gráfica ha reiniciado el contexto de vídeo y la previsualización se ha detenido. Recarga la página para seguir: tu proyecto está guardado. Si pasa al exportar, prueba con menos calidad o un formato más pequeño.')}
        </div>
      )}

      {/*
        Every sound failure ends up here. It used to end up nowhere: the play
        button stayed dark and there was no way to know the file was in a format
        this browser does not read.
      */}
      {audioError && (
        <div className="audio-error" role="alert">
          <span>{audioError}</span>
          <a href="/diagnostico.html" target="_blank" rel="noreferrer">
            {t('Comprobar el sonido')}
          </a>
          <button
            className="icon-btn"
            onClick={() => setAudioError(null)}
            aria-label={t('Cerrar el aviso')}
          >
            ✕
          </button>
        </div>
      )}
      <header className="topbar">
        <span className="brand">{t('audioreactive')}</span>
        <span className="tag">{t('boceto · efectos')}</span>
        <div className="history">
          <button
            className="icon-btn"
            onClick={undo}
            disabled={!canUndo}
            title={t('Deshacer (⌘Z)')}
          >
            ↶
          </button>
          <button
            className="icon-btn"
            onClick={redo}
            disabled={!canRedo}
            title={t('Rehacer (⌘⇧Z)')}
          >
            ↷
          </button>
        </div>
        <select
          className="lang-select"
          aria-label="Language / Idioma"
          value={lang}
          onChange={(e) => setLang(e.target.value as Lang)}
        >
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </header>

      <div className="body">
        <aside className="panel">
          <ProjectsPanel />

          <AudioPanel onLoadFile={() => audioInput.current?.click()} />

          {/* Debajo del audio a propósito: el pulso es una propiedad de la
              canción, y ahí es donde se va a buscar. */}
          <TempoPanel />

          {/* By project: its notices do not follow to the next one. */}
          <LayersPanel key={loadedId} />

          <section className="group">
            <h2>{t('Formato de mesa')}</h2>
            <div className="format-list">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  className={`format-btn ${f.id === format.id ? 'active' : ''}`}
                  onClick={() => setFormat(f)}
                  // A preset that does not fit this graphics card is not
                  // offered: choosing it would clamp the side without warning.
                  disabled={Math.max(f.width, f.height) > maxLado}
                  title={
                    Math.max(f.width, f.height) > maxLado
                      ? t('Esta tarjeta gráfica llega a {0} px por lado', maxLado)
                      : undefined
                  }
                >
                  <span className="format-label">{f.label}</span>
                  <span className="format-dims">
                    {f.width} × {f.height}
                  </span>
                </button>
              ))}
            </div>

            <div className="size-row">
              <div className="size-field">
                <span>{t('Ancho')}</span>
                <NumberValue
                  title={t('Ancho en píxeles')}
                  value={format.width}
                  min={MIN_CANVAS}
                  max={maxLado}
                  step={2}
                  onChange={(v) => setFormatSize(v, format.height)}
                />
              </div>
              <span className="size-x">×</span>
              <div className="size-field">
                <span>{t('Alto')}</span>
                <NumberValue
                  title={t('Alto en píxeles')}
                  value={format.height}
                  min={MIN_CANVAS}
                  max={maxLado}
                  step={2}
                  onChange={(v) => setFormatSize(format.width, v)}
                />
              </div>
            </div>
            <p className="hint no-margin size-note">
              {megapixeles.toFixed(1)} {t('Mpx · máximo')} {maxLado} {t('px por lado en esta tarjeta gráfica. Los lados van a número par: H.264 no admite impares y fallaría el export de vídeo.')}
              {megapixeles > 4 && t(' Ojo: a este tamaño los filtros y las estelas van a pesar bastante.')}
            </p>

            <label className="field-label color-row">
              <span>{t('Color de mesa')}</span>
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
          <CompositionBar />
        </main>

        <EffectsPanel />
      </div>

      <KeyframeLanes />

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
