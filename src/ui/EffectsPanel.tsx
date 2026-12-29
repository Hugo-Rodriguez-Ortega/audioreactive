import { t } from '../i18n'
import { useEffect,useState,useSyncExternalStore } from 'react'
import {
  useStore,
  selectedLayer,type EffectInstance,type LayerNode
} from '../store/useStore'
import {
  EFFECT_MAP,
  EFFECTS,
  isGroupEffect,
  type EffectDef
} from '../effects/registry'
import { PresetsBar } from './PresetsBar'
import { ClipSection } from './ClipSection'
import { EffectPicker } from './EffectPicker'
import { SpanSection } from './SpanSection'
import { planPegarCapa,portapapeles } from './keyClipboard'
import { Icon } from './Icon'
import { DepthSection } from './DepthSection'
import { isRandomizable } from '../engine/randomizer'
import { ShapeSection,TextSection,GradientSection,CameraSection,TransformSection } from './nodeSections'
import { DepthHint,RandomControls,ParamControls } from './paramControls'
import { BulkSource } from './BulkSource'

/**
 * Pasting a whole layer's animation onto the selected one (2026-09-27). It
 * only appears while the clipboard holds one — copied from the «Animación»
 * lanes — and it says what was left out: an effect the target does not have
 * would otherwise vanish in silence.
 */
function PasteLayerAnimation({ node }: { node: LayerNode }) {
  const copiado = useSyncExternalStore(portapapeles.suscribir, portapapeles.get)
  const pasteKeys = useStore((s) => s.pasteKeys)
  const [aviso, setAviso] = useState<string | null>(null)
  if (copiado?.tipo !== 'capa') return null
  const pegar = () => {
    const { escrituras, sinSitio } = planPegarCapa(node, copiado.animacion)
    pasteKeys(escrituras)
    setAviso(
      escrituras.length === 0
        ? t('Nada que pegar: esta capa no tiene ninguno de esos mandos.')
        : sinSitio.length
          ? t('Pegados {0}. Sin sitio en esta capa: {1}.', escrituras.length, sinSitio.join(', '))
          : `${t('Pegados')} ${escrituras.length} ${escrituras.length === 1 ? t('mando') : t('mandos')}.`,
    )
  }
  return (
    <div className="effect-param paste-animation">
      <div className="slider-row">
        <button className="add-effect-btn" onClick={pegar}>
          <Icon name="clipboard" size={14} /> {t('Pegar la animación de «')}{copiado.nombre}»
        </button>
        <button
          className="key-btn nav"
          onClick={() => {
            portapapeles.set(null)
            setAviso(null)
          }}
          title={t('Vaciar el portapapeles de animación')}
          aria-label={t('Vaciar')}
        >
          <Icon name="x" size={12} />
        </button>
      </div>
      {aviso && <p className="hint no-margin">{aviso}</p>}
    </div>
  )
}

/**
 * «Efecto de grupo»: what a group does with its children, above the chain.
 *
 * It is stored in `node.effects` like any other, so everything effects already
 * do works on it, but it is not a link of the chain: there is only one and its
 * order means nothing.
 */
