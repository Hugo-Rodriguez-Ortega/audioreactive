import { t } from '../i18n'
import { memo, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  useStore,
  BLEND_MODES,
  MASK_MODES,
  flatten,
  isGroup,
  lastRootId,
  resolveDropLevel,
  type BlendMode,
  type DropPosition,
  type LayerNode,
  type MaskMode,
  type ShapeKind,
} from '../store/useStore'
import { SHAPES } from '../shapes'
import { Icon } from './Icon'
import { svgATrazados } from '../shapes/svgImport'
import { psdANodos, conMascara, MAX_CAPAS_PSD, type NodoImportado } from '../store/psdImport'
import { rememberLayerImage } from '../store/useSession'
import { adoptObjectUrl, layerUrlKey } from '../store/objectUrls'
import { activateCamera } from '../engine/cameras'
import { explainMediaError } from '../engine/mediaErrors'
import { loadTextureFromUrl, loadVideoElement } from '../engine/mediaElements'

const MASK_LABELS: Record<MaskMode, string> = {
  alpha: t('Por alfa'),
  luma: t('Por luminancia'),
}

const BLEND_LABELS: Record<BlendMode, string> = {
  normal: t('Normal'),
  add: t('Añadir'),
  screen: t('Trama'),
  multiply: t('Multiplicar'),
  overlay: t('Superponer'),
}

/**
 * Pixels of indentation per level. The row's indentation and the drag share it,
 * the latter translating the cursor's horizontal position into a tree level.
 */
const SANGRIA = 14

/** What a row can ask of the panel, by node id. */
interface RowActions {
  select: (e: React.MouseEvent, id: string) => void
  dragStart: (id: string) => void
  dragOver: (id: string, position: DropPosition, level: number) => void
  drop: () => void
  dragEnd: () => void
}

interface DropTarget {
  /**
   * The tree node it really points at. It can be an ANCESTOR of the hovered
   * row: that is what makes it possible to take a layer out of its group.
   */
  id: string
  position: DropPosition
  /**
   * The row the cursor is over, or `null` in the strip at the end of the list.
   * It rules where the guide is PAINTED, which is not always the destination's
   * row: when taking a layer out of its group the destination moves up to the
   * grandparent, but the mouse is still down there, and taking the line up there
   * reads as the panel having stopped responding.
   */
  rowId: string | null
  /** How many levels to the left the destination sits from that row. */
  shift: number
}

/**
 * The tree of layers and groups. The first row is the one drawn on TOP.
 *
 * A group is composed apart and its effects apply to its children's
 * already-mixed result; the right-hand panel edits the selected node's chain, be
 * it layer or group.
 */
