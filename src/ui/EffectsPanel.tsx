import { t } from '../i18n'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  useStore,
  selectedLayer,
  type AudioModulation,
  type Band,
  type EffectInstance,
  type EffectRandom,
  type ParamTarget,
  type Keyframe,
  DEFAULT_EFFECT_RANDOM,
  type LayerNode,
  normalizeStops,
  type Layer,
  type ModSource,
  type ParamState,
  type RampStop,
  type Shape,
  type ShapeMode,
} from '../store/useStore'
import { useTick } from './clock'
import { DIVISIONS, WAVE_LABELS } from './lfoLabels'
import { TRANSFORM_PARAMS, isNeutralTransform } from '../store/transform'
import {
  EFFECT_MAP,
  type EffectDef,
  type ParamDef,
} from '../effects/registry'
import { effectLevels, gradientOwner, shapeOwner, signalKey, textOwner } from '../engine/levels'
import { Spectrum } from './Spectrum'
import { ResponseScope } from './ResponseScope'
import { PresetsBar } from './PresetsBar'
import { NumberValue } from './NumberValue'
import { ClipSection } from './ClipSection'
import { EffectPicker } from './EffectPicker'
import { SpanSection } from './SpanSection'
import { StemHint } from './StemsSection'
import { copiarMando, planPegarCapa, portapapeles, reescalar } from './keyClipboard'
import { Icon } from './Icon'
import { STEM_LABEL } from '../engine/stemModels'
import { AUDIO_STEMS, isAudioStem, type Modulation } from '../store/tree'
import { DepthSection } from './DepthSection'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS } from '../text'
import { GRADIENT_PARAMS, GRADIENT_PRESETS } from '../gradient'
import { FontPicker } from './FontPicker'
import { SvgStampControl } from './SvgStampControl'
import { activateCamera, getCameraStatus, subscribeCameras } from '../engine/cameras'
import { listDevices, onDevicesChanged, type InputDevice } from '../engine/mediaDevices'
import { explainMediaError } from '../engine/mediaErrors'
import { RANDOM_DIVISIONS, isRandomizable } from '../engine/randomizer'
import { baseAt, keyIndexAt, neighbourKey } from '../store/keyframes'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { depthStatus, subscribeDepth, videoDepthStatus } from '../engine/depth'

const fmtHz = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${Math.round(n)}`
const fmtBand = (b: Band) => `${fmtHz(b.low)}–${fmtHz(b.high)} Hz`

/**
 * A colour control is stored as a number (`0xRRGGBB`) but `<input
 * type="color">` speaks `#rrggbb`. It is translated here, and only here: the
 * rest of the application never finds out that number is a colour.
 */
