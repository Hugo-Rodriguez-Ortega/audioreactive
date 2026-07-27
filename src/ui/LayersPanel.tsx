import { useRef, useState } from 'react'
import {
  useStore,
  BLEND_MODES,
  MASK_MODES,
  flatten,
  isGroup,
  type BlendMode,
  type DropPosition,
  type LayerNode,
  type MaskMode,
} from '../store/useStore'
import { rememberLayerImage, forgetLayerImage } from '../store/useSession'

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

interface DropTarget {
  id: string
  position: DropPosition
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
  const addLayer = useStore((s) => s.addLayer)
  const addGroup = useStore((s) => s.addGroup)
  const groupSelected = useStore((s) => s.groupSelected)
  const moveNode = useStore((s) => s.moveNode)
  const clipboard = useStore((s) => s.clipboardEffects)

  const fileInput = useRef<HTMLInputElement>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)

  const rows = flatten(layers)

  function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    // Varios archivos a la vez = varias capas, en el orden elegido.
    for (const file of Array.from(e.target.files ?? [])) {
      const tipo = file.type.startsWith('video/') ? 'video' : 'image'
      const id = addLayer(URL.createObjectURL(file), file.name, tipo)
      rememberLayerImage(id, file)
    }
    e.target.value = ''
  }

  function endDrag() {
    setDragId(null)
    setDrop(null)
  }

  function onDrop() {
    if (dragId && drop) moveNode(dragId, drop.id, drop.position)
    endDrag()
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
        <button
          className="add-effect-btn"
          onClick={groupSelected}
          disabled={!selectedLayerId}
          title="Meter lo seleccionado en un grupo nuevo"
        >
          ⊞ Agrupar
        </button>
      </div>

      {layers.length === 0 && (
        <p className="hint no-margin">
          Cada capa es una imagen con su cadena de efectos. Un grupo aplica sus
          efectos a todo lo que contiene, ya mezclado.
        </p>
      )}

      <div className="layer-list">
        {rows.map(({ node, depth }) => (
          <LayerRow
            key={node.id}
            node={node}
            depth={depth}
            selected={node.id === selectedLayerId}
            dragging={dragId === node.id}
            drop={drop?.id === node.id ? drop.position : null}
            onDragStart={() => setDragId(node.id)}
            onDragOverRow={(position) => {
              if (dragId && dragId !== node.id) setDrop({ id: node.id, position })
            }}
            onDrop={onDrop}
            onDragEnd={endDrag}
          />
        ))}
      </div>

      {clipboard && (
        <p className="hint no-margin clipboard-hint">
          {clipboard.length} efecto(s) en el portapapeles · selecciona una capa y
          pulsa ⌘V para pegarlos.
        </p>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={onFiles}
      />
    </section>
  )
}

function LayerRow({
  node,
  depth,
  selected,
  dragging,
  drop,
  onDragStart,
  onDragOverRow,
  onDrop,
  onDragEnd,
}: {
  node: LayerNode
  depth: number
  selected: boolean
  dragging: boolean
  drop: DropPosition | null
  onDragStart: () => void
  onDragOverRow: (position: DropPosition) => void
  onDrop: () => void
  onDragEnd: () => void
}) {
  const selectLayer = useStore((s) => s.selectLayer)
  const removeNode = useStore((s) => s.removeNode)
  const toggleLayerVisible = useStore((s) => s.toggleLayerVisible)
  const toggleGroupCollapsed = useStore((s) => s.toggleGroupCollapsed)
  const setLayerOpacity = useStore((s) => s.setLayerOpacity)
  const setLayerBlend = useStore((s) => s.setLayerBlend)
  const copyEffects = useStore((s) => s.copyEffects)
  const setNodeMask = useStore((s) => s.setNodeMask)
  const toggleMaskInvert = useStore((s) => s.toggleMaskInvert)
  const copied = useStore((s) => s.clipboardSourceId === node.id)

  // Igual que en los efectos: solo arrastrable mientras se pulsa el asa, para
  // no secuestrar el arrastre del deslizador de opacidad.
  const [armed, setArmed] = useState(false)
  const group = isGroup(node)

  const esMascara = node.maskMode !== null
  const cls = [
    'layer-card',
    group ? 'is-group' : '',
    esMascara ? 'is-mask' : '',
    selected ? 'selected' : '',
    node.visible ? '' : 'hidden-layer',
    dragging ? 'dragging' : '',
    drop ? `drop-${drop.startsWith('inside') ? 'inside' : drop}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={cls}
      style={{ marginLeft: depth * 14 }}
      draggable={armed}
      onClick={() => selectLayer(node.id)}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        const y = (e.clientY - rect.top) / rect.height
        // En un grupo, la franja central significa "dentro", y dentro de ella
        // la mitad de arriba lo pone encima de sus hijos y la de abajo debajo.
        if (group) {
          onDragOverRow(
            y < 0.25 ? 'before' : y > 0.75 ? 'after' : y < 0.5 ? 'inside-top' : 'inside-bottom',
          )
        } else onDragOverRow(y < 0.5 ? 'before' : 'after')
      }}
      onDrop={(e) => {
        e.preventDefault()
        onDrop()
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
        <span className="layer-name">
          {esMascara ? '◒ ' : group ? '📁 ' : node.mediaType === 'video' ? '🎬 ' : ''}
          {node.name}
        </span>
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
            removeNode(node.id)
            if (!group) forgetLayerImage(node.id)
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
          <div className="slider-row">
            <span>Opacidad</span>
            <span className="slider-val">{Math.round(node.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={node.opacity}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setLayerOpacity(node.id, Number(e.target.value), true)}
          />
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
  )
}
