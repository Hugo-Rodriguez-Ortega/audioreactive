import { useEffect, useRef } from 'react'
import { VisualEngine, engineRef, notifyEngineChanged } from './VisualEngine'
import { useStore } from '../store/useStore'
import { structuralKey } from '../store/tree'
import { seleccionMovible } from './canvasDrag'
import { SelectionFrame } from '../ui/SelectionFrame'
import { canTogglePlayback, togglePlayback } from '../ui/transport'
import { onCameraPermissionChanged } from './cameras'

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
    let dejarCamaras: (() => void) | null = null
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
      // Al conceder permiso de cámara, las capas que lo esperaban reintentan.
      dejarCamaras = onCameraPermissionChanged(() => engine.syncLayers(useStore.getState().layers))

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

    const host = hostRef.current!

    /*
      Rueda y trackpad. Tres gestos llegan por el MISMO evento 'wheel' y se
      distinguen por la tecla que los acompaña:

      - Pellizco del trackpad: macOS lo manda como rueda con ctrlKey → zoom.
      - ⌘ + rueda del ratón → zoom.
      - Sin tecla: dos dedos en el trackpad, o la rueda del ratón → desplazar.

      El zoom va hacia el cursor, no hacia el centro: lo que se quiere mirar de
      cerca es lo que hay debajo del puntero.
    */
    const onWheel = (e: WheelEvent) => {
      const engine = localEngine.current
      if (!engine) return
      e.preventDefault()
      // deltaMode 1 son líneas (Firefox con ratón) y 2 páginas: a píxeles.
      const unidad = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? host.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        // Un pellizco manda deltas de unos pocos píxeles y una muesca de rueda,
        // unos cien: sin acotar, cada muesca multiplicaría el zoom por 2,7.
        const paso = Math.max(-50, Math.min(50, e.deltaY * unidad))
        engine.zoomAt(Math.exp(-paso * 0.01), e.clientX, e.clientY)
      } else {
        engine.panBy(-e.deltaX * unidad, -e.deltaY * unidad)
      }
    }
    const onDblClick = () => localEngine.current?.fitView()
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('dblclick', onDblClick)

    /*
      Espacio. Mantenido, el arrastre desplaza la vista en vez de mover la
      selección (como Figma); un toque corto sin arrastrar reproduce o pausa
      (como Ableton).

      «Corto» tiene tope a propósito: quien mantiene Espacio para desplazarse y
      se lo piensa antes de hacer clic no quiere que al soltar arranque la
      música. Solo cuenta como toque si se suelta antes de `TOQUE_MS`.
    */
    const TOQUE_MS = 500
    let espacio: { desde: number; usado: boolean } | null = null

    const escribiendo = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

    const soltarEspacio = () => {
      espacio = null
      host.classList.remove('panear')
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || escribiendo(e.target)) return
      // Si no, el navegador desplazaría la página o pulsaría el botón con el foco.
      e.preventDefault()
      if (e.repeat || espacio) return
      espacio = { desde: performance.now(), usado: false }
      host.classList.add('panear')
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !espacio) return
      e.preventDefault()
      const toque = !espacio.usado && performance.now() - espacio.desde < TOQUE_MS
      soltarEspacio()
      if (toque && canTogglePlayback()) void togglePlayback()
    }
    // Cambiar de ventana con Espacio pulsado: el keyup no llega nunca, y el
    // lienzo se quedaría para siempre en modo mano.
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', soltarEspacio)

    // El botón central, en Windows y Linux, arranca el autodesplazamiento del
    // navegador en `mousedown`; prevenirlo en `pointerdown` no basta.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault()
    }
    host.addEventListener('mousedown', onMouseDown)

    /** Desplazamiento de la vista en curso (Espacio + arrastrar, o botón central). */
    let paneo: { pointerId: number; lastX: number; lastY: number } | null = null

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
      // Desplazar la vista tiene prioridad sobre mover la selección.
      if ((espacio && e.button === 0) || e.button === 1) {
        // Con Espacio pulsado y un clic, soltar Espacio ya no es un toque.
        if (espacio) espacio.usado = true
        paneo = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY }
        host.setPointerCapture(e.pointerId)
        host.classList.add('panando')
        e.preventDefault()
        // Que no llegue a React: un asa del marco bajo el cursor escucharía el
        // mismo gesto y escalaría la capa mientras se desplaza la vista.
        e.stopPropagation()
        return
      }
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
      if (paneo && e.pointerId === paneo.pointerId) {
        localEngine.current?.panBy(e.clientX - paneo.lastX, e.clientY - paneo.lastY)
        paneo.lastX = e.clientX
        paneo.lastY = e.clientY
        return
      }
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
      if (paneo && e.pointerId === paneo.pointerId) {
        if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
        paneo = null
        host.classList.remove('panando')
        return
      }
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
      dejarCamaras?.()
      window.removeEventListener('resize', onResize)
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('dblclick', onDblClick)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', soltarEspacio)
      host.removeEventListener('mousedown', onMouseDown)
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
