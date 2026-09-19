import { useRef, useState } from 'react'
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
import { svgATrazados } from '../shapes/svgImport'
import { psdANodos, conMascara, MAX_CAPAS_PSD, type NodoImportado } from '../store/psdImport'
import { rememberLayerImage, forgetLayerImage } from '../store/useSession'
import { adoptObjectUrl, layerUrlKey } from '../store/objectUrls'
import { activateCamera } from '../engine/cameras'
import { explainMediaError } from '../engine/mediaErrors'

const MASK_LABELS: Record<MaskMode, string> = {
  alpha: 'Por alfa',
  luma: 'Por luminancia',
}

const BLEND_LABELS: Record<BlendMode, string> = {
  normal: 'Normal',
  add: 'Añadir',
  screen: 'Trama',
  multiply: 'Multiplicar',
  overlay: 'Superponer',
}

/**
 * Píxeles de sangrado por nivel. La comparten el sangrado de la fila y el
 * arrastre, que traduce la posición horizontal del cursor a un nivel del árbol.
 */
const SANGRIA = 14

interface DropTarget {
  /**
   * Nodo del árbol al que apunta de verdad. Puede ser un ANCESTRO de la fila
   * sobrevolada: es lo que permite sacar una capa de su grupo.
   */
  id: string
  position: DropPosition
  /**
   * Fila sobre la que está el cursor, o `null` en la franja del final de la
   * lista. Manda dónde se PINTA la guía, que no siempre es la fila del destino:
   * al sacar una capa de su grupo el destino sube al abuelo, pero el ratón
   * sigue abajo, y llevarse la línea allí arriba se lee como que el panel ha
   * dejado de responder.
   */
  rowId: string | null
  /** Cuántos niveles a la izquierda queda el destino respecto de esa fila. */
  shift: number
}

