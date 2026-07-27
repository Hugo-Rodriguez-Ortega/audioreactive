import { useRef, useEffect } from 'react'
import { PixiCanvas } from './engine/PixiCanvas'
import { Timeline } from './ui/Timeline'
import { EffectsPanel } from './ui/EffectsPanel'
import { ExportPanel } from './ui/ExportPanel'
import { LayersPanel } from './ui/LayersPanel'
import { audioEngine } from './engine/audio'
import { useStore, FORMATS, MAX_CANVAS, MIN_CANVAS } from './store/useStore'
import { engineRef } from './engine/VisualEngine'
import { useSession, rememberAudio, clearSession } from './store/useSession'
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
  const pasteEffects = useStore((s) => s.pasteEffects)

  const setFormatSize = useStore((s) => s.setFormatSize)
  const audioInput = useRef<HTMLInputElement>(null)

  // Tope real de la GPU: pasarse no da un error claro, salen texturas negras.
  const maxLado = Math.min(MAX_CANVAS, engineRef.current?.maxTextureSize ?? MAX_CANVAS)
  const megapixeles = (format.width * format.height) / 1e6

  // Restaura la sesión anterior y la mantiene guardada.
  useSession()

  // Reset del play cuando el audio termina.
  useEffect(() => {
    audioEngine.onEnded(() => setPlaying(false))
  }, [setPlaying])

  // Atajos de teclado: deshacer / rehacer y pegar efectos.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return
      // No secuestrar el pegado dentro de un campo del formulario.
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'v') {
        e.preventDefault()
        pasteEffects()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, pasteEffects])

  function onAudioFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    audioEngine.loadFile(file)
    setAudioName(file.name)
    setPlaying(false)
    rememberAudio(file)
    e.target.value = ''
  }

  async function onReset() {
    await clearSession()
    location.reload()
  }

  return (
    <div className="app">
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
          <section className="group">
            <h2>Audio</h2>
            <button className="load-btn" onClick={() => audioInput.current?.click()}>
              🎵 {audioName ? 'Cambiar audio' : 'Cargar MP3'}
            </button>
            {audioName && <p className="filename">{audioName}</p>}
          </section>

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

          <section className="group">
            <h2>Sesión</h2>
            <p className="hint no-margin">
              Lo que montas se guarda solo en este navegador: al volver siguen
              aquí el audio, las capas y sus efectos.
            </p>
            <button className="load-btn reset-btn" onClick={onReset}>
              Empezar de cero
            </button>
          </section>
        </aside>

        <main className="stage-area">
          <PixiCanvas />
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