function GroupEffectSection({
  fx,
  open,
  onToggleOpen,
}: {
  fx: EffectInstance | undefined
  open: boolean
  onToggleOpen: () => void
}) {
  const addEffect = useStore((s) => s.addEffect)
  const otros = EFFECTS.filter((e) => e.kind === 'group' && e.type !== fx?.type)
  return (
    <section className="group-effect">
      <h2>{t('Efecto de grupo')}</h2>
      {fx ? (
        <EffectCard fx={fx} open={open} onToggleOpen={onToggleOpen} />
      ) : (
        <p className="hint no-margin">
          {t('Usa las capas del grupo como piezas: dejan de verse por su cuenta y es el efecto quien las coloca.')}
        </p>
      )}
      {otros.length > 0 && (
        <div className="group-effect-options">
          {fx && <span className="hint no-margin">{t('Cambiar por')}</span>}
          {otros.map((e) => (
            <button key={e.type} className="add-effect-btn" onClick={() => addEffect(e.type)}>
              + {e.label}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

/** Where the dragged card would land: before or after card `id`. */
interface DropTarget {
  id: string
  before: boolean
}

/**
 * The effect chain (right-hand sidebar). Several cards can be open at once (to
 * compare and tune two effects side by side); new effects appear at the top and
 * open by themselves. The order is changed by dragging a card by its handle
 * (⠿).
 */
export function EffectsPanel() {
  const layer = useStore(selectedLayer)
  const todos = layer?.effects ?? []
  const effects = todos.filter((e) => !isGroupEffect(e.type))
  const deGrupo = todos.find((e) => isGroupEffect(e.type))
  const addEffect = useStore((s) => s.addEffect)
  const moveEffects = useStore((s) => s.moveEffects)
  const selectEffects = useStore((s) => s.selectEffects)
  const rawSelected = useStore((s) => s.selectedEffectIds)
  const lastAddedId = useStore((s) => s.lastAddedId)

  // The selection can drag along ids of already deleted effects (undo, remove):
  // it is pruned against the current chain at the moment of using it.
  const selectedIds = rawSelected.filter((id) => effects.some((e) => e.id === id))

  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (lastAddedId) setOpenIds((cur) => new Set(cur).add(lastAddedId))
  }, [lastAddedId])

  const toggleOpen = (id: string) =>
    setOpenIds((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })

  /** Clicking a card: plain selects it, ⇧ a range, ⌘ adds/removes. */
  function onCardClick(e: React.MouseEvent, id: string) {
    const ids = effects.map((x) => x.id)
    if (e.shiftKey) {
      const anchor = selectedIds.length ? selectedIds[selectedIds.length - 1] : id
      const a = ids.indexOf(anchor)
      const b = ids.indexOf(id)
      selectEffects(ids.slice(Math.min(a, b), Math.max(a, b) + 1))
    } else if (e.metaKey || e.ctrlKey) {
      selectEffects(
        selectedIds.includes(id)
          ? selectedIds.filter((x) => x !== id)
          : [...selectedIds, id],
      )
    } else {
      selectEffects([id])
    }
  }

  const [dragId, setDragId] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)

  // Dragging a card from the selection moves the whole block.
  const dragBlock =
    dragId && selectedIds.includes(dragId) && selectedIds.length > 1
      ? new Set(selectedIds)
      : new Set(dragId ? [dragId] : [])

  function endDrag() {
    setDragId(null)
    setDrop(null)
  }

  function onDrop() {
    if (!dragId || !drop) return endDrag()
    moveEffects([...dragBlock], drop.id, drop.before)
    endDrag()
  }

  // With no layer selected there is no chain to edit: the effects belong to it.
  if (!layer) {
    return (
      <aside className="panel panel-right">
        <h2>{t('Cadena de efectos')}</h2>
        <p className="hint no-margin">
          {t('Añade una capa en el panel izquierdo y selecciónala: cada capa lleva su propia cadena de efectos.')}
        </p>
      </aside>
    )
  }

  return (
    <aside className="panel panel-right">
      <h2>
        {t('Cadena de efectos')} <span className="panel-subject">· {layer.name}</span>
      </h2>

      <PresetsBar effects={todos} />

      <PasteLayerAnimation node={layer} />

      {layer.kind === 'layer' && layer.mediaType === 'shape' && <ShapeSection node={layer} />}
      {layer.kind === 'layer' && layer.mediaType === 'text' && <TextSection node={layer} />}
      {layer.kind === 'layer' && layer.mediaType === 'gradient' && (
        <GradientSection node={layer} />
      )}
      {layer.kind === 'layer' && layer.mediaType === 'camera' && <CameraSection node={layer} />}

      <TransformSection node={layer} />

      <SpanSection node={layer} />

      {/* Los ajustes del mapa solo tienen sentido si algo lo lee. */}
      {layer.kind === 'layer' &&
        effects.some((e) => {
          const def = EFFECT_MAP[e.type]
          return e.enabled && def?.kind === 'filter' && def.needsDepth
        }) && <DepthSection node={layer} />}

      {/* Solo aparece en capas de vídeo: dice qué trozo del material se usa. */}
      {layer.kind === 'layer' && <ClipSection node={layer} />}

      {layer.kind === 'group' && (
        <GroupEffectSection
          fx={deGrupo}
          open={!!deGrupo && openIds.has(deGrupo.id)}
          onToggleOpen={() => deGrupo && toggleOpen(deGrupo.id)}
        />
      )}

      <EffectPicker onAdd={addEffect} />

      {/* «Velocidad» cambia qué fotograma del VÍDEO se ve: sobre una imagen o
          un grupo no hay tiempo que estirar, y parecería un efecto roto. */}
      {effects.some((e) => EFFECT_MAP[e.type]?.kind === 'time') &&
        (layer.kind !== 'layer' || layer.mediaType !== 'video') && (
          <p className="hint no-margin warn-hint">
            {t('«Velocidad» actúa sobre el vídeo de la capa: en')}{' '}
            {layer.kind === 'group'
              ? t('un grupo')
              : layer.mediaType === 'camera'
                ? t('una cámara en directo, que no se puede acelerar ni frenar,')
                : t('una imagen')}{' '}
            {t('no hace nada.')}
          </p>
        )}

      {/* Zoom y giro transforman el rastro acumulado: sin rastro no hay nada
          que transformar, y el efecto parecería roto. */}
      {effects.some((e) => e.type === 'trailZoom' || e.type === 'trailSpin') &&
        !effects.some((e) => e.type === 'trail') && (
          <p className="hint no-margin warn-hint">
            {t('El zoom y el giro de estela transforman el rastro: añade también «Estelas» a esta capa o no se verá nada.')}
          </p>
        )}

      {effects.length === 0 && (
        <p className="hint">
          {t('Añade un efecto a esta capa. Cada uno se modula con su propio rango de frecuencias; pon su sensibilidad a 0 para usarlo estático.')}
        </p>
      )}

      {/* La dirección de la cascada no se adivina mirando la lista, y aquí es
          donde se equivoca todo el mundo: hay que decirlo. */}
      {effects.length > 1 && (
        <p className="hint no-margin chain-note">
          {t('El de')} <strong>{t('arriba se aplica el último')}</strong>{t(', encima de todos los demás — como las capas. Un difuminado sobre un pixelado difumina el pixelado.')}
        </p>
      )}

      {selectedIds.length > 1 && (
        <p className="hint no-margin clipboard-hint">
          {selectedIds.length} {t('efectos seleccionados · arrastra para moverlos juntos · ⌘C copia · ⌫ borra · Esc suelta.')}
        </p>
      )}

      <div className="effect-list">
        {effects.map((fx) => (
          <EffectCard
            key={fx.id}
            fx={fx}
            open={openIds.has(fx.id)}
            selected={selectedIds.includes(fx.id)}
            onSelect={(e) => onCardClick(e, fx.id)}
            onToggleOpen={() => toggleOpen(fx.id)}
            dragging={dragBlock.has(fx.id)}
            dropSide={drop?.id === fx.id ? (drop.before ? 'before' : 'after') : null}
            onDragStart={() => {
              if (!selectedIds.includes(fx.id)) selectEffects([fx.id])
              setDragId(fx.id)
            }}
            onDragOverCard={(before) => {
              if (dragId && !dragBlock.has(fx.id)) setDrop({ id: fx.id, before })
            }}
            onDrop={onDrop}
            onDragEnd={endDrag}
          />
        ))}
      </div>
    </aside>
  )
}

/**
 * The node's placement: scale, rotation and position.
 *
 * It goes OUTSIDE the effect chain, and above it, because it is a property of
 * the node: it is always there, nothing has to be added to move a layer, and its
 * place does not depend on the order. It used to be four draggable effects,
 * which suggested that placing them before or after changed something — and it
 * changed nothing, because they accumulated commutatively.
 */
function EffectCard({
  fx,
  open,
  selected = false,
  onSelect,
  onToggleOpen,
  dragging = false,
  dropSide = null,
  onDragStart,
  onDragOverCard,
  onDrop,
  onDragEnd,
}: {
  fx: EffectInstance
  open: boolean
  onToggleOpen: () => void
  // The rest is for a card of the chain. A group effect's has no order to
  // change and nothing to be selected with.
  selected?: boolean
  onSelect?: (e: React.MouseEvent) => void
  dragging?: boolean
  dropSide?: 'before' | 'after' | null
  onDragStart?: () => void
  onDragOverCard?: (before: boolean) => void
  onDrop?: () => void
  onDragEnd?: () => void
}) {
  const meta: EffectDef | undefined = EFFECT_MAP[fx.type]
  const removeEffect = useStore((s) => s.removeEffect)
  const toggleEffect = useStore((s) => s.toggleEffect)
  const setParamBase = useStore((s) => s.setParamBase)
  const toggleParamKey = useStore((s) => s.toggleParamKey)
  const setParamAmount = useStore((s) => s.setParamAmount)
  const setParamBand = useStore((s) => s.setParamBand)
  const setParamShape = useStore((s) => s.setParamShape)
  const setParamSource = useStore((s) => s.setParamSource)
  const setParamRamp = useStore((s) => s.setParamRamp)
  const setParamText = useStore((s) => s.setParamText)
  const setEffectSource = useStore((s) => s.setEffectSource)
  const setEffectRandom = useStore((s) => s.setEffectRandom)

  // The card is only draggable while the handle is held: otherwise any drag
  // over a slider or over the spectrum would start one.
  const [armed, setArmed] = useState(false)

  const cls = [
    'effect-card',
    fx.enabled ? '' : 'disabled',
    selected ? 'fx-selected' : '',
    dragging ? 'dragging' : '',
    dropSide ? `drop-${dropSide}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  // An effect this build does not know: it comes from a project saved with a
  // newer version, or from a type that was withdrawn. It is NOT deleted by
  // itself (that would silently destroy the user's work) nor allowed to blow up
  // the whole panel while reading its metadata: it is shown inert and with the
  // way out at hand.
  if (!meta) {
    return (
      <div className="effect-card disabled">
        <div className="effect-head">
          <span className="layer-name">{t('Efecto no reconocido ·')} {fx.type}</span>
          <div className="effect-actions">
            <button
              className="icon-btn small"
              onClick={() => removeEffect(fx.id)}
              title={t('Quitar este efecto del montaje')}
            >
              ✕
            </button>
          </div>
        </div>
        <p className="hint no-margin">
          {t('Esta versión de la aplicación no sabe qué es «')}{fx.type}{t('». Se queda guardado y sin aplicar por si abres el proyecto en otra versión.')}
        </p>
      </div>
    )
  }

  return (
    <div
      className={cls}
      draggable={armed}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart?.()
      }}
      onDragOver={(e) => {
        if (!onDragOverCard) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        onDragOverCard(e.clientY < rect.top + rect.height / 2)
      }}
      onDrop={(e) => {
        if (!onDrop) return
        e.preventDefault()
        onDrop()
      }}
      onDragEnd={() => {
        setArmed(false)
        onDragEnd?.()
      }}
    >
      {/* Clic en la cabecera: selecciona (⇧ rango, ⌘ suelto). Los botones de
          dentro hacen además lo suyo; los deslizadores del cuerpo no
          seleccionan. */}
      <div className="effect-head" onClick={onSelect}>
        {onDragStart && <span
          className="grip"
          title={t('Arrastrar para reordenar (con varios seleccionados, mueve el bloque)')}
          onPointerDown={() => setArmed(true)}
          onPointerUp={() => setArmed(false)}
        >
          ⠿
        </span>}
        <button
          className={`toggle ${fx.enabled ? 'on' : 'off'}`}
          onClick={() => toggleEffect(fx.id)}
          aria-pressed={fx.enabled}
          title={fx.enabled ? t('Aplicado · pulsa para desactivar') : t('Desactivado · pulsa para aplicar')}
        />
        <button className="effect-name-btn" onClick={onToggleOpen}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {meta.label}
        </button>
        <div className="effect-actions">
          <button
            className="icon-btn small"
            onClick={() => removeEffect(fx.id)}
            title={t('Quitar')}
          >
            ✕
          </button>
        </div>
      </div>

      {open && (
        <div className="effect-body">
          {meta.kind === 'filter' && meta.needsDepth && <DepthHint />}
          {meta.params.length > 1 && (
            <BulkSource onPick={(src) => setEffectSource(fx.id, src)} />
          )}
          {/* Un bloque por mando. Con un solo parámetro se ve igual que antes;
              con varios, cada uno trae su propia banda y su propia respuesta. */}
          {meta.params.map((def) => {
            const state = fx.params[def.key]
            if (!state) return null
            return (
              <ParamControls
                key={def.key}
                effectId={fx.id}
                def={def}
                state={state}
                showName={meta.params.length > 1}
                onBase={(v) => setParamBase(fx.id, def.key, v)}
                onToggleKey={() => toggleParamKey(fx.id, def.key)}
                keyTarget={{ kind: 'fx', id: fx.id, key: def.key }}
                onAmount={(v) => setParamAmount(fx.id, def.key, v)}
                onBand={(b, c) => setParamBand(fx.id, def.key, b, c)}
                onShape={(p, c) => setParamShape(fx.id, def.key, p, c)}
                onSource={(src) => setParamSource(fx.id, def.key, src)}
                onRamp={(stops) => setParamRamp(fx.id, def.key, stops)}
                onText={(v) => setParamText(fx.id, def.key, v)}
              />
            )
          })}
          {meta.params.some(isRandomizable) && (
            <RandomControls random={fx.random} onChange={(r) => setEffectRandom(fx.id, r)} />
          )}
        </div>
      )}
    </div>
  )
}