/**
 * Árbol de capas y grupos. La primera fila es la que se dibuja ARRIBA.
 *
 * Un grupo se compone aparte y sus efectos se aplican al resultado ya mezclado
 * de sus hijos; el panel derecho edita la cadena del nodo seleccionado, sea
 * capa o grupo.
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
  const addCamera = useStore((s) => s.addCamera)
  const groupSelected = useStore((s) => s.groupSelected)
  const [errorCamara, setErrorCamara] = useState<string | null>(null)
  /** Lo que haya que contar tras importar (SVG o PSD): cuántas capas, o el error. */
  const [avisoImportar, setAvisoImportar] = useState<string | null>(null)

  /**
   * Crea una capa de cámara. La cámara se abre AQUÍ, dentro del clic, porque es
   * lo único que hace que el navegador pregunte por el permiso; la pista se la
   * queda el pool y el motor la reutiliza en vez de abrirla otra vez.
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
   * Importa un SVG como capas de TRAZADO (nota de Hugo, 2026-09-19).
   *
   * Cada subtrazado es una capa —aquí un trazado es una lista de puntos— y,
   * si hay más de uno, se meten todas en un grupo con el nombre del fichero,
   * que es lo que permite moverlas y darles efectos como una sola cosa. El
   * suavizado entra a 0: los puntos ya vienen de muestrear las curvas del SVG,
   * y volver a curvarlos deformaría el dibujo.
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
        setAvisoImportar(`Se importaron ${ids.length} trazados; ${descartados} se quedaron fuera (eran los más pequeños).`)
      }
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : 'No se pudo importar el SVG')
    }
  }

  /**
   * Importa un `.psd` con sus capas separadas (nota de Hugo, 2026-09-19).
   *
   * Cada capa de Photoshop entra como una capa de aquí —con su sitio, su
   * opacidad, su fusión y su visibilidad— y cada grupo, como un grupo. Se crean
   * de abajo arriba porque una capa nueva nace siempre encima de la pila, y los
   * grupos se montan de dentro afuera con el mismo «agrupar» del panel.
   *
   * `ag-psd` se carga a demanda: quien no importe un PSD no se descarga nada.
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
      if (nodos.length === 0) throw new Error('El PSD no tiene capas con imagen')

      const crear = async (lista: NodoImportado[]): Promise<string[]> => {
        const ids: string[] = []
        // Del final al principio: lo último que se crea queda arriba del todo.
        for (const nodo of lista.slice().reverse()) {
          let id: string
          if (nodo.hijos) {
            const dentro = await crear(nodo.hijos)
            if (dentro.length === 0) continue
            useStore.getState().selectLayers(dentro, dentro[0])
            useStore.getState().groupSelected()
            id = useStore.getState().selectedLayerId!
          } else if (nodo.lienzo) {
            // Con su máscara ya aplicada: en el PSD es un canal aparte y, sin
            // aplicarla, la capa entra entera y el montaje no se parece.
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
        // Devuelto en el orden de la lista (arriba primero), que es el que
        // espera «agrupar» para no darle la vuelta a la pila.
        return ids.reverse()
      }

      const raiz = await crear(nodos)
      if (raiz.length > 1) {
        useStore.getState().selectLayers(raiz, raiz[0])
        useStore.getState().groupSelected()
        const grupo = useStore.getState().selectedLayerId
        if (grupo) useStore.getState().renameLayer(grupo, file.name.replace(/\.psd$/i, ''))
      }
      // Lo que Photoshop resuelve por su cuenta y aquí no se puede reproducir:
      // se dice con nombres y apellidos en vez de dejar un montaje distinto sin
      // explicación.
      const avisos: string[] = []
      if (descartadas > 0) {
        avisos.push(`El PSD traía más de ${MAX_CAPAS_PSD} capas: ${descartadas} se quedaron fuera.`)
      }
      if (sinSoporte.estilos.length) {
        avisos.push(
          `Con estilos de capa que no se pueden importar (${sinSoporte.estilos.slice(0, 4).join(', ')}${sinSoporte.estilos.length > 4 ? '…' : ''}): en Photoshop, clic derecho › Rasterizar estilo de capa y vuelve a guardar.`,
        )
      }
      if (sinSoporte.ajustes.length) {
        avisos.push(
          `Capas de ajuste ignoradas (${sinSoporte.ajustes.slice(0, 4).join(', ')}${sinSoporte.ajustes.length > 4 ? '…' : ''}): combínalas con la capa de abajo antes de guardar, o rehazlas aquí con los efectos de color.`,
        )
      }
      if (sinSoporte.recortadas.length) {
        avisos.push(
          `Capas recortadas a la de abajo (${sinSoporte.recortadas.slice(0, 4).join(', ')}${sinSoporte.recortadas.length > 4 ? '…' : ''}): entran sueltas; aquí el recorte se hace con la máscara de la capa.`,
        )
      }
      if (avisos.length) setAvisoImportar(avisos.join(' · '))
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : 'No se pudo importar el PSD')
    }
  }

  /**
   * Importa un `.ai` (o un PDF) rasterizando su dibujo.
   *
   * De un `.ai` no salen trazados editables —por dentro es el formato privado
   * de Illustrator; lo único legible es la copia PDF que guarda al marcar
   * «Crear archivo PDF compatible»—, así que entra como imagen. Si el documento
   * trae capas de PDF, entra una capa por cada una. Se avisa de las dos cosas:
   * quien quiera trazados tiene que exportar SVG.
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
      if (ids.length === 0) throw new Error('No se pudo dibujar el documento')
      if (ids.length > 1) {
        useStore.getState().selectLayers(ids.reverse(), ids[0])
        useStore.getState().groupSelected()
        const grupo = useStore.getState().selectedLayerId
        if (grupo) useStore.getState().renameLayer(grupo, nombre)
      }
      setAvisoImportar(
        porCapas
          ? `Entró una capa por cada capa del documento (${ids.length}), rasterizadas. Para trazados editables, exporta SVG desde Illustrator.`
          : 'De un .ai entra el dibujo rasterizado. Para trazados editables —y que reaccionen al sonido—, exporta SVG desde Illustrator e impórtalo con «⬡ SVG».',
      )
    } catch (error) {
      setAvisoImportar(error instanceof Error ? error.message : 'No se pudo importar el documento')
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

  // Qué se está arrastrando de verdad: el bloque seleccionado entero si el asa
  // pertenece a la selección, o solo esa fila si es de fuera.
  const dragBlock =
    dragId && selectedLayerIds.includes(dragId) && selectedLayerIds.length > 1
      ? new Set(selectedLayerIds)
      : new Set(dragId ? [dragId] : [])

  /** Clic en una fila: normal sustituye, ⇧ selecciona el rango, ⌘ añade/quita. */
  function onRowClick(e: React.MouseEvent, id: string) {
    if (e.shiftKey) {
      // Rango sobre la lista tal como se ve (grupos plegados incluidos), del
      // ancla (la capa activa) hasta la fila pulsada.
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
      if (ids.length === 0) return // siempre queda algo seleccionado
      selectLayers(ids, has ? ids[ids.length - 1] : id)
    } else {
      selectLayer(id)
    }
  }

  function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    // Varios archivos a la vez = varias capas, en el orden elegido.
    for (const file of Array.from(e.target.files ?? [])) {
      // Un SVG, un PSD o un .ai tienen su propia forma de entrar, y nadie
      // tiene por qué acordarse de qué botón usar: se desvían solos. Un SVG
      // cargado como imagen entraría de una pieza, sin puntos ni recorte, que
      // es justo lo que NO se quiere.
      const importador = importadorDe(file)
      if (importador) {
        void importador(file)
        continue
      }
      const tipo = file.type.startsWith('video/') ? 'video' : 'image'
      const url = URL.createObjectURL(file)
      const id = addLayer(url, file.name, tipo)
      // La url queda a nombre de la capa: al borrarla o al cerrar el proyecto
      // se suelta, y el navegador puede liberar el fichero.
      adoptObjectUrl(layerUrlKey(id), url)
      rememberLayerImage(id, file)
    }
    e.target.value = ''
  }

  /** Qué hacer con este fichero, si no es una imagen o un vídeo normales. */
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
   * Traduce lo que hay bajo el cursor a un destino del ÁRBOL.
   *
   * Soltar hacia ABAJO es lo único ambiguo (ver `resolveDropLevel`): el mismo
   * hueco de la pantalla vale para varios sitios del árbol, y entre ellos elige
   * la posición horizontal. Hacia arriba y hacia dentro no hay nada que
   * resolver.
   */
  function onDragOverRow(index: number, position: DropPosition, level: number) {
    if (!dragId) return
    const row = rows[index]
    const id = position === 'after' ? resolveDropLevel(rows, index, level) : row.node.id
    // Se descarta por el destino RESUELTO, no por la fila. Pasar el cursor por
    // el hueco de la propia capa que se está moviendo, corrido a la izquierda,
    // es justo el gesto con el que se la saca del grupo: bloquear la fila
    // entera —que es lo que se hacía— lo volvía imposible.
    if (dragBlock.has(id)) return
    const destino = rows.find((r) => r.node.id === id)
    setDrop({ id, position, rowId: row.node.id, shift: (destino?.depth ?? 0) - row.depth })
  }

  /**
   * La franja del final de la lista: significa siempre "abajo del todo, en la
   * raíz". Es la salida más descubrible de un grupo — el borde inferior de la
   * fila del grupo también sirve, pero es una franja de pocos píxeles que
   * además comparte sitio con "dentro, abajo".
   */
  const raizId = lastRootId(layers)
  function onDragOverRoot() {
    if (!dragId || !raizId || dragBlock.has(raizId)) return
    setDrop({ id: raizId, position: 'after', rowId: null, shift: 0 })
  }

  return (
    <section className="group">
      <h2>Capas</h2>

      <div className="layer-actions">
        <button className="add-effect-btn" onClick={() => fileInput.current?.click()}>
          🖼️ Capa
        </button>
        <button className="add-effect-btn" onClick={() => addGroup()}>
          📁 Grupo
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
          title="Crear una capa dibujada"
        >
          <option value="">◇ Forma</option>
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
          title="Dibujar un trazado en el lienzo con la pluma"
        >
          ✎ Trazado
        </button>
        {/* Un SVG entra como trazados, no como imagen: así se le puede aplicar el
            recorte audio-reactivo y editar los puntos. */}
        <button
          className="add-effect-btn"
          onClick={() => svgInput.current?.click()}
          title="Importar un SVG como capas de trazado"
        >
          ⬡ SVG
        </button>
        {/* Un .ai solo se puede leer por la copia PDF que guarda Illustrator, y
            de ahí sale el dibujo rasterizado, no trazados. */}
        <button
          className="add-effect-btn"
          onClick={() => aiInput.current?.click()}
          title="Importar un .ai o un PDF (entra rasterizado)"
        >
          ◭ AI
        </button>
        {/* Un PSD entra con sus capas separadas, para poder darle efectos a
            cada una: es lo que no da exportar un PNG desde Photoshop. */}
        <button
          className="add-effect-btn"
          onClick={() => psdInput.current?.click()}
          title="Importar un PSD con sus capas separadas"
        >
          ⧉ PSD
        </button>
        {/* Un texto es otro tipo de capa dibujada: mismo sitio que las formas. */}
        <button className="add-effect-btn" onClick={() => addText()} title="Crear una capa de texto">
          T Texto
        </button>
        {/* La cámara, otra capa que no viene de un fichero: se ve en directo y
            admite efectos, máscaras y estelas como cualquier otra. */}
        <button
          className="add-effect-btn"
          onClick={() => void nuevaCamara()}
          title="Crear una capa con la cámara en directo"
        >
          📷 Cámara
        </button>
        <button
          className="add-effect-btn"
          onClick={groupSelected}
          disabled={!selectedLayerId}
          title="Meter lo seleccionado en un grupo nuevo"
        >
          ⊞ Agrupar
        </button>
      </div>

      {errorCamara && <p className="hint no-margin warn-hint">{errorCamara}</p>}
      {avisoImportar && <p className="hint no-margin warn-hint">{avisoImportar}</p>}

      {layers.length === 0 && (
        <p className="hint no-margin">
          Cada capa es una imagen con su cadena de efectos. Un grupo aplica sus
          efectos a todo lo que contiene, ya mezclado.
        </p>
      )}

      <div className="layer-list">
        {rows.map(({ node, depth }, index) => (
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
            onSelect={(e) => onRowClick(e, node.id)}
            onDragStart={() => {
              // Arrastrar una fila de fuera de la selección la selecciona sola
              // (lo estándar); una de dentro arrastra el bloque entero.
              if (!selectedLayerIds.includes(node.id)) selectLayer(node.id)
              setDragId(node.id)
            }}
            onDragOverRow={(position, level) => onDragOverRow(index, position, level)}
            onDrop={onDrop}
            onDragEnd={endDrag}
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
            Soltar aquí para sacarla del grupo
          </div>
        )}
      </div>

      {selectedLayerIds.length > 1 && (
        <p className="hint no-margin clipboard-hint">
          {selectedLayerIds.length} capas seleccionadas · arrastra para moverlas
          juntas · ⌘C copia · ⌘D duplica · ⌫ borra · Agrupar las junta.
        </p>
      )}

      {clipboard?.kind === 'effects' && (
        <p className="hint no-margin clipboard-hint">
          {clipboard.effects.length} efecto(s) en el portapapeles · selecciona
          una o varias capas y pulsa ⌘V para pegarlos en todas.
        </p>
      )}
      {clipboard?.kind === 'nodes' && (
        <p className="hint no-margin clipboard-hint">
          {clipboard.nodes.length} capa(s) en el portapapeles · ⌘V las pega
          arriba de la pila.
        </p>
      )}

      <input
        ref={fileInput}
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

function LayerRow({
  node,
  depth,
  selected,
  coSelected,
  dragging,
  drop,
  dropShift,
  onSelect,
  onDragStart,
  onDragOverRow,
  onDrop,
  onDragEnd,
}: {
  node: LayerNode
  depth: number
  selected: boolean
  coSelected: boolean
  dragging: boolean
  drop: DropPosition | null
  dropShift: number
  onSelect: (e: React.MouseEvent) => void
  onDragStart: () => void
  onDragOverRow: (position: DropPosition, level: number) => void
  onDrop: () => void
  onDragEnd: () => void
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

  // Igual que en los efectos: solo arrastrable mientras se pulsa el asa, para
  // no secuestrar el arrastre del deslizador de opacidad.
  const [armed, setArmed] = useState(false)
  // Renombrando: el nombre pasa a ser un campo de texto en su sitio.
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
      La fila es una banda de ancho COMPLETO y el sangrado se lo queda la caja
      de dentro. Parece un detalle de maquetación y no lo es: el gesto con el
      que se saca una capa de su grupo es arrastrarla hacia la IZQUIERDA, y con
      el sangrado puesto como margen de la propia caja ese trozo de la izquierda
      no era de nadie — el `dragover` no llegaba, y el único nivel que no se
      podía señalar era justo al que se quiere ir.
    */
    <div
      className="layer-row"
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        const y = (e.clientY - rect.top) / rect.height
        // A qué sangría ha llegado el cursor, contando desde el borde de la
        // banda, que es el nivel 0.
        const level = Math.floor((e.clientX - rect.left) / SANGRIA)
        // En un grupo, la franja central significa "dentro", y dentro de ella
        // la mitad de arriba lo pone encima de sus hijos y la de abajo debajo.
        if (group) {
          onDragOverRow(
            y < 0.25 ? 'before' : y > 0.75 ? 'after' : y < 0.5 ? 'inside-top' : 'inside-bottom',
            level,
          )
        } else onDragOverRow(y < 0.5 ? 'before' : 'after', level)
      }}
      onDrop={(e) => {
        e.preventDefault()
        onDrop()
      }}
    >
      <div
        className={cls}
        style={
          {
            marginLeft: depth * SANGRIA,
            // Cuánto se corre hacia la izquierda la guía de "soltar debajo":
            // es lo que enseña a qué nivel del árbol va a caer la capa.
            '--drop-shift': `${dropShift * SANGRIA}px`,
          } as React.CSSProperties
        }
        draggable={armed}
        onClick={onSelect}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          onDragStart()
        }}
        onDragEnd={() => {
          setArmed(false)
          onDragEnd()
        }}
      >
        <div className="layer-head">
          <span
            className="grip"
            title="Arrastrar para reordenar o meter en un grupo"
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
            title={node.visible ? 'Visible · pulsa para ocultar' : 'Oculta · pulsa para ver'}
          />
          {group && (
            <button
              className="chev-btn"
              onClick={(e) => {
                e.stopPropagation()
                toggleGroupCollapsed(node.id)
              }}
              title={node.collapsed ? 'Desplegar' : 'Plegar'}
            >
              {node.collapsed ? '▸' : '▾'}
            </button>
          )}
          {editando ? (
            /*
              El nombre se edita EN SU SITIO, no en un diálogo: renombrar capas es
              algo que se hace en rachas de cinco o seis seguidas mientras ordenas
              el montaje, y un diálogo por cada una lo vuelve insufrible.
            */
            <input
              className="layer-name-input"
              defaultValue={node.name}
              autoFocus
              // El clic dentro del campo no debe seleccionar ni arrastrar la fila.
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => {
                const nuevo = e.currentTarget.value.trim()
                // Un nombre vacío dejaría una fila sin nada donde pinchar: se
                // descarta el cambio y se queda el que había.
                if (nuevo && nuevo !== node.name) renameLayer(node.id, nuevo)
                setEditando(false)
              }}
              onKeyDown={(e) => {
                // Enter confirma (por el blur) y Esc descarta. Sin Esc, empezar a
                // renombrar sin querer no tendría marcha atrás salvo deshacer.
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.currentTarget.value = node.name
                  e.currentTarget.blur()
                }
                // Las teclas del panel (Supr borra la capa, ⌘C copia) no pueden
                // dispararse mientras se escribe un nombre.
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
              title="Doble clic para renombrar"
            >
              {esMascara
              ? '◒ '
              : group
                ? '📁 '
                : node.mediaType === 'video'
                  ? '🎬 '
                  : node.mediaType === 'shape'
                    ? '◇ '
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
                ? 'Es máscara de la capa de abajo · pulsa para devolverla a capa normal'
                : 'Usar como máscara de la capa de abajo'
            }
          >
            ◒
          </button>
          <button
            className={`copy-fx ${copied ? 'copied' : ''}`}
            disabled={node.effects.length === 0}
            onClick={(e) => {
              // Sin propagar: copiar no debe cambiar la selección, que es
              // justamente la capa donde vas a pegar después.
              e.stopPropagation()
              copyEffects(node.id)
            }}
            title={
              node.effects.length === 0
                ? 'Esta capa no tiene efectos que copiar'
                : copied
                  ? `${node.effects.length} efecto(s) copiados · selecciona otra capa y pulsa ⌘V`
                  : 'Copiar los efectos de esta capa'
            }
          >
            ⧉
          </button>
          <button
            className="icon-btn small"
            onClick={(e) => {
              e.stopPropagation()
              // `removeNode` devuelve TODAS las capas que se van, también las de
              // dentro de un grupo: si no, sus imágenes quedaban para siempre en
              // IndexedDB sin nadie que las reclamara.
              for (const id of removeNode(node.id)) forgetLayerImage(id)
            }}
            title={group ? 'Quitar grupo y su contenido' : 'Quitar capa'}
          >
            ✕
          </button>
        </div>

        {selected && esMascara && (
          <div className="layer-body">
            <p className="hint no-margin mask-note">
              Recorta a la capa de abajo. Ella no se dibuja: lo que manda es su
              {node.maskMode === 'luma' ? ' brillo' : ' transparencia'}.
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
              <span>Invertir</span>
            </label>
          </div>
        )}

        {selected && !esMascara && (
          <div className="layer-body">
            {/* La opacidad ya no vive aquí: es un canal de «Colocación», en el
                panel de la derecha, donde puede reaccionar al audio como la
                escala o la posición. Aquí solo queda la fusión, que no se modula. */}
            <label className="field-label export-fps">
              <span>Fusión</span>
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
}
