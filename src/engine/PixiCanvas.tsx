import { useCallback, useEffect, useRef, useState } from 'react'
import { isTyping } from '../ui/isTyping'
import { isLocked } from '../ui/isLocked'
import { VisualEngine, engineRef, notifyEngineChanged } from './VisualEngine'
import { useStore } from '../store/useStore'
import { findNode, isGroup, structuralKey } from '../store/tree'
import { seleccionMovible, SNAP_PX, snapContext, snapLines } from './canvasDrag'
import { snapBox } from './snap'
import { lockedIds } from '../store/lockSolo'
import { GuidesOverlay } from '../ui/GuidesOverlay'
import { dentro, elegirEn, entrarEn, type Medir } from './canvasPick'
import { SelectionFrame } from '../ui/SelectionFrame'
import { TextEditOverlay } from '../ui/TextEditOverlay'
import { PathEditor } from '../ui/PathEditor'
import { canTogglePlayback, togglePlayback } from '../ui/transport'
import { onCameraPermissionChanged } from './cameras'

export function PixiCanvas() {
  const hostRef = useRef<HTMLDivElement>(null)
  const localEngine = useRef<VisualEngine | null>(null)
  const format = useStore((s) => s.format)
  /**
   * The structure's FINGERPRINT, not the layer stack.
   *
   * Subscribing to `layers` re-rendered this component and reconciled the whole
   * engine on every document change, including every tick of a slider (~60/s).
   * With the fingerprint, dragging a control produces neither a render nor a
   * reconciliation: the new value is read by `animate` from the store on the
   * next frame, which is where it already passed through.
   */
  const estructura = useStore((s) => structuralKey(s.layers))
  const canvasColor = useStore((s) => s.canvasColor)
  const previewQuality = useStore((s) => s.previewQuality)
  /** The text layer being edited over the canvas (double click). */
  const [editando, setEditando] = useState<string | null>(null)
  const cerrarEdicion = useCallback(() => setEditando(null), [])
  /** The path being drawn or edited with the pen. */
  const pathEditing = useStore((s) => s.pathEditing)
  const penLocked = useStore(
    (s) => s.pathEditing !== null && lockedIds(s.layers).has(s.pathEditing.id),
  )

  // Creating the engine once only.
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
      // Publishing the engine for whoever lives outside React (the exporter).
      engineRef.current = engine
      engine.setPreviewQuality(useStore.getState().previewQuality)
      // Restoring the layer stack already present before mounting.
      engine.syncLayers(useStore.getState().layers)
      notifyEngineChanged()
      // When camera permission is granted, the layers waiting for it try again.
      dejarCamaras = onCameraPermissionChanged(() => engine.syncLayers(useStore.getState().layers))

      /**
       * Losing the WebGL context.
       *
       * It really happens: an export at ×3 with large textures, the system
       * reclaiming the GPU, or the laptop switching graphics card. Without
       * listening for it, the application sits there dead showing the last frame
       * — no error, no warning, and the user waiting for a render that is no
       * longer advancing.
       *
       * `preventDefault()` is mandatory: without it the browser does not even
       * try to restore the context. Even so, rebuilding textures, shaders and
       * trails is work that is not done here, so the honest thing is to say so
       * and ask for a reload instead of pretending to carry on.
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
      Wheel and trackpad. Three gestures arrive through the SAME 'wheel' event
      and are told apart by the key accompanying them:

      - Trackpad pinch: macOS sends it as a wheel with ctrlKey → zoom.
      - ⌘ + mouse wheel → zoom.
      - No key: two fingers on the trackpad, or the mouse wheel → pan.

      The zoom goes towards the cursor, not towards the centre: what you want to
      look at closely is what is under the pointer.
    */
    const onWheel = (e: WheelEvent) => {
      const engine = localEngine.current
      if (!engine) return
      // Inside the text editing box, the wheel scrolls the text.
      if (e.target instanceof Element && e.target.closest('.text-edit-overlay')) return
      e.preventDefault()
      // deltaMode 1 is lines (Firefox with a mouse) and 2 pages: to pixels.
      const unidad = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? host.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        // A pinch sends deltas of a few pixels and a wheel notch about a
        // hundred: unclamped, each notch would multiply the zoom by 2.7.
        const paso = Math.max(-50, Math.min(50, e.deltaY * unidad))
        engine.zoomAt(Math.exp(-paso * 0.01), e.clientX, e.clientY)
      } else {
        engine.panBy(-e.deltaX * unidad, -e.deltaY * unidad)
      }
    }
    /** The pointer's point in viewport coordinates, which are the frame's. */
    const enHueco = (e: MouseEvent) => {
      const caja = host.getBoundingClientRect()
      return { x: e.clientX - caja.left, y: e.clientY - caja.top }
    }
    const medir: Medir = (ids) => localEngine.current?.selectionQuads(ids) ?? []
    const oculto = (id: string) => localEngine.current?.isOutOfSpan(id) ?? false

    /*
      Double click: on a selected group, it enters and picks the child
      underneath (like Figma). On empty space it fits the stage, which is what it
      always did. On a layer it does nothing: fitting the view when you meant to
      touch a layer would reframe precisely what you were looking at.
    */
    const onDblClick = (e: MouseEvent) => {
      const engine = localEngine.current
      if (!engine) return
      if (e.target instanceof Element && e.target.closest('.selection-frame, .text-edit-overlay, .path-editor')) return
      const p = enHueco(e)
      const s = useStore.getState()
      // A locked node is neither entered nor edited on the canvas.
      const activo =
        s.selectedLayerId && !lockedIds(s.layers).has(s.selectedLayerId)
          ? findNode(s.layers, s.selectedLayerId)
          : null
      // Double click on a PATH: its points are edited.
      if (
        activo &&
        !isGroup(activo) &&
        activo.shape?.kind === 'path' &&
        medir([activo.id]).some((q) => dentro(p, q.points))
      ) {
        s.setPathEditing({ id: activo.id, mode: 'edit' })
        return
      }
      // Double click on a TEXT layer: it is edited right there.
      if (
        activo &&
        !isGroup(activo) &&
        activo.mediaType === 'text' &&
        medir([activo.id]).some((q) => dentro(p, q.points))
      ) {
        setEditando(activo.id)
        return
      }
      const hijo = entrarEn(activo, medir, p, oculto)
      if (hijo) {
        s.selectLayer(hijo)
        return
      }
      if (elegirEn(s.layers, s.selectedLayerId, medir, p, oculto)) return
      engine.fitView()
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('dblclick', onDblClick)

    /*
      Space. Held down, dragging pans the view instead of moving the selection
      (like Figma); a short tap with no drag plays or pauses (like Ableton).

      «Short» has a cap on purpose: someone holding Space to pan and thinking
      twice before clicking does not want the music to start when they let go. It
      only counts as a tap if it is released before `TOQUE_MS`.
    */
    const TOQUE_MS = 500
    let espacio: { desde: number; usado: boolean } | null = null

    const soltarEspacio = () => {
      espacio = null
      host.classList.remove('panear')
    }
    const onKeyDown = (e: KeyboardEvent) => {
      // Space on a checkbox is how the keyboard ticks it.
      const casilla = e.target instanceof HTMLInputElement && /checkbox|radio/.test(e.target.type)
      if (e.code !== 'Space' || casilla || isTyping(e.target) || isLocked()) return
      // Otherwise the browser would scroll the page or press the focused button.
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
    // Switching window with Space held: the keyup never arrives, and the canvas
    // would be stuck in hand mode forever.
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', soltarEspacio)

    // The middle button, on Windows and Linux, starts the browser's autoscroll
    // on `mousedown`; preventing it on `pointerdown` is not enough.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault()
    }
    host.addEventListener('mousedown', onMouseDown)

    /** A view pan in progress (Space + drag, or the middle button). */
    let paneo: { pointerId: number; lastX: number; lastY: number } | null = null

    /*
      Selecting and dragging on the canvas, as in Figma (Hugo, 2026-09-18).

      A click picks what is underneath (see `canvasPick`) and the same gesture
      drags it; a click on empty space clears the selection. If the click falls
      inside the box of what is ALREADY selected, that is what gets dragged even
      if another layer sits on top: otherwise a full-bleed layer covering another
      would make the one below impossible to move.

      ⇧ (or ⌘) on something unselected adds it, and the drag moves the whole
      set. On something already selected, ⇧ is the axis lock if you drag, and it
      only REMOVES it from the selection if released without moving: if it
      removed on press, ⇧ + drag would stop locking the axis.

      The hit test goes by the layer's BOX, not by its pixels: a transparent area
      of the layer picks it just the same, which is what the frame shows.

      TWO accumulated totals are tracked in screen pixels: the one being asked
      for and the one already written. Without that pair, ⇧ could not be
      released mid-gesture: locking the axis would mean throwing away what was
      travelled on the other, and on releasing ⇧ the layer would jump instead of
      recovering its place.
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
      /** There was real movement (a still click is not a drag). */
      movido: boolean
      /** What the magnet works against; taken on the first move. */
      iman?: ReturnType<typeof snapContext>
      /** What to do if it is released without moving (a click, not a drag). */
      alSoltarQuieto: (() => void) | null
    } | null = null

    const onPointerDown = (e: PointerEvent) => {
      // Panning the view takes priority over moving the selection.
      if ((espacio && e.button === 0) || e.button === 1) {
        // With Space held and a click, releasing Space is no longer a tap.
        if (espacio) espacio.usado = true
        paneo = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY }
        host.setPointerCapture(e.pointerId)
        host.classList.add('panando')
        e.preventDefault()
        // Keep it from reaching React: a frame handle under the cursor would
        // hear the same gesture and scale the layer while the view pans.
        e.stopPropagation()
        return
      }
      // The primary button only. With Ctrl, macOS emulates the right button.
      if (e.button !== 0 || e.ctrlKey) return
      /*
        A frame handle does not drag the layer as well as scaling it.

        The handle calling `stopPropagation` is not enough: React attaches its
        handlers at the application's ROOT, which sits above this viewport, so
        this native listener fires BEFORE the handle hears anything at all. Where
        the gesture comes from has to be checked.
      */
      if (e.target instanceof Element && e.target.closest('.selection-frame')) return
      // The text editing box and the pen belong to the interface, not to the canvas.
      if (e.target instanceof Element && e.target.closest('.text-edit-overlay, .path-editor')) return
      const engine = localEngine.current
      if (!engine) return

      const p = enHueco(e)
      const s = useStore.getState()
      const aditivo = e.shiftKey || e.metaKey
      const movibles = seleccionMovible()
      const bajoSeleccion = medir(movibles).filter((q) => dentro(p, q.points))
      let alSoltarQuieto: (() => void) | null = null

      if (bajoSeleccion.length > 0) {
        // What is selected is dragged as it is; anything that changes the
        // selection waits to find out whether this was a click.
        const tocado = bajoSeleccion[0].id
        if (aditivo) {
          alSoltarQuieto = () => {
            const st = useStore.getState()
            const resto = st.selectedLayerIds.filter((x) => x !== tocado)
            if (resto.length) st.selectLayers(resto, resto[resto.length - 1])
            else st.clearSelection()
          }
        } else if (movibles.length > 1) {
          alSoltarQuieto = () => useStore.getState().selectLayer(tocado)
        }
      } else {
        const id = elegirEn(s.layers, s.selectedLayerId, medir, p, oculto)
        if (!id) {
          if (!aditivo) s.clearSelection()
          return
        }
        if (aditivo) s.selectLayers([...s.selectedLayerIds, id], id)
        else s.selectLayer(id)
      }

      gesto = {
        pointerId: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
        pedidoX: 0,
        pedidoY: 0,
        escritoX: 0,
        escritoY: 0,
        // A unique key per gesture: with a fixed one, two drags in a row would
        // merge into a single history entry and undo would bring both back at
        // once.
        clave: `tr:drag:${++gestos}`,
        movido: false,
        alSoltarQuieto,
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

      // ⌥ divides the travel: the same gesture moves a quarter as far, which is
      // what is needed to place something to the pixel at low zoom.
      const fino = e.altKey ? 0.25 : 1
      gesto.pedidoX += (e.clientX - gesto.lastX) * fino
      gesto.pedidoY += (e.clientY - gesto.lastY) * fino
      gesto.lastX = e.clientX
      gesto.lastY = e.clientY

      // ⇧ locks the axis that has travelled furthest.
      let objetivoX = gesto.pedidoX
      let objetivoY = gesto.pedidoY
      if (e.shiftKey) {
        if (Math.abs(objetivoX) >= Math.abs(objetivoY)) objetivoY = 0
        else objetivoX = 0
      }

      // The magnet corrects the asked-for travel; ⌘ holds it off.
      snapLines.x = snapLines.y = null
      if (useStore.getState().guides.snap) {
        if (gesto.iman === undefined) gesto.iman = snapContext()
        if (gesto.iman && !e.metaKey) {
          const { box, targets } = gesto.iman
          const moved = {
            x0: box.x0 + objetivoX,
            x1: box.x1 + objetivoX,
            y0: box.y0 + objetivoY,
            y1: box.y1 + objetivoY,
          }
          const pegado = snapBox(moved, targets, SNAP_PX)
          // An axis locked with ⇧ stays where it is.
          if (!e.shiftKey || objetivoX !== 0) {
            objetivoX += pegado.x.delta
            snapLines.x = pegado.x.line
          }
          if (!e.shiftKey || objetivoY !== 0) {
            objetivoY += pegado.y.delta
            snapLines.y = pegado.y.line
          }
        }
      }

      const incX = objetivoX - gesto.escritoX
      const incY = objetivoY - gesto.escritoY
      if (incX === 0 && incY === 0) return
      gesto.escritoX = objetivoX
      gesto.escritoY = objetivoY
      gesto.movido = true

      // One delta PER NODE: each can hang from a different group, and the same
      // mouse push means another number inside a rotated group.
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
      if (!gesto.movido) gesto.alSoltarQuieto?.()
      gesto = null
      snapLines.x = snapLines.y = null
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

  // Reacting to format changes.
  useEffect(() => {
    localEngine.current?.resize()
    // Masks and group pivots are sized to the format: rebuild them too.
    localEngine.current?.syncLayers(useStore.getState().layers)
  }, [format])

  // Reacting to the stack's STRUCTURAL changes (additions, removals, order,
  // effects, masks, media…): the engine reconciles whatever is needed. The
  // controls' values deliberately do not come in here — see `structuralKey`.
  useEffect(() => {
    localEngine.current?.syncLayers(useStore.getState().layers)
  }, [estructura])

  // Reacting to preview quality changes.
  useEffect(() => {
    localEngine.current?.setPreviewQuality(previewQuality)
  }, [previewQuality])

  // Reacting to stage colour changes.
  useEffect(() => {
    localEngine.current?.setCanvasColor(canvasColor)
  }, [canvasColor])

  return (
    <div className="pixi-host" ref={hostRef}>
      {/* El marco va DENTRO del hueco del lienzo para poder situarse en sus
          coordenadas, pero fuera del render: nunca entra en un export. */}
      <GuidesOverlay />
      <SelectionFrame />
      {editando && <TextEditOverlay nodeId={editando} onClose={cerrarEdicion} />}
      {pathEditing && !penLocked && <PathEditor key={pathEditing.id} id={pathEditing.id} mode={pathEditing.mode} />}
    </div>
  )
}