export function LayersPanel() {
  const layers = useStore((s) => s.layers)
  const selectedLayerId = useStore((s) => s.selectedLayerId)
  const selectedLayerIds = useStore((s) => s.selectedLayerIds)
  const selectLayer = useStore((s) => s.selectLayer)
  const selectLayers = useStore((s) => s.selectLayers)
  const addLayer = useStore((s) => s.addLayer)
  const addGroup = useStore((s) => s.addGroup)
  const addShape = useStore((s) => s.addShape)
  const setPathEditing = useStore((s) => s.setPathEditing)
  const addText = useStore((s) => s.addText)
  const addGradient = useStore((s) => s.addGradient)
  const addCamera = useStore((s) => s.addCamera)
  const groupSelected = useStore((s) => s.groupSelected)
  const [errorCamara, setErrorCamara] = useState<string | null>(null)
  /** Whatever has to be said after importing (SVG or PSD): how many layers, or the error. */
  const [avisoImportar, setAvisoImportar] = useState<string | null>(null)

  /**
   * Creates a camera layer. The camera is opened HERE, inside the click,
   * because that is the only thing that makes the browser ask for permission;
   * the track is kept by the pool and the engine reuses it instead of opening it
   * again.
   */
  async function nuevaCamara() {
    setErrorCamara(null)
    try {
      addCamera(await activateCamera(null))
    } catch (error) {
      setErrorCamara(explainMediaError(error, 'camera'))
    }
  }
  /**
   * Imports an SVG as PATH layers (Hugo's note, 2026-09-19).
   *
   * Each subpath is a layer — a path here is a list of points — and, if there
   * is more than one, they all go into a group named after the file, which is
   * what makes it possible to move them and give them effects as a single thing.
   * The smoothing comes in at 0: the points already come from sampling the SVG's
   * curves, and curving them again would deform the drawing.
   */
  async function importarSvg(file: File) {
    setAvisoImportar(null)
    const st = useStore.getState()
    try {
      const { paths, descartados } = svgATrazados(await file.text())
      const nombre = file.name.replace(/\.svg$/i, '')
      const ids = paths.map((trazo, i) => {
        const id = st.addShape('path')
        useStore.getState().selectLayer(id)
        useStore.getState().setPathPoints(id, trazo.points)
        useStore.getState().setShapeBase('closed', trazo.closed ? 1 : 0)
        useStore.getState().setShapeBase('smooth', 0)
        useStore.getState().renameLayer(id, paths.length === 1 ? nombre : `${nombre} ${i + 1}`)
        return id
      })
      if (ids.length > 1) {
        useStore.getState().selectLayers(ids, ids[0])
        useStore.getState().groupSelected()
        const grupo = useStore.getState().selectedLayerId
        if (grupo) useStore.getState().renameLayer(grupo, nombre)
      }
      if (descartados > 0) {
        setAvisoImportar(t('Se importaron {0} trazados; {1} se quedaron fuera (eran los más pequeños).', ids.length, descartados))
      }
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : t('No se pudo importar el SVG'))
    }
  }

  /**
   * Imports a `.psd` with its layers separated (Hugo's note, 2026-09-19).
   *
   * Each Photoshop layer comes in as a layer here — with its place, its opacity,
   * its blending and its visibility — and each group as a group. They are
   * created from the bottom up because a new layer is always born at the top of
   * the stack, and the groups are assembled from the inside out with the panel's
   * own «group».
   *
   * `ag-psd` is loaded on demand: whoever does not import a PSD downloads
   * nothing.
   */
  async function importarPsd(file: File) {
    setAvisoImportar(null)
    try {
      const { readPsd } = await import('ag-psd')
      const psd = readPsd(await file.arrayBuffer(), {
        skipCompositeImageData: true,
        skipThumbnail: true,
        useImageData: false,
      })
      const { format } = useStore.getState()
      const { nodos, descartadas, sinSoporte } = psdANodos(psd as never, format)
      if (nodos.length === 0) throw new Error(t('El PSD no tiene capas con imagen'))

      const crear = async (lista: NodoImportado[]): Promise<string[]> => {
        const ids: string[] = []
        // From the end to the beginning: the last one created ends up at the very top.
        for (const nodo of lista.slice().reverse()) {
          let id: string
          if (nodo.hijos) {
            const dentro = await crear(nodo.hijos)
            if (dentro.length === 0) continue
            useStore.getState().selectLayers(dentro, dentro[0])
            useStore.getState().groupSelected()
            id = useStore.getState().selectedLayerId!
          } else if (nodo.lienzo) {
            // With its mask already applied: in the PSD it is a separate
            // channel and, without applying it, the layer comes in whole and the
            // montage does not match.
            const lienzo = conMascara(nodo) ?? nodo.lienzo
            const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, 'image/png'))
            if (!blob) continue
            const png = new File([blob], `${nodo.nombre}.png`, { type: 'image/png' })
            const url = URL.createObjectURL(png)
            id = useStore.getState().addLayer(url, png.name, 'image')
            adoptObjectUrl(layerUrlKey(id), url)
            rememberLayerImage(id, png)
            useStore.getState().selectLayer(id)
            const st = useStore.getState()
            st.setTransformBase('x', nodo.x ?? 0)
            st.setTransformBase('y', nodo.y ?? 0)
            st.setTransformBase('scale', nodo.escala ?? 1)
          } else {
            continue
          }
          const st = useStore.getState()
          st.renameLayer(id, nodo.nombre)
          st.setLayerBlend(id, nodo.blend)
          st.setTransformBase('opacity', nodo.opacidad)
          if (!nodo.visible) st.toggleLayerVisible(id)
          ids.push(id)
        }
        // Returned in list order (top first), which is what «group» expects so
        // as not to flip the stack.
        return ids.reverse()
      }

      const raiz = await crear(nodos)
      if (raiz.length > 1) {
        useStore.getState().selectLayers(raiz, raiz[0])
        useStore.getState().groupSelected()
        const grupo = useStore.getState().selectedLayerId
        if (grupo) useStore.getState().renameLayer(grupo, file.name.replace(/\.psd$/i, ''))
      }
      // What Photoshop resolves on its own and cannot be reproduced here: it is
      // said by name instead of leaving a different montage with no
      // explanation.
      const avisos: string[] = []
      if (descartadas > 0) {
        avisos.push(t('El PSD traía más de {0} capas: {1} se quedaron fuera.', MAX_CAPAS_PSD, descartadas))
      }
      if (sinSoporte.estilos.length) {
        avisos.push(
          t("Con estilos de capa que no se pueden importar ({0}): en Photoshop, Capa › Estilo de capa › Crear capas — convierte cada sombra, resplandor o trazo en una capa de verdad, que sí entra aquí y se sigue pudiendo mover. «Rasterizar estilo de capa» también vale, pero funde el estilo con la capa y ya no se separa.", sinSoporte.estilos.slice(0, 4).join(', ') + (sinSoporte.estilos.length > 4 ? '…' : '')),
        )
      }
      if (sinSoporte.ajustes.length) {
        avisos.push(
          t("Capas de ajuste ignoradas ({0}): combínalas con la capa de abajo antes de guardar, o rehazlas aquí con los efectos de color.", sinSoporte.ajustes.slice(0, 4).join(', ') + (sinSoporte.ajustes.length > 4 ? '…' : '')),
        )
      }
      if (sinSoporte.recortadas.length) {
        avisos.push(
          t("Capas recortadas a la de abajo ({0}): entran sueltas; aquí el recorte se hace con la máscara de la capa.", sinSoporte.recortadas.slice(0, 4).join(', ') + (sinSoporte.recortadas.length > 4 ? '…' : '')),
        )
      }
      if (avisos.length) setAvisoImportar(avisos.join(' · '))
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : t('No se pudo importar el PSD'))
    }
  }

  /**
   * Imports an `.ai` (or a PDF) by rasterising its drawing.
   *
   * An `.ai` yields no editable paths — inside it is Illustrator's private
   * format; the only readable part is the PDF copy it stores when «Create PDF
   * Compatible File» is ticked — so it comes in as an image. If the document
   * carries PDF layers, one layer comes in per each. Both things are said out
   * loud: whoever wants paths has to export SVG.
   */
  async function importarAi(file: File) {
    setAvisoImportar(null)
    try {
      const { aiACapas } = await import('../store/aiImport')
      const { capas, porCapas } = await aiACapas(await file.arrayBuffer(), useStore.getState().format)
      const nombre = file.name.replace(/\.(ai|pdf)$/i, '')
      const ids: string[] = []
      for (const capa of capas.slice().reverse()) {
        const blob = await new Promise<Blob | null>((r) => capa.lienzo.toBlob(r, 'image/png'))
        if (!blob) continue
        const png = new File([blob], `${capa.nombre}.png`, { type: 'image/png' })
        const url = URL.createObjectURL(png)
        const id = useStore.getState().addLayer(url, png.name, 'image')
        adoptObjectUrl(layerUrlKey(id), url)
        rememberLayerImage(id, png)
        useStore.getState().renameLayer(id, capas.length === 1 ? nombre : capa.nombre)
        ids.push(id)
      }
      if (ids.length === 0) throw new Error(t('No se pudo dibujar el documento'))
      if (ids.length > 1) {
        useStore.getState().selectLayers(ids.reverse(), ids[0])
        useStore.getState().groupSelected()
        const grupo = useStore.getState().selectedLayerId
        if (grupo) useStore.getState().renameLayer(grupo, nombre)
      }
      setAvisoImportar(
        porCapas
          ? t('Entró una capa por cada capa del documento ({0}), rasterizadas. Para trazados editables, exporta SVG desde Illustrator.', ids.length)
          : t('De un .ai entra el dibujo rasterizado, en UNA capa. Para que entre una capa por cada una de las tuyas, en Illustrator: Archivo › Guardar como › Adobe PDF, y marca «Crear capas de Acrobat a partir de capas de nivel superior» — lo que esté dentro de un grupo o de una subcapa entra junto. Para trazados editables —y que reaccionen al sonido—, exporta SVG e impórtalo con «⬡ SVG».'),
      )
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : t('No se pudo importar el documento'))
    }
  }

  const moveNode = useStore((s) => s.moveNode)
  const clipboard = useStore((s) => s.clipboard)

  const fileInput = useRef<HTMLInputElement>(null)
  const svgInput = useRef<HTMLInputElement>(null)
  const psdInput = useRef<HTMLInputElement>(null)
  const aiInput = useRef<HTMLInputElement>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)

  const rows = flatten(layers)

  // What is really being dragged: the whole selected block if the handle
  // belongs to the selection, or only that row if it is from outside.
  const dragBlock =
    dragId && selectedLayerIds.includes(dragId) && selectedLayerIds.length > 1
      ? new Set(selectedLayerIds)
      : new Set(dragId ? [dragId] : [])

  /** Clicking a row: plain replaces, ⇧ selects the range, ⌘ adds/removes. */
  function onRowClick(e: React.MouseEvent, id: string) {
    if (e.shiftKey) {
      // A range over the list as it is seen (collapsed groups included), from
      // the anchor (the active layer) to the clicked row.
      const ids = rows.map((r) => r.node.id)
      const a = ids.indexOf(selectedLayerId ?? id)
      const b = ids.indexOf(id)
      if (a < 0 || b < 0) return selectLayer(id)
      selectLayers(ids.slice(Math.min(a, b), Math.max(a, b) + 1), id)
    } else if (e.metaKey || e.ctrlKey) {
      const has = selectedLayerIds.includes(id)
      const ids = has
        ? selectedLayerIds.filter((x) => x !== id)
        : [...selectedLayerIds, id]
      if (ids.length === 0) return // something always stays selected
      selectLayers(ids, has ? ids[ids.length - 1] : id)
    } else {
      selectLayer(id)
    }
  }

  function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    setAvisoImportar(null)
    // Several files at once = several layers, in the chosen order.
    for (const file of Array.from(e.target.files ?? [])) {
      // An SVG, a PSD or an .ai each have their own way in, and nobody should
      // have to remember which button to use: they are routed by themselves. An
      // SVG loaded as an image would come in as one piece, with no points and no
      // trimming, which is exactly what is NOT wanted.
      const importador = importadorDe(file)
      if (importador) {
        void importador(file)
        continue
      }
      const tipo = file.type.startsWith('video/') ? 'video' : 'image'
      const url = URL.createObjectURL(file)
      const id = addLayer(url, file.name, tipo)
      // The url is registered under the layer's name: when it is deleted or the
      // project is closed it is released, and the browser can free the file.
      adoptObjectUrl(layerUrlKey(id), url)
      rememberLayerImage(id, file)
      // The same reading the engine does, only to say it when it fails.
      const reading: Promise<unknown> =
        tipo === 'video'
          ? loadVideoElement(url).then((v) => v.removeAttribute('src'))
          : loadTextureFromUrl(url).then((texture) => texture.destroy(true))
      reading.catch(() =>
        setAvisoImportar(t('No se ha podido leer «{0}»: puede estar dañado o en un formato que el navegador no abre. Su capa se queda vacía.', file.name)),
      )
    }
    e.target.value = ''
  }

  /** What to do with this file, if it is not a normal image or video. */
  function importadorDe(file: File): ((f: File) => Promise<void>) | null {
    const nombre = file.name.toLowerCase()
    if (file.type === 'image/svg+xml' || nombre.endsWith('.svg')) return importarSvg
    if (nombre.endsWith('.psd')) return importarPsd
    if (nombre.endsWith('.ai') || nombre.endsWith('.pdf') || file.type === 'application/pdf') {
      return importarAi
    }
    return null
  }

  function endDrag() {
    setDragId(null)
    setDrop(null)
  }

  function onDrop() {
    if (dragId && drop) moveNode(dragId, drop.id, drop.position)
    endDrag()
  }

  /**
   * Translates whatever is under the cursor into a TREE destination.
   *
   * Dropping DOWNWARDS is the only ambiguous case (see `resolveDropLevel`): the
   * same gap on screen stands for several places in the tree, and the horizontal
   * position chooses between them. Upwards and inwards there is nothing to
   * resolve.
   */
  function onDragOverRow(rowId: string, position: DropPosition, level: number) {
    const index = rows.findIndex((r) => r.node.id === rowId)
    if (!dragId || index < 0) return
    const row = rows[index]
    const id = position === 'after' ? resolveDropLevel(rows, index, level) : row.node.id
    // It is discarded by the RESOLVED destination, not by the row. Passing the
    // cursor over the gap of the very layer being moved, shifted to the left, is
    // exactly the gesture that takes it out of the group: blocking the whole row
    // — which is what used to happen — made it impossible.
    if (dragBlock.has(id)) return
    const destino = rows.find((r) => r.node.id === id)
    setDrop({ id, position, rowId: row.node.id, shift: (destino?.depth ?? 0) - row.depth })
  }

  /**
   * The strip at the end of the list: it always means "at the very bottom, at
   * the root". It is a group's most discoverable exit — the bottom edge of the
   * group's row works too, but it is a strip a few pixels tall that also shares
   * its place with "inside, at the bottom".
   */
  const raizId = lastRootId(layers)
  function onDragOverRoot() {
    if (!dragId || !raizId || dragBlock.has(raizId)) return
    setDrop({ id: raizId, position: 'after', rowId: null, shift: 0 })
  }

  // A slider's drag repaints this panel 60 times a second. The rows are memoized
  // and reach the current handlers through a ref, so only the edited one repaints.
  const actions: RowActions = {
    select: onRowClick,
    dragStart: (id) => {
      // Dragging a row from outside the selection selects it alone (the
      // standard behaviour); one from inside drags the whole block.
      if (!selectedLayerIds.includes(id)) selectLayer(id)
      setDragId(id)
    },
    dragOver: onDragOverRow,
    drop: onDrop,
    dragEnd: endDrag,
  }
  const rowActions = useRef(actions)
  useLayoutEffect(() => {
    rowActions.current = actions
  })

  return (
    <section className="group">
      <h2>{t('Capas')}</h2>

      <div className="layer-actions">
        <button className="add-effect-btn" onClick={() => fileInput.current?.click()}>
          {t('🖼️ Capa')}
        </button>
        <button className="add-effect-btn" onClick={() => addGroup()}>
          {t('📁 Grupo')}
        </button>
        {/* Una forma es un tipo de CAPA, no un efecto: crea contenido en vez de
            transformar el que ya hay, así que su sitio es este panel. */}
        <select
          className="add-effect-btn shape-picker"
          value=""
          onChange={(e) => {
            if (e.target.value) addShape(e.target.value as ShapeKind)
            e.target.value = ''
          }}
          title={t('Crear una capa dibujada')}
        >
          <option value="">{t('◇ Forma')}</option>
          {/* El trazado no sale en la lista: se dibuja con la pluma (abajo). */}
          {SHAPES.filter((s) => s.kind !== 'path').map((s) => (
            <option key={s.kind} value={s.kind}>
              {s.label}
            </option>
          ))}
        </select>
        {/* Un trazado nace vacío y se dibuja en el lienzo, punto a punto. */}
        <button
          className="add-effect-btn"
          onClick={() => setPathEditing({ id: addShape('path'), mode: 'draw' })}
          title={t('Dibujar un trazado en el lienzo con la pluma')}
        >
          {t('✎ Trazado')}
        </button>
        {/* Un SVG entra como trazados, no como imagen: así se le puede aplicar el
            recorte audio-reactivo y editar los puntos. */}
        <button
          className="add-effect-btn"
          onClick={() => svgInput.current?.click()}
          title={t('Importar un SVG como capas de trazado')}
        >
          {t('⬡ SVG')}
        </button>
        {/* Un .ai solo se puede leer por la copia PDF que guarda Illustrator, y
            de ahí sale el dibujo rasterizado, no trazados. */}
        <button
          className="add-effect-btn"
          onClick={() => aiInput.current?.click()}
          title={t('Importar un .ai o un PDF (entra rasterizado)')}
        >
          {t('◭ AI')}
        </button>
        {/* Un PSD entra con sus capas separadas, para poder darle efectos a
            cada una: es lo que no da exportar un PNG desde Photoshop. */}
        <button
          className="add-effect-btn"
          onClick={() => psdInput.current?.click()}
          title={t('Importar un PSD con sus capas separadas')}
        >
          {t('⧉ PSD')}
        </button>
        {/* Un texto es otro tipo de capa dibujada: mismo sitio que las formas. */}
        <button className="add-effect-btn" onClick={() => addText()} title={t('Crear una capa de texto')}>
          {t('T Texto')}
        </button>
        {/* Un degradado también se dibuja: ocupa todo el lienzo, como una capa
            de relleno de Photoshop, y se recorta con máscara o colocación. */}
        <button
          className="add-effect-btn"
          onClick={() => addGradient()}
          title={t('Crear una capa de degradado')}
        >
          {t('▤ Degradado')}
        </button>
        {/* La cámara, otra capa que no viene de un fichero: se ve en directo y
            admite efectos, máscaras y estelas como cualquier otra. */}
        <button
          className="add-effect-btn"
          onClick={() => void nuevaCamara()}
          title={t('Crear una capa con la cámara en directo')}
        >
          {t('📷 Cámara')}
        </button>
        <button
          className="add-effect-btn"
          onClick={groupSelected}
          disabled={!selectedLayerId}
          title={t('Meter lo seleccionado en un grupo nuevo')}
        >
          {t('⊞ Agrupar')}
        </button>
      </div>

      {errorCamara && <p className="hint no-margin warn-hint">{errorCamara}</p>}
      {avisoImportar && <p className="hint no-margin warn-hint">{avisoImportar}</p>}

      {layers.length === 0 && (
        <p className="hint no-margin">
          {t('Cada capa es una imagen con su cadena de efectos. Un grupo aplica sus efectos a todo lo que contiene, ya mezclado.')}
        </p>
      )}

      <div className="layer-list">
        {rows.map(({ node, depth }) => (
          <LayerRow
            key={node.id}
            node={node}
            depth={depth}
            selected={node.id === selectedLayerId}
            coSelected={
              node.id !== selectedLayerId && selectedLayerIds.includes(node.id)
            }
            dragging={dragBlock.has(node.id)}
            drop={drop?.rowId === node.id ? drop.position : null}
            dropShift={drop?.rowId === node.id ? drop.shift : 0}
            actions={rowActions}
          />
        ))}
        {/* Solo existe mientras se arrastra: el resto del tiempo sería un hueco
            muerto al final del panel que no hace nada al pincharlo. */}
        {dragId && raizId && (
          <div
            className={`layer-drop-root ${drop?.rowId === null ? 'active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              onDragOverRoot()
            }}
            onDrop={(e) => {
              e.preventDefault()
              onDrop()
            }}
          >
            {t('Soltar aquí para sacarla del grupo')}
          </div>
        )}
      </div>

      {selectedLayerIds.length > 1 && (
        <p className="hint no-margin clipboard-hint">
          {selectedLayerIds.length} {t('capas seleccionadas · arrastra para moverlas juntas · ⌘C copia · ⌘D duplica · ⌫ borra · Agrupar las junta.')}
        </p>
      )}

      {clipboard?.kind === 'effects' && (
        <p className="hint no-margin clipboard-hint">
          {clipboard.effects.length} {t('efecto(s) en el portapapeles · selecciona una o varias capas y pulsa ⌘V para pegarlos en todas.')}
        </p>
      )}
      {clipboard?.kind === 'nodes' && (
        <p className="hint no-margin clipboard-hint">
          {clipboard.nodes.length} {t('capa(s) en el portapapeles · ⌘V las pega arriba de la pila.')}
        </p>
      )}

      <input
        ref={fileInput}
        id="layer-files"
        type="file"
        accept="image/*,video/*,.svg,.psd,.ai,.pdf"
        multiple
        hidden
        onChange={onFiles}
      />

      <input
        ref={svgInput}
        type="file"
        accept=".svg,image/svg+xml"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void importarSvg(file)
        }}
      />

      <input
        ref={psdInput}
        type="file"
        accept=".psd,image/vnd.adobe.photoshop"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void importarPsd(file)
        }}
      />

      <input
        ref={aiInput}
        type="file"
        accept=".ai,.pdf,application/pdf,application/postscript"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void importarAi(file)
        }}
      />
    </section>
  )
}

const LayerRow = memo(function LayerRow({
  node,
  depth,
  selected,
  coSelected,
  dragging,
  drop,
  dropShift,
  actions,
}: {
  node: LayerNode
  depth: number
  selected: boolean
  coSelected: boolean
  dragging: boolean
  drop: DropPosition | null
  dropShift: number
  actions: RefObject<RowActions>
}) {
  const removeNode = useStore((s) => s.removeNode)
  const renameLayer = useStore((s) => s.renameLayer)
  const toggleLayerVisible = useStore((s) => s.toggleLayerVisible)
  const toggleGroupCollapsed = useStore((s) => s.toggleGroupCollapsed)
  const setLayerBlend = useStore((s) => s.setLayerBlend)
  const copyEffects = useStore((s) => s.copyEffects)
  const setNodeMask = useStore((s) => s.setNodeMask)
  const toggleMaskInvert = useStore((s) => s.toggleMaskInvert)
  const copied = useStore(
    (s) => s.clipboard?.kind === 'effects' && s.clipboard.sourceId === node.id,
  )

  // As with the effects: draggable only while the handle is held, so as not to
  // hijack the opacity slider's drag.
  const aislada = useStore((s) => s.soloId === node.id)
  const [armed, setArmed] = useState(false)
  // Renaming: the name becomes a text field in place.
  const [editando, setEditando] = useState(false)
  const group = isGroup(node)

  const esMascara = node.maskMode !== null
  const cls = [
    'layer-card',
    group ? 'is-group' : '',
    esMascara ? 'is-mask' : '',
    selected ? 'selected' : '',
    coSelected ? 'co-selected' : '',
    node.visible ? '' : 'hidden-layer',
    dragging ? 'dragging' : '',
    drop ? `drop-${drop.startsWith('inside') ? 'inside' : drop}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    /*
      The row is a FULL-width band and the indentation is taken by the box
      inside. It looks like a layout detail and it is not: the gesture that takes
      a layer out of its group is dragging it LEFT, and with the indentation set
      as the box's own margin that left-hand slice belonged to nobody — the
      `dragover` never arrived, and the one level that could not be pointed at
      was precisely the one you want to reach.
    */
    <div
      className="layer-row"
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        const y = (e.clientY - rect.top) / rect.height
        // Which indentation the cursor has reached, counting from the band's
        // edge, which is level 0.
        const level = Math.floor((e.clientX - rect.left) / SANGRIA)
        // On a group, the central strip means "inside", and within it the top
        // half puts it above its children and the bottom half below.
        if (group) {
          actions.current.dragOver(
            node.id,
            y < 0.25 ? 'before' : y > 0.75 ? 'after' : y < 0.5 ? 'inside-top' : 'inside-bottom',
            level,
          )
        } else actions.current.dragOver(node.id, y < 0.5 ? 'before' : 'after', level)
      }}
      onDrop={(e) => {
        e.preventDefault()
        actions.current.drop()
      }}
    >
      <div
        className={cls}
        style={
          {
            marginLeft: depth * SANGRIA,
            // How far left the "drop below" guide is shifted: it is what shows
            // which tree level the layer is going to land at.
            '--drop-shift': `${dropShift * SANGRIA}px`,
          } as React.CSSProperties
        }
        draggable={armed}
        onClick={(e) => actions.current.select(e, node.id)}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          actions.current.dragStart(node.id)
        }}
        onDragEnd={() => {
          setArmed(false)
          actions.current.dragEnd()
        }}
      >
        <div className="layer-head">
          <span
            className="grip"
            title={t('Arrastrar para reordenar o meter en un grupo')}
            onPointerDown={() => setArmed(true)}
            onPointerUp={() => setArmed(false)}
          >
            ⠿
          </span>
          <button
            className={`toggle ${node.visible ? 'on' : 'off'}`}
            onClick={(e) => {
              e.stopPropagation()
              toggleLayerVisible(node.id)
            }}
            aria-pressed={node.visible}
            title={node.visible ? t('Visible · pulsa para ocultar') : t('Oculta · pulsa para ver')}
          />
          <button
            className={`layer-aid lock-btn ${node.locked ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              useStore.getState().toggleLayerLocked(node.id)
            }}
            aria-pressed={node.locked === true}
            aria-label={t('Bloquear en el lienzo')}
            title={
              node.locked
                ? t('Bloqueada · pulsa para desbloquear')
                : t('Bloquear en el lienzo')
            }
          >
            <Icon name="lock" size={12} />
          </button>
          <button
            className={`layer-aid solo-btn ${aislada ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              useStore.getState().toggleSolo(node.id)
            }}
            aria-pressed={aislada}
            aria-label={t('Solo esta')}
            title={
              aislada
                ? t('Viendo solo esta · pulsa para ver todas')
                : t('Solo esta (no cambia lo que se exporta)')
            }
          >
            <Icon name="crosshair" size={12} />
          </button>
          {group && (
            <button
              className="chev-btn"
              onClick={(e) => {
                e.stopPropagation()
                toggleGroupCollapsed(node.id)
              }}
              title={node.collapsed ? t('Desplegar') : t('Plegar')}
            >
              {node.collapsed ? '▸' : '▾'}
            </button>
          )}
          {editando ? (
            /*
              The name is edited IN PLACE, not in a dialog: renaming layers is
              something you do in runs of five or six while tidying up the
              montage, and a dialog for each one makes it unbearable.
            */
            <input
              className="layer-name-input"
              defaultValue={node.name}
              autoFocus
              // A click inside the field must neither select nor drag the row.
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => {
                const nuevo = e.currentTarget.value.trim()
                // An empty name would leave a row with nothing to click: the
                // change is discarded and the old one stays.
                if (nuevo && nuevo !== node.name) renameLayer(node.id, nuevo)
                setEditando(false)
              }}
              onKeyDown={(e) => {
                // Enter confirms (through the blur) and Esc discards. Without
                // Esc, starting to rename by accident would have no way back
                // other than undo.
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.currentTarget.value = node.name
                  e.currentTarget.blur()
                }
                // The panel's keys (Del deletes the layer, ⌘C copies) must not
                // fire while a name is being typed.
                e.stopPropagation()
              }}
            />
          ) : (
            <span
              className="layer-name"
              onDoubleClick={(e) => {
                e.stopPropagation()
                setEditando(true)
              }}
              title={t('Doble clic para renombrar')}
            >
              {esMascara
              ? '◒ '
              : group
                ? '📁 '
                : node.mediaType === 'video'
                  ? '🎬 '
                  : node.mediaType === 'shape'
                    ? '◇ '
                    : node.mediaType === 'gradient'
                      ? '▤ '
                      : node.mediaType === 'camera'
                        ? '📷 '
                        : ''}
              {node.name}
            </span>
          )}
          <span className="layer-fx">{node.effects.length || ''}</span>
          <button
            className={`mask-btn ${esMascara ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              setNodeMask(node.id, esMascara ? null : 'luma')
            }}
            title={
              esMascara
                ? t('Es máscara de la capa de abajo · pulsa para devolverla a capa normal')
                : t('Usar como máscara de la capa de abajo')
            }
          >
            ◒
          </button>
          <button
            className={`copy-fx ${copied ? 'copied' : ''}`}
            disabled={node.effects.length === 0}
            onClick={(e) => {
              // Without propagating: copying must not change the selection,
              // which is precisely the layer you are about to paste into.
              e.stopPropagation()
              copyEffects(node.id)
            }}
            title={
              node.effects.length === 0
                ? t('Esta capa no tiene efectos que copiar')
                : copied
                  ? t('{0} efecto(s) copiados · selecciona otra capa y pulsa ⌘V', node.effects.length)
                  : t('Copiar los efectos de esta capa')
            }
          >
            ⧉
          </button>
          <button
            className="icon-btn small"
            onClick={(e) => {
              e.stopPropagation()
              // `removeNode` returns ALL the layers that go, including those
              // inside a group: otherwise their images stayed in IndexedDB
              // forever with nobody to claim them.
              removeNode(node.id)
            }}
            title={group ? t('Quitar grupo y su contenido') : t('Quitar capa')}
          >
            ✕
          </button>
        </div>

        {selected && esMascara && (
          <div className="layer-body">
            <p className="hint no-margin mask-note">
              {t('Recorta a la capa de abajo. Ella no se dibuja: lo que manda es su')}
              {node.maskMode === 'luma' ? t(' brillo') : t(' transparencia')}.
            </p>
            <div className="container-selector">
              {MASK_MODES.map((m) => (
                <button
                  key={m}
                  className={`container-btn ${node.maskMode === m ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    setNodeMask(node.id, m)
                  }}
                >
                  {MASK_LABELS[m]}
                </button>
              ))}
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={node.maskInvert}
                onClick={(e) => e.stopPropagation()}
                onChange={() => toggleMaskInvert(node.id)}
              />
              <span>{t('Invertir')}</span>
            </label>
          </div>
        )}

        {selected && !esMascara && (
          <div className="layer-body">
            {/* La opacidad ya no vive aquí: es un canal de «Colocación», en el
                panel de la derecha, donde puede reaccionar al audio como la
                escala o la posición. Aquí solo queda la fusión, que no se modula. */}
            <label className="field-label export-fps">
              <span>{t('Fusión')}</span>
              <select
                value={node.blend}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setLayerBlend(node.id, e.target.value as BlendMode)}
              >
                {BLEND_MODES.map((b) => (
                  <option key={b} value={b}>
                    {BLEND_LABELS[b]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
    </div>
  )
})