const packedToHex = (packed: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(packed))).toString(16).padStart(6, '0')}`
const hexToPacked = (hex: string) => parseInt(hex.slice(1), 16) || 0

/**
 * A live meter of the effect's already shaped signal.
 *
 * It touches the DOM from its own rAF instead of going through React state:
 * that is 60 updates per second per effect, and repainting the panel at that
 * rate is more than anyone can take.
 */
function Meter({ id }: { id: string }) {
  const fill = useRef<HTMLDivElement>(null)

  // On the central clock: with many cards open, one loop per meter meant dozens
  // competing (see `ui/clock.ts`).
  useTick(() => {
    const level = effectLevels.get(id) ?? 0
    // In absolute value: a bipolar LFO publishes NEGATIVE signals (the control
    // goes below its base), and without this the bar would sit at zero for half
    // the wave, as if the oscillator were stopped.
    if (fill.current) fill.current.style.width = `${Math.min(Math.abs(level), 1) * 100}%`
  })

  return (
    <div className="meter" title={t('Señal que está entrando ahora mismo')}>
      <div className="meter-fill" ref={fill} />
    </div>
  )
}

/**
 * «All the controls on this card, to the same source».
 *
 * It is a SHORTCUT, not another place where the data lives: it writes the source
 * into every control and disappears. The real granularity is still the control —
 * which is what lets a glitch's displacement follow the kick while its slices go
 * on the bar — but hooking up a whole six-control card one by one is a toll that
 * adds nothing.
 *
 * It goes back to «—» after each use on purpose: it does not represent a state
 * (the controls can have different sources), but an action.
 */
/**
 * The source selectors' values: `audio`, `audio:<stem>` or `lfo:<id>`. Written
 * once so the card's selector and the «all the controls» one cannot disagree.
 */
const valorDeFuente = (mod: Modulation): string =>
  mod.kind === 'lfo' ? `lfo:${mod.lfoId}` : mod.stem ? `audio:${mod.stem}` : 'audio'

function fuenteDeValor(v: string): ModSource {
  if (v.startsWith('lfo:')) return { kind: 'lfo', lfoId: v.slice(4) }
  const stem = v.slice(6)
  return isAudioStem(stem) ? { kind: 'audio', stem } : { kind: 'audio' }
}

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
          : `Pegados ${escrituras.length} ${escrituras.length === 1 ? 'mando' : 'mandos'}.`,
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

function BulkSource({ onPick }: { onPick: (source: ModSource) => void }) {
  const lfos = useStore((s) => s.lfos)
  return (
    <div className="slider-row bulk-source">
      <span className="audio-label">{t('Todos los mandos')}</span>
      <select
        className="source-select"
        value=""
        onChange={(e) => {
          const v = e.target.value
          if (!v) return
          onPick(fuenteDeValor(v))
          e.target.value = ''
        }}
      >
        <option value="">—</option>
        <option value="audio">{t('Al sonido')}</option>
        {AUDIO_STEMS.map((st) => (
          <option key={st} value={`audio:${st}`}>
            {`A ${STEM_LABEL[st].toLowerCase()}`}
          </option>
        ))}
        {lfos.map((l) => (
          <option key={l.id} value={`lfo:${l.id}`}>
            A {l.name}
          </option>
        ))}
      </select>
    </div>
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
  const effects = layer?.effects ?? []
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

      <PresetsBar effects={effects} />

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
/**
 * A DRAWN layer's controls.
 *
 * It goes above the effect chain and below the placement, which is the order you
 * think in: what this layer is, where it is, and what we do to it on top.
 *
 * It does not carry the `.effect-card` class: it is not an effect and is not
 * dragged. It is the same rule already noted with the «Colocación» block and
 * with the LFO cards — whatever is not an effect does not carry that class, it
 * only shares the look through CSS. Skipping it cost three lab tests last
 * time.
 */
function ShapeSection({ node }: { node: Layer }) {
  const setShapeBase = useStore((s) => s.setShapeBase)
  const toggleShapeKey = useStore((s) => s.toggleShapeKey)
  const setShapeAmount = useStore((s) => s.setShapeAmount)
  const setShapeBand = useStore((s) => s.setShapeBand)
  const setShapeShape = useStore((s) => s.setShapeShape)
  const setShapeSource = useStore((s) => s.setShapeSource)
  const [open, setOpen] = useState(true)

  const def = node.shape ? SHAPE_MAP[node.shape.kind] : undefined
  if (!node.shape || !def) return null

  return (
    <div className="node-transform">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {def.label}
        </button>
      </div>

      {open && (
        <div className="effect-body">
          <p className="hint no-margin">
            {t('Esta capa se dibuja, no viene de un fichero. Sus mandos reaccionan al audio como los de cualquier efecto.')}
          </p>
          {def.params.map((d) => {
            const state = node.shape?.params[d.key]
            if (!state) return null
            return (
              <ParamControls
                key={d.key}
                // The engine publishes the shape's signals under `sh:<node>`,
                // apart from the placement's (`tr:`) and the effects': a node
                // has all three at once.
                effectId={shapeOwner(node.id)}
                def={d}
                state={state}
                showName
                onBase={(v) => setShapeBase(d.key, v)}
                onToggleKey={() => toggleShapeKey(d.key)}
                keyTarget={{ kind: 'sh', key: d.key }}
                onAmount={(v) => setShapeAmount(d.key, v)}
                onBand={(b, c) => setShapeBand(d.key, b, c)}
                onShape={(p, c) => setShapeShape(d.key, p, c)}
                onSource={(src) => setShapeSource(d.key, src)}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * A TEXT layer's controls: the font and everything else.
 *
 * Sister to `ShapeSection` and, like it, without the `.effect-card` class: it is
 * not an effect and is not dragged.
 *
 * The font goes at the TOP and apart from the controls on purpose. It is not a
 * control — it is not modulated, it is not copied with the layer and it is
 * shared between layers — but a reference to a project resource, just like a
 * photo layer's image.
 */
function TextSection({ node }: { node: Layer }) {
  const setTextBase = useStore((s) => s.setTextBase)
  const toggleTextKey = useStore((s) => s.toggleTextKey)
  const setTextAmount = useStore((s) => s.setTextAmount)
  const setTextBand = useStore((s) => s.setTextBand)
  const setTextShape = useStore((s) => s.setTextShape)
  const setTextSource = useStore((s) => s.setTextSource)
  const setTextContent = useStore((s) => s.setTextContent)
  const setTextFont = useStore((s) => s.setTextFont)
  const [open, setOpen] = useState(true)

  if (!node.text) return null
  const estado = node.text

  return (
    <div className="node-transform">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {t('Texto')}
        </button>
      </div>

      {open && (
        <div className="effect-body">
          <FontPicker fontId={estado.fontId} onChoose={setTextFont} />
          {TEXT_PARAMS.map((d) => {
            const state = estado.params[d.key]
            if (!state) return null
            return (
              <ParamControls
                key={d.key}
                // The text's signals are published under `tx:<node>`, apart
                // from the placement's (`tr:`) and the effects'.
                effectId={textOwner(node.id)}
                def={d}
                state={state}
                showName
                onBase={(v) => setTextBase(d.key, v)}
                onToggleKey={() => toggleTextKey(d.key)}
                keyTarget={{ kind: 'tx', key: d.key }}
                onAmount={(v) => setTextAmount(d.key, v)}
                onBand={(b, c) => setTextBand(d.key, b, c)}
                onShape={(p, c) => setTextShape(d.key, p, c)}
                onSource={(src) => setTextSource(d.key, src)}
                onText={setTextContent}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

/** A ramp as a CSS gradient, for the preset swatches. */
const cssRamp = (stops: RampStop[]) =>
  `linear-gradient(to right, ${stops
    .map((s) => `#${s.color.toString(16).padStart(6, '0')} ${(s.at * 100).toFixed(1)}%`)
    .join(', ')})`

/**
 * A GRADIENT layer's controls: the factory gradients on top, then the colours
 * and everything else.
 *
 * Sister to `ShapeSection` and `TextSection`, without `.effect-card` for the
 * same reason. The presets only replace the COLOURS: the type, the angle and the
 * modulation someone has already tuned stay as they are.
 */
function GradientSection({ node }: { node: Layer }) {
  const setGradientBase = useStore((s) => s.setGradientBase)
  const toggleGradientKey = useStore((s) => s.toggleGradientKey)
  const setGradientAmount = useStore((s) => s.setGradientAmount)
  const setGradientBand = useStore((s) => s.setGradientBand)
  const setGradientShape = useStore((s) => s.setGradientShape)
  const setGradientSource = useStore((s) => s.setGradientSource)
  const setGradientRamp = useStore((s) => s.setGradientRamp)
  const applyGradientPreset = useStore((s) => s.applyGradientPreset)
  const [open, setOpen] = useState(true)

  if (!node.gradient) return null
  const estado = node.gradient

  return (
    <div className="node-transform">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {t('Degradado')}
        </button>
      </div>

      {open && (
        <div className="effect-body">
          <div className="gradient-presets" role="group" aria-label={t('Degradados de fábrica')}>
            {GRADIENT_PRESETS.map((p, i) => (
              <button
                key={p.name}
                className="gradient-preset"
                style={{ background: cssRamp(p.stops) }}
                title={p.name}
                aria-label={p.name}
                onClick={() => applyGradientPreset(i)}
              />
            ))}
          </div>
          {GRADIENT_PARAMS.map((d) => {
            const state = estado.params[d.key]
            if (!state) return null
            return (
              <ParamControls
                key={d.key}
                // The gradient's signals are published under `gr:<node>`, apart
                // from the placement's (`tr:`) and the effects'.
                effectId={gradientOwner(node.id)}
                def={d}
                state={state}
                showName
                onBase={(v) => setGradientBase(d.key, v)}
                onToggleKey={() => toggleGradientKey(d.key)}
                keyTarget={{ kind: 'gr', key: d.key }}
                onAmount={(v) => setGradientAmount(d.key, v)}
                onBand={(b, c) => setGradientBand(d.key, b, c)}
                onShape={(p, c) => setGradientShape(d.key, p, c)}
                onSource={(src) => setGradientSource(d.key, src)}
                onRamp={setGradientRamp}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * A camera layer's camera: which one, mirrored or not, and how it stands.
 *
 * Without `.effect-card`, like the shape and text sections. The connection's
 * state is not in the document (see `engine/cameras.ts`) and is read with its
 * own subscription: it changes because of things outside — a permission, a cable
 * — and must repaint nothing beyond this.
 */
function CameraSection({ node }: { node: Layer }) {
  const setCameraDevice = useStore((s) => s.setCameraDevice)
  const setCameraMirror = useStore((s) => s.setCameraMirror)
  const estado = useSyncExternalStore(subscribeCameras, () => getCameraStatus(node.id))
  const [camaras, setCamaras] = useState<InputDevice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(true)

  // The list is rebuilt when something is plugged in or out, and when the state
  // changes: after granting permission, the names finally arrive.
  useEffect(() => {
    let vivo = true
    const cargar = () => {
      void listDevices('videoinput').then((r) => {
        if (vivo) setCamaras(r.devices.filter((d) => !d.isDefault))
      })
    }
    cargar()
    const dejar = onDevicesChanged(cargar)
    return () => {
      vivo = false
      dejar()
    }
  }, [estado])

  if (!node.camera) return null
  const cam = node.camera
  const conectada = camaras.some((d) => d.deviceId === cam.deviceId)

  async function activar() {
    setError(null)
    try {
      await activateCamera(cam.deviceId || null)
    } catch (e) {
      setError(explainMediaError(e, 'camera'))
    }
  }

  const mensaje: Record<string, string> = {
    connecting: t('Conectando con «{0}»…', cam.label),
    on: t('En directo: {0}', cam.label),
    'needs-permission': t('Cámara desconectada: el navegador necesita permiso para abrirla.'),
    denied: t('El permiso de la cámara está bloqueado: candado de la barra de direcciones → Cámara → Permitir, y pulsa Activar.'),
    missing: t('No encuentro «{0}»: elige otra cámara en la lista.', cam.label),
    'in-use': t('La cámara la está usando otra aplicación. Ciérrala allí y pulsa Activar.'),
    error: t('No se ha podido abrir la cámara.'),
  }
  const pideClic = estado === 'needs-permission' || estado === 'denied' || estado === 'in-use' || estado === 'error'

  return (
    <div className="node-transform">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {t('Cámara')}
        </button>
      </div>

      {open && (
        <div className="effect-body">
          <div className="slider-row">
            <span>{t('Cámara')}</span>
            <select
              className="source-select"
              value={conectada ? cam.deviceId : ''}
              onChange={(e) => {
                const elegida = camaras.find((d) => d.deviceId === e.target.value)
                if (elegida) setCameraDevice(node.id, { deviceId: elegida.deviceId, label: elegida.label })
              }}
            >
              {!conectada && <option value="">{cam.label || t('Elige una cámara')}</option>}
              {camaras.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || t('Cámara sin nombre')}
                </option>
              ))}
            </select>
          </div>

          <label className="check-row">
            <input
              type="checkbox"
              checked={cam.mirror}
              onChange={(e) => setCameraMirror(node.id, e.target.checked)}
            />
            <span>{t('Espejo')}</span>
          </label>

          {estado && (
            <p className={`hint no-margin ${estado === 'on' || estado === 'connecting' ? '' : 'warn-hint'}`}>
              {mensaje[estado]}
            </p>
          )}
          {pideClic && (
            <button className="load-btn" onClick={() => void activar()}>
              {t('● Activar')}
            </button>
          )}
          {error && <p className="hint no-margin warn-hint">{error}</p>}

          <p className="hint no-margin">
            {t('La cámara corre en directo: sus efectos reaccionan al audio mientras te ves. Para guardarlo, ⏺ Grabar en la barra de abajo.')}
          </p>
        </div>
      )}
    </div>
  )
}

function TransformSection({ node }: { node: LayerNode }) {
  const setTransformBase = useStore((s) => s.setTransformBase)
  const toggleTransformKey = useStore((s) => s.toggleTransformKey)
  const setTransformAmount = useStore((s) => s.setTransformAmount)
  const setTransformBand = useStore((s) => s.setTransformBand)
  const setTransformShape = useStore((s) => s.setTransformShape)
  const setTransformSource = useStore((s) => s.setTransformSource)
  const setNodeSource = useStore((s) => s.setNodeSource)
  const resetTransform = useStore((s) => s.resetTransform)
  const [open, setOpen] = useState(false)

  const movido = !isNeutralTransform(node.transform)

  return (
    <div className={`node-transform ${movido ? '' : 'at-rest'}`}>
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {t('Colocación')}
          {movido && <span className="layer-fx">●</span>}
        </button>
        <div className="effect-actions">
          <button
            className="icon-btn small"
            onClick={resetTransform}
            disabled={!movido}
            title={t('Devolver al centro, a tamaño natural y sin girar')}
          >
            ⟲
          </button>
        </div>
      </div>

      {open && (
        <div className="effect-body">
          <p className="hint no-margin">
            {t('Dónde va este')} {node.kind === 'group' ? t('grupo') : t('capa')} {t('en la mesa. No forma parte de la cadena: da igual el orden, así que no se arrastra.')}
          </p>
          <BulkSource onPick={setNodeSource} />
          {TRANSFORM_PARAMS.map(({ key, def }) => (
            <ParamControls
              key={key}
              // The engine publishes the placement's signals under `tr:<node>`,
              // apart from the effects'.
              effectId={`tr:${node.id}`}
              def={def}
              state={node.transform[key]}
              showName
              onBase={(v) => setTransformBase(key, v)}
              onToggleKey={() => toggleTransformKey(key)}
              keyTarget={{ kind: 'tr', channel: key }}
              onAmount={(v) => setTransformAmount(key, v)}
              onBand={(b, c) => setTransformBand(key, b, c)}
              onShape={(p, c) => setTransformShape(key, p, c)}
              onSource={(src) => setTransformSource(key, src)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** A compact slider for the response params. */
function ShapeSlider({
  label,
  unit,
  min,
  max,
  step,
  value,
  scale,
  onChange,
}: {
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
  /**
   * The factor between what is shown and what is stored. The threshold is shown
   * as a % but internally runs from 0 to 1.
   */
  scale?: number
  onChange: (value: number) => void
}) {
  return (
    <div className="effect-param">
      <div className="slider-row">
        <span>{label}</span>
        <NumberValue
          value={value}
          min={min}
          max={max}
          step={step}
          unit={unit}
          scale={scale}
          onChange={onChange}
        />
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}

function EffectCard({
  fx,
  open,
  selected,
  onSelect,
  onToggleOpen,
  dragging,
  dropSide,
  onDragStart,
  onDragOverCard,
  onDrop,
  onDragEnd,
}: {
  fx: EffectInstance
  open: boolean
  selected: boolean
  onSelect: (e: React.MouseEvent) => void
  onToggleOpen: () => void
  dragging: boolean
  dropSide: 'before' | 'after' | null
  onDragStart: () => void
  onDragOverCard: (before: boolean) => void
  onDrop: () => void
  onDragEnd: () => void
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
        onDragStart()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const rect = e.currentTarget.getBoundingClientRect()
        onDragOverCard(e.clientY < rect.top + rect.height / 2)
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
      {/* Clic en la cabecera: selecciona (⇧ rango, ⌘ suelto). Los botones de
          dentro hacen además lo suyo; los deslizadores del cuerpo no
          seleccionan. */}
      <div className="effect-head" onClick={onSelect}>
        <span
          className="grip"
          title={t('Arrastrar para reordenar (con varios seleccionados, mueve el bloque)')}
          onPointerDown={() => setArmed(true)}
          onPointerUp={() => setArmed(false)}
        >
          ⠿
        </span>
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

/** Where the bipolar slider's fill runs from and to: from zero to the value. */
function rellenoBipolar(valor: number, tope: number): React.CSSProperties {
  const pos = 50 + (Math.max(-tope, Math.min(tope, valor)) / tope) * 50
  return {
    ['--desde' as string]: `${Math.min(50, pos)}%`,
    ['--hasta' as string]: `${Math.max(50, pos)}%`,
  }
}

/**
 * How the layer's depth map is coming along, on the effects that use it. The
 * first time the model is downloaded (~50 MB): without saying so, the effect
 * would look broken for that while.
 */
function DepthHint() {
  const capa = useStore(selectedLayer)
  const esCapa = capa?.kind === 'layer'
  const url = esCapa && capa.mediaType === 'image' ? capa.imageUrl : null
  const video = esCapa && capa.mediaType === 'video' ? capa.id : null
  const estado = useSyncExternalStore(subscribeDepth, () =>
    url ? depthStatus(url) : video ? videoDepthStatus(video) : null,
  )
  const texto =
    !url && !video
      ? t('Solo funciona en capas de foto o de vídeo (la cámara en directo todavía no).')
      : estado === 'ready'
        ? null
        : estado === 'error'
          ? t('No se pudo calcular la profundidad de {0}.', url ? 'esta foto' : 'este vídeo')
          : t('Calculando la profundidad… La primera vez se descarga el modelo (~50 MB).')
  return texto ? <p className="hint no-margin warn-hint">{texto}</p> : null
}

/**
 * A control's keyframe diamond, with ‹ › to jump between them.
 *
 * ◇ off: the control is not animated; pressing it puts the first keyframe at
 * the current value. ◇ on: it is animated but there is no keyframe at the
 * playhead; pressing it puts one. ◆: there is a keyframe here; pressing it
 * removes it (and if it was the last, the control stays fixed at that value).
 */
const CURVAS: { value: Keyframe['ease']; label: string; hint: string }[] = [
  { value: 'linear', label: '╱', hint: t('Recta hasta el siguiente') },
  { value: 'smooth', label: '∿', hint: t('Suave: sale y llega despacio') },
  { value: 'hold', label: '⊓', hint: t('Se queda hasta el siguiente (corte seco)') },
]

function KeyButtons({
  state,
  cabeza,
  onToggle,
  target,
  rango,
}: {
  state: ParamState
  cabeza: number
  onToggle: () => void
  target?: ParamTarget
  /** The control's range, to rescale a curve copied from another one. */
  rango?: { min: number; max: number }
}) {
  const setKeyEase = useStore((s) => s.setKeyEase)
  const setParamKeys = useStore((s) => s.setParamKeys)
  const nodo = useStore(selectedLayer)
  const copiado = useSyncExternalStore(portapapeles.suscribir, portapapeles.get)
  if (state.kind !== 'number') return null
  const keys = state.keys ?? []
  const animado = keys.length > 0
  const aqui = animado && keyIndexAt(keys, cabeza) >= 0
  const saltar = (t: number) => {
    audioEngine.seek(t)
    if (!useStore.getState().isPlaying) void engineRef.current?.previewAt(t)
  }
  const clave = aqui ? keys[keyIndexAt(keys, cabeza)] : null
  const antes = animado ? neighbourKey(keys, cabeza, -1) : null
  const despues = animado ? neighbourKey(keys, cabeza, 1) : null
  return (
    <span className="key-buttons">
      {animado && (
        <button
          className="key-btn nav"
          disabled={!antes}
          onClick={() => antes && saltar(antes.t)}
          title={t('Keyframe anterior')}
          aria-label={t('Keyframe anterior')}
        >
          ‹
        </button>
      )}
      <button
        className={`key-btn${aqui ? ' aqui' : animado ? ' animado' : ''}`}
        onClick={onToggle}
        title={
          aqui
            ? t('Quitar el keyframe de aquí')
            : animado
              ? t('Poner un keyframe en la cabeza (o mueve el mando: se graba solo)')
              : t('Animar: pone un keyframe en la cabeza con el valor de ahora')
        }
        aria-label={aqui ? t('Quitar keyframe') : t('Poner keyframe')}
      >
        {aqui ? '◆' : '◇'}
      </button>
      {/* La curva hacia el SIGUIENTE keyframe: solo tiene sentido sobre uno. */}
      {clave && target && (
        <select
          className="key-ease"
          value={clave.ease}
          onChange={(e) => setKeyEase(target, e.target.value as Keyframe['ease'])}
          title={CURVAS.find((c) => c.value === clave.ease)?.hint}
          aria-label={t('Curva hasta el siguiente keyframe')}
        >
          {CURVAS.map((c) => (
            <option key={c.value} value={c.value} title={c.hint}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      {animado && (
        <button
          className="key-btn nav"
          disabled={!despues}
          onClick={() => despues && saltar(despues.t)}
          title={t('Keyframe siguiente')}
          aria-label={t('Keyframe siguiente')}
        >
          ›
        </button>
      )}
      {/* Copiar y pegar la animación de un mando (2026-09-27). Pegar
          reescala la curva al rango de ESTE mando: se copia la forma, no los
          números. */}
      {animado && target && nodo && (
        <button
          className="key-btn nav"
          onClick={() => {
            const curva = copiarMando(nodo, target)
            if (curva) portapapeles.set({ tipo: 'mando', curva })
          }}
          title={t('Copiar la animación de este mando')}
          aria-label={t('Copiar animación')}
        >
          <Icon name="copy" size={12} />
        </button>
      )}
      {copiado?.tipo === 'mando' && target && rango && (
        <button
          className="key-btn nav"
          onClick={() => setParamKeys(target, reescalar(copiado.curva, rango.min, rango.max))}
          title={t('Pegar aquí la animación de «{0}» (sustituye la que tenga)', copiado.curva.etiqueta)}
          aria-label={t('Pegar animación')}
        >
          <Icon name="clipboard" size={12} />
        </button>
      )}
    </span>
  )
}

/**
 * The effect's randomizer: each numeric control draws its own value each cycle,
 * on top of whatever it already does with the sound or with its LFO.
 *
 * It goes at the bottom of the card, folded into a single line while off: it is
 * a layer above the controls, not one more among them.
 */
function RandomControls({
  random,
  onChange,
}: {
  random: EffectRandom | null
  onChange: (r: EffectRandom | null) => void
}) {
  return (
    <div className="param-block random-block">
      <label className="check-row">
        <input
          type="checkbox"
          checked={random !== null}
          onChange={(e) => onChange(e.target.checked ? DEFAULT_EFFECT_RANDOM() : null)}
        />
        <span>{t('🎲 Aleatorio al compás')}</span>
      </label>
      {random && (
        <div className="effect-param">
          <div className="slider-row">
            <span className="audio-label">{t('Cada')}</span>
            <select
              className="source-select"
              value={random.division}
              onChange={(e) => onChange({ ...random, division: Number(e.target.value) })}
            >
              {RANDOM_DIVISIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <div className="slider-row">
            <span className="audio-label">{t('Cuánto')}</span>
            <NumberValue
              value={random.amount}
              min={0}
              max={100}
              step={1}
              unit="%"
              onChange={(v) => onChange({ ...random, amount: v })}
            />
          </div>
          <input
            type="range"
            className="audio-slider"
            min={0}
            max={100}
            step={1}
            value={random.amount}
            onChange={(e) => onChange({ ...random, amount: Number(e.target.value) })}
          />
          <label className="check-row">
            <input
              type="checkbox"
              checked={random.smooth}
              onChange={(e) => onChange({ ...random, smooth: e.target.checked })}
            />
            <span>{t('Deslizar en vez de saltar')}</span>
          </label>
        </div>
      )}
    </div>
  )
}

/**
 * ONE param's controls: static value, how much the audio affects it, with which
 * equaliser band and with which response.
 *
 * This used to be the card's whole body, because an effect was one param. Now it
 * repeats as many times as the effect has controls, and each repetition is
 * genuinely independent: its own envelope, its own meter and its own
 * oscilloscope.
 */
/**
 * A colour ramp's editor: the strip with the gradient and one row per stop.
 *
 * The strip is painted with the SAME `linear-gradient` the stops describe, so
 * what you see here is what the shader is going to interpolate — not an
 * approximation drawn separately that could drift out of sync.
 *
 * The stops are always stored sorted (`normalizeStops`), so dragging one past
 * another swaps them instead of breaking the interpolator. That is why a row is
 * identified by its POSITION in the list and not by an id: there is none to
 * keep.
 */
function RampControl({
  label,
  stops,
  onChange,
}: {
  label: string
  stops: RampStop[]
  onChange?: (stops: RampStop[]) => void
}) {
  const css = stops.map((s) => `${packedToHex(s.color)} ${(s.at * 100).toFixed(1)}%`).join(', ')
  const escribir = (fn: (copia: RampStop[]) => RampStop[]) =>
    onChange?.(normalizeStops(fn(stops.map((s) => ({ ...s })))))

  return (
    <div className="effect-param ramp-param">
      <div className="slider-row">
        <span>{label}</span>
        <button
          className="ramp-add"
          title={t('Añadir una parada en el hueco más ancho')}
          onClick={() =>
            escribir((copia) => {
              // In the WIDEST gap, not at the end: that is where a stop is
              // really needed, and it keeps two from landing in the same place
              // (two stops at the same position leave a hard jump and one of the
              // two stops being touchable).
              let mejor = 0
              for (let i = 1; i < copia.length; i++) {
                if (copia[i].at - copia[i - 1].at > copia[mejor + 1].at - copia[mejor].at) {
                  mejor = i - 1
                }
              }
              const a = copia[mejor]
              const b = copia[mejor + 1]
              return [...copia, { at: (a.at + b.at) / 2, color: mezclar(a.color, b.color) }]
            })
          }
        >
          {t('+ parada')}
        </button>
      </div>

      <div className="ramp-preview" style={{ background: `linear-gradient(90deg, ${css})` }} />

      {stops.map((s, i) => (
        <div className="ramp-stop" key={i}>
          <input
            type="color"
            className="color-well"
            value={packedToHex(s.color)}
            onChange={(e) =>
              escribir((copia) => {
                copia[i].color = hexToPacked(e.target.value)
                return copia
              })
            }
          />
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={s.at * 100}
            onChange={(e) =>
              escribir((copia) => {
                copia[i].at = Number(e.target.value) / 100
                return copia
              })
            }
          />
          <button
            className="icon-btn small"
            // With fewer than two there is nothing to interpolate between. The
            // button is disabled rather than hidden so the row does not jump
            // when a third is added.
            disabled={stops.length <= 2}
            title={
              stops.length <= 2
                ? t('Una rampa necesita al menos dos paradas')
                : t('Quitar esta parada')
            }
            onClick={() => escribir((copia) => copia.filter((_, j) => j !== i))}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}

/** The midpoint of two packed colours, channel by channel. */
function mezclar(a: number, b: number): number {
  const canal = (desp: number) =>
    Math.round((((a >> desp) & 0xff) + ((b >> desp) & 0xff)) / 2)
  return (canal(16) << 16) | (canal(8) << 8) | canal(0)
}

function ParamControls({
  effectId,
  def,
  state,
  showName,
  onBase,
  onAmount,
  onBand,
  onShape,
  onSource,
  onRamp,
  onText,
  onToggleKey,
  keyTarget,
}: {
  /** The signal's owner: the effect's id, or `tr:<node>` for the placement. */
  effectId: string
  def: ParamDef
  state: ParamState
  showName: boolean
  // The handlers come from outside so these same controls serve an effect
  // control just as well as a placement channel.
  onBase: (value: number) => void
  onAmount: (value: number) => void
  onBand: (band: Band, coalesce: boolean) => void
  onShape: (patch: Partial<Shape>, coalesce?: boolean) => void
  onSource: (source: ModSource) => void
  /** Only an EFFECT's controls can be non-numeric; the placement's cannot. */
  onRamp?: (stops: RampStop[]) => void
  onText?: (value: string) => void
  /** Puts or removes a keyframe at the playhead. Without it, the control is not animated. */
  onToggleKey?: () => void
  /** Which control it is, for changing its keyframe's curve. */
  keyTarget?: ParamTarget
}) {
  const [showShape, setShowShape] = useState(false)
  const lfos = useStore((s) => s.lfos)
  // An animated control shows its value AT THE PLAYHEAD, which moves during
  // playback: it is followed on the central clock, and only on the animated ones
  // (the rest do not change by themselves and have no reason to repaint every
  // frame).
  const animado = state.kind === 'number' && !!state.keys?.length
  const [cabeza, setCabeza] = useState(0)
  useTick(() => {
    if (!animado) return
    const t = audioEngine.currentTime
    if (Math.abs(t - cabeza) > 1 / 60) setCabeza(t)
  })

  /*
    The controls that are NOT numbers leave through here, first of all, and with
    no modulation block. By returning them right away, everything below works on
    a numeric control without having to check: TypeScript narrows the union by
    itself.

    That they are not modulated is the same decision taken with colour in Phase
    1: whatever is audio-reactive about a gradient — how much is mixed in, where
    it starts — are NUMERIC controls next to this one, and those are already
    modulated.
  */
  if (state.kind === 'ramp') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <RampControl label={def.label} stops={state.stops} onChange={onRamp} />
      </div>
    )
  }
  // A font is stored as text (its id), but it is chosen with the same picker as
  // a text layer's, not by typing the id.
  if (state.kind === 'text' && def.control === 'font') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <FontPicker fontId={state.value} onChoose={(id) => onText?.(id)} />
        </div>
      </div>
    )
  }
  // A list of SVGs is stored as text (JSON), but it is imported from files and
  // shown as thumbnails, not typed.
  if (state.kind === 'text' && def.control === 'svgs') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <SvgStampControl label={def.label} value={state.value} onChange={(v) => onText?.(v)} />
        </div>
      </div>
    )
  }
  if (state.kind === 'text') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          {/*
            A MULTI-line text control (a written layer's body) and a
            single-line one (the character a ball stamps) are the same data but
            not the same act of editing: in the second, pressing Enter must
            insert nothing. Hence the area in one case and the field in the
            other.
          */}
          {def.multiline ? (
            <>
              <span className="param-name">{def.label}</span>
              <textarea
                className="text-param text-area-param"
                rows={3}
                value={state.value}
                onChange={(e) => onText?.(e.target.value)}
              />
            </>
          ) : (
            <div className="slider-row">
              <span>{def.label}</span>
              <input
                className="text-param"
                type="text"
                value={state.value}
                onChange={(e) => onText?.(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>
    )
  }

  const { mod } = state
  // Each control publishes its signal under the effect+param key.
  const key = signalKey(effectId, def.key)

  /*
    A DISCRETE choice is painted as a list, not as a three-position slider: on a
    slider you have to guess which is which, and the stored value (an index)
    means nothing on sight. With no audio block, for the same reason as the
    colour — jumping between unrelated cases in time with the kick is not a
    control, it is a bug.
  */
  if (def.control === 'options') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <div className="slider-row">
            <span>{def.label}</span>
            <select
              className="source-select"
              value={String(Math.round(state.base))}
              onChange={(e) => onBase(Number(e.target.value))}
            >
              {(def.options ?? []).map((label, i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    )
  }

  // A colour control is painted with a colour well and WITHOUT the audio block:
  // the value is still a number (0xRRGGBB), but interpolating a colour with a
  // band's energy has not been decided (see the roadmap's gradient map) and
  // doing it out of inertia would be worse than not offering it.
  if (def.control === 'color') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <div className="slider-row">
            <span>{def.label}</span>
            <input
              type="color"
              className="color-well"
              value={packedToHex(state.base)}
              onChange={(e) => onBase(hexToPacked(e.target.value))}
            />
          </div>
        </div>
      </div>
    )
  }

  const valor = animado ? baseAt(state, cabeza) : state.base

  return (
    // `showName` only separates one control from the next visually: the name is
    // already given by the slider's row, and repeating it above was noise.
    <div className={showName ? 'param-block' : undefined}>
      <div className="effect-param">
        <div className="slider-row">
          <span className="param-label">
            <span>{def.label}</span>
            {onToggleKey && (
              <KeyButtons
                state={state}
                cabeza={cabeza}
                onToggle={onToggleKey}
                target={keyTarget}
                rango={def}
              />
            )}
          </span>
          <NumberValue
            value={valor}
            min={def.min}
            max={def.max}
            step={def.step}
            onChange={onBase}
          />
        </div>
        <input
          type="range"
          min={def.min}
          max={def.max}
          step={def.step}
          value={valor}
          onChange={(e) => onBase(Number(e.target.value))}
        />
      </div>

      {/* Qué mueve este mando. Es un selector y no dos bloques a la vez a
          propósito: el documento guarda SOLO la fuente activa, así que ofrecer
          las dos configuradas mentiría sobre lo que se está guardando. */}
      <div className="effect-param">
        <div className="slider-row">
          <span className="audio-label">{t('Lo mueve')}</span>
          <select
            className="source-select"
            value={valorDeFuente(mod)}
            onChange={(e) => onSource(fuenteDeValor(e.target.value))}
          >
            <option value="audio">{t('Sonido · toda la mezcla')}</option>
            {/* Un instrumento de la canción (2026-09-26). La primera vez que
                alguien elige uno se separa el tema; la banda sigue valiendo
                encima: «batería, 40-120 Hz» es el bombo solo. */}
            <optgroup label={t('Un instrumento')}>
              {AUDIO_STEMS.map((st) => (
                <option key={st} value={`audio:${st}`}>
                  {STEM_LABEL[st]}
                </option>
              ))}
            </optgroup>
            {lfos.map((l) => (
              <option key={l.id} value={`lfo:${l.id}`}>
                {l.name}
              </option>
            ))}
            {/* Enganchado a un LFO borrado: se muestra tal cual para poder
                reasignarlo, en vez de saltar solo a "Sonido" y hacer creer que
                el mando sigue configurado como estaba. */}
            {mod.kind === 'lfo' && !lfos.some((l) => l.id === mod.lfoId) && (
              <option value={`lfo:${mod.lfoId}`}>{t('LFO borrado')}</option>
            )}
          </select>
        </div>

        {/* En los dos sentidos (Hugo, 2026-09-18): en positivo el golpe SUBE el
            mando, en negativo lo BAJA. Con la señal del sonido en 0..1, sin el
            lado negativo no había forma de que un bombo encogiera o apagara
            algo. El cero queda en el centro: quieto. */}
        <div className="slider-row">
          <span className="audio-label">{t('Sensibilidad')}</span>
          <NumberValue
            value={mod.amount}
            min={-def.amountMax}
            max={def.amountMax}
            step={1}
            unit="%"
            onChange={onAmount}
          />
        </div>
        <input
          type="range"
          className="audio-slider bipolar"
          min={-def.amountMax}
          max={def.amountMax}
          step={1}
          value={mod.amount}
          style={rellenoBipolar(mod.amount, def.amountMax)}
          onChange={(e) => onAmount(Number(e.target.value))}
          onDoubleClick={() => onAmount(0)}
          title={t('Doble clic: sin modulación (0 %)')}
        />
        <Meter id={key} />
      </div>

      {mod.kind === 'lfo' ? (
        <LfoSummary lfoId={mod.lfoId} />
      ) : (
        <AudioControls
          mod={mod}
          signalKey={key}
          showShape={showShape}
          onToggleShape={() => setShowShape((v) => !v)}
          onBand={onBand}
          onShape={onShape}
        />
      )}
    </div>
  )
}

/**
 * A summary of the LFO a control is hooked to.
 *
 * Its settings are not edited here on purpose: the LFO is SHARED, and touching
 * its speed from an effect's card would silently move everything else hanging
 * from it. It says what it points at and sends you to the Tempo panel.
 */
function LfoSummary({ lfoId }: { lfoId: string }) {
  const lfo = useStore((s) => s.lfos.find((l) => l.id === lfoId))
  if (!lfo) {
    return (
      <p className="hint no-margin">
        {t('Este mando apunta a un LFO que ya no existe, así que ahora mismo está quieto. Elige otro arriba.')}
      </p>
    )
  }
  const velocidad = lfo.sync
    ? (DIVISIONS.find((d) => Math.abs(d.value - lfo.division) < 1e-6)?.label ??
      `${lfo.division} compases`)
    : `${lfo.hz} Hz (libre)`
  return (
    <p className="hint no-margin">
      {t('Va con')} <strong>{lfo.name}</strong>: {WAVE_LABELS[lfo.wave]} · {velocidad}
      {lfo.bipolar ? t(' · a los dos lados') : ''}{t('. Se ajusta en «Ritmo», y afecta a todo lo que cuelgue de él.')}
    </p>
  )
}

/** Equaliser band and response: they only make sense with the Sound source. */
function AudioControls({
  mod,
  signalKey: key,
  showShape,
  onToggleShape,
  onBand,
  onShape,
}: {
  mod: AudioModulation
  signalKey: string
  showShape: boolean
  onToggleShape: () => void
  onBand: (band: Band, coalesce: boolean) => void
  onShape: (patch: Partial<Shape>, coalesce?: boolean) => void
}) {
  const { shape } = mod
  return (
    <>
      {mod.stem && <StemHint stem={mod.stem} />}
      <label className="field-label">{t('Ecualizador ·')} {fmtBand(mod.band)}</label>
      <Spectrum
        band={mod.band}
        onChange={(b, c) => onBand(b, c)}
      />

      <button className="shape-toggle" onClick={onToggleShape}>
        <span className="chev">{showShape ? '▾' : '▸'}</span>
        {t('Respuesta al audio')}
      </button>

      {showShape && (
        <div className="shape-controls">
          {/* Sin ver la señal, estos cinco mandos son adivinar. */}
          <ResponseScope id={key} shape={shape} />

          <div className="mode-selector">
            {(
              [
                ['follow', 'Sigue', t('El efecto sigue el volumen de su banda: ondula')],
                ['trigger', 'Golpe', t('Salta a tope en cada golpe y cae: pega')],
              ] as [ShapeMode, string, string][]
            ).map(([id, label, help]) => (
              <button
                key={id}
                className={`mode-btn ${shape.mode === id ? 'active' : ''}`}
                onClick={() => onShape({ mode: id })}
                title={help}
              >
                {label}
              </button>
            ))}
          </div>

          <ShapeSlider
            label={t('Ganancia')}
            unit="×"
            min={0.5}
            max={20}
            step={0.1}
            value={shape.gain}
            onChange={(gain) => onShape({ gain }, true)}
          />
          {shape.mode === 'follow' && (
            <ShapeSlider
              label={t('Ataque')}
              unit="ms"
              min={0}
              max={500}
              step={5}
              value={shape.attack}
              onChange={(attack) => onShape({ attack }, true)}
            />
          )}
          <ShapeSlider
            label={t('Caída')}
            unit="ms"
            min={20}
            max={2000}
            step={10}
            value={shape.release}
            onChange={(release) => onShape({ release }, true)}
          />
          <ShapeSlider
            label={t('Curva')}
            unit=""
            min={0.25}
            max={4}
            step={0.05}
            value={shape.curve}
            onChange={(curve) => onShape({ curve }, true)}
          />
          <ShapeSlider
            label={shape.mode === 'trigger' ? t('Golpe mínimo') : t('Umbral')}
            unit="%"
            min={0}
            max={0.9}
            step={0.01}
            value={shape.threshold}
            scale={100}
            onChange={(threshold) => onShape({ threshold }, true)}
          />
          <p className="hint no-margin">
            {shape.mode === 'trigger'
              ? t('Dispara cuando la energía SALTA por encima de su media reciente. "Golpe mínimo" es lo brusco que tiene que ser el salto; "Caída", cuánto tarda en bajar.')
              : t('Sube la ganancia hasta que la línea morada llegue arriba en los picos. Ataque corto y caída larga = golpe seco con estela. Curva por encima de 1 apaga lo flojo.')}
          </p>
        </div>
      )}
    </>
  )
}
