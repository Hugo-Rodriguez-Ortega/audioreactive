import { useEffect, useRef } from 'react'
import { VisualEngine, engineRef, notifyEngineChanged } from './VisualEngine'
import { useStore } from '../store/useStore'
import { structuralKey } from '../store/tree'

export function PixiCanvas() {
  const hostRef = useRef<HTMLDivElement>(null)
  const localEngine = useRef<VisualEngine | null>(null)
  const format = useStore((s) => s.format)
  /**
   * La HUELLA de la estructura, no la pila de capas.
   *
   * Suscribirse a `layers` volvía a renderizar este componente y a reconciliar
   * el motor entero en cada cambio del documento, incluido cada tic de un
   * deslizador (~60/s). Con la huella, arrastrar un mando no produce ni un
   * render ni un reconciliado: el valor nuevo lo lee `animate` del store en el
   * fotograma siguiente, que es por donde ya pasaba.
   */
  const estructura = useStore((s) => structuralKey(s.layers))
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
      notifyEngineChanged()

      /**
       * Pérdida del contexto de WebGL.
       *
       * Pasa de verdad: un export a ×3 con texturas grandes, el sistema
       * recuperando la GPU, o el portátil cambiando de tarjeta. Sin escucharlo,
       * la aplicación se queda muerta enseñando el último fotograma — sin error,
       * sin aviso, y con el usuario esperando a que termine un render que ya no
       * avanza.
       *
       * `preventDefault()` es obligatorio: sin él el navegador ni siquiera
       * intenta restaurar el contexto. Aun así, rehacer texturas, shaders y
       * estelas es un trabajo que aquí no se hace, así que lo honesto es
       * decirlo y pedir que se recargue en vez de fingir que se sigue.
       */
      const lienzo = engine.app.canvas as HTMLCanvasElement
      lienzo.addEventListener('webglcontextlost', (e) => {
        e.preventDefault()
        useStore.getState().setGlLost(true)
      })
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
      notifyEngineChanged()
    }
  }, [])

  // Reaccionar a cambios de formato.
  useEffect(() => {
    localEngine.current?.resize()
  }, [format])

  // Reaccionar a los cambios de ESTRUCTURA de la pila (altas, bajas, orden,
  // efectos, máscaras, medios…): el motor reconcilia lo que haga falta. Los
  // valores de los mandos no entran aquí a propósito — ver `structuralKey`.
  useEffect(() => {
    localEngine.current?.syncLayers(useStore.getState().layers)
  }, [estructura])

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
