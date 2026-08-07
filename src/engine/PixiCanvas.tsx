import { useEffect, useRef } from 'react'
import { VisualEngine, engineRef } from './VisualEngine'
import { useStore } from '../store/useStore'

export function PixiCanvas() {
  const hostRef = useRef<HTMLDivElement>(null)
  const localEngine = useRef<VisualEngine | null>(null)
  const format = useStore((s) => s.format)
  const layers = useStore((s) => s.layers)
  const canvasColor = useStore((s) => s.canvasColor)
  const previewQuality = useStore((s) => s.previewQuality)

  // Crear el motor una sola vez.
  useEffect(() => {
    let disposed = false
    const engine = new VisualEngine()

    engine.init(hostRef.current!).then(() => {
      if (disposed) {
        engine.destroy()
        return
      }
      localEngine.current = engine
      // Publicar el motor para quien vive fuera de React (el exportador).
      engineRef.current = engine
      engine.setPreviewQuality(useStore.getState().previewQuality)
      // Restaurar la pila de capas ya presente antes de montar.
      engine.syncLayers(useStore.getState().layers)
    })

    const onResize = () => localEngine.current?.resize()
    window.addEventListener('resize', onResize)

    // Zoom por pellizco: en trackpad, el pellizco llega como 'wheel' con ctrlKey.
    const host = hostRef.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      localEngine.current?.zoomBy(Math.exp(-e.deltaY * 0.01))
    }
    const onDblClick = () => localEngine.current?.resetZoom()
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('dblclick', onDblClick)

    return () => {
      disposed = true
      window.removeEventListener('resize', onResize)
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('dblclick', onDblClick)
      localEngine.current?.destroy()
      localEngine.current = null
      engineRef.current = null
    }
  }, [])

  // Reaccionar a cambios de formato.
  useEffect(() => {
    localEngine.current?.resize()
  }, [format])

  // Reaccionar a cualquier cambio en la pila de capas (imágenes, efectos,
  // opacidad, fusión, orden…): el motor reconcilia lo que haga falta.
  useEffect(() => {
    localEngine.current?.syncLayers(layers)
  }, [layers])

  // Reaccionar a cambios de la calidad de previsualización.
  useEffect(() => {
    localEngine.current?.setPreviewQuality(previewQuality)
  }, [previewQuality])

  // Reaccionar a cambios del color de mesa.
  useEffect(() => {
    localEngine.current?.setCanvasColor(canvasColor)
  }, [canvasColor])

  return <div className="pixi-host" ref={hostRef} />
}
