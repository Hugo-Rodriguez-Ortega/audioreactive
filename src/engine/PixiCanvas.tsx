import { useEffect, useRef } from 'react'
import { VisualEngine, engineRef, notifyEngineChanged } from './VisualEngine'
import { useStore } from '../store/useStore'
import { structuralKey } from '../store/tree'
import { seleccionMovible } from './canvasDrag'
import { SelectionFrame } from '../ui/SelectionFrame'

export function PixiCanvas() {
  const hostRef = useRef<HTMLDivElement>(null)
  const localEngine = useRef<VisualEngine | null>(null)
  const format = useStore((s) => s.format)
  /** Solo para el cursor: sin nada seleccionado, el lienzo no se arrastra. */
  const haySeleccion = useStore((s) => s.selectedLayerIds.length > 0)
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

    /*
      Arrastrar la selección por el lienzo.

      Se arrastra desde CUALQUIER punto y siempre se mueve lo que está
      seleccionado, no lo que hay bajo el cursor. Es a propósito: quién manda es
      el panel de capas, así que el mismo gesto hace lo mismo caiga donde caiga
      —también sobre una capa transparente, o fuera de la mesa—, y no hace falta
      acertarle a los píxeles de una capa que a lo mejor ni se ve.

      Se lleva la cuenta de DOS acumulados en píxeles de pantalla: el que se
      pide y el que ya se ha escrito. Sin esa pareja, ⇧ no podría soltarse a
      mitad de gesto: al bloquear el eje habría que tirar lo andado en el otro,
      y al soltar ⇧ la capa daría un salto en vez de recuperar su sitio.
    */
    let gestos = 0
    let gesto: {
      pointerId: number
      lastX: number
      lastY: number
      pedidoX: number
      pedidoY: number
      escritoX: number
      escritoY: number
      clave: string
    } | null = null

    const onPointerDown = (e: PointerEvent) => {
      // Solo el botón principal. Con Ctrl, macOS emula el botón derecho.
      if (e.button !== 0 || e.ctrlKey) return
      /*
        Un asa del marco no arrastra la capa además de escalarla.

        No basta con que el asa llame a `stopPropagation`: React engancha sus
        manejadores en la RAÍZ de la aplicación, que está por encima de este
        hueco, así que este listener nativo se dispara ANTES de que el asa se
        entere de nada. Hay que mirar de dónde viene el gesto.
      */
      if (e.target instanceof Element && e.target.closest('.selection-frame')) return
      if (seleccionMovible().length === 0) return
      gesto = {
        pointerId: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
        pedidoX: 0,
        pedidoY: 0,
        escritoX: 0,
        escritoY: 0,
        // Clave única por gesto: con una fija, dos arrastres seguidos se
        // fundirían en una sola entrada del historial y deshacer devolvería los
        // dos de golpe.
        clave: `tr:drag:${++gestos}`,
      }
      host.setPointerCapture(e.pointerId)
      host.classList.add('arrastrando')
      e.preventDefault()
    }

    const onPointerMove = (e: PointerEvent) => {
      const engine = localEngine.current
      if (!gesto || !engine || e.pointerId !== gesto.pointerId) return

      // ⌥ divide el recorrido: el mismo gesto mueve la cuarta parte, que es lo
      // que hace falta para colocar algo al píxel con el zoom bajo.
      const fino = e.altKey ? 0.25 : 1
      gesto.pedidoX += (e.clientX - gesto.lastX) * fino
      gesto.pedidoY += (e.clientY - gesto.lastY) * fino
      gesto.lastX = e.clientX
      gesto.lastY = e.clientY

      // ⇧ bloquea el eje que más se ha recorrido.
      let objetivoX = gesto.pedidoX
      let objetivoY = gesto.pedidoY
      if (e.shiftKey) {
        if (Math.abs(objetivoX) >= Math.abs(objetivoY)) objetivoY = 0
        else objetivoX = 0
      }

      const incX = objetivoX - gesto.escritoX
      const incY = objetivoY - gesto.escritoY
      if (incX === 0 && incY === 0) return
      gesto.escritoX = objetivoX
      gesto.escritoY = objetivoY

      // Un delta POR NODO: cada uno puede colgar de un grupo distinto, y el
      // mismo empujón de ratón significa otro número dentro de un grupo girado.
      const deltas = seleccionMovible().map((id) => ({ id, ...engine.dragDelta(id, incX, incY) }))
      useStore.getState().moveNodes(deltas, gesto.clave)
    }

    const onPointerUp = (e: PointerEvent) => {
      if (!gesto || e.pointerId !== gesto.pointerId) return
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
      gesto = null
      host.classList.remove('arrastrando')
    }

    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('pointercancel', onPointerUp)

    return () => {
      disposed = true
      window.removeEventListener('resize', onResize)
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('dblclick', onDblClick)
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('pointercancel', onPointerUp)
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

  return (
    <div className={`pixi-host${haySeleccion ? ' arrastrable' : ''}`} ref={hostRef}>
      {/* El marco va DENTRO del hueco del lienzo para poder situarse en sus
          coordenadas, pero fuera del render: nunca entra en un export. */}
      <SelectionFrame />
    </div>
  )
}
