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
import { effectLevels, shapeOwner, signalKey, textOwner } from '../engine/levels'
import { Spectrum } from './Spectrum'
import { ResponseScope } from './ResponseScope'
import { PresetsBar } from './PresetsBar'
import { NumberValue } from './NumberValue'
import { ClipSection } from './ClipSection'
import { EffectPicker } from './EffectPicker'
import { SpanSection } from './SpanSection'
import { DepthSection } from './DepthSection'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS } from '../text'
import { FontPicker } from './FontPicker'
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
 * Un mando de color se guarda como número (`0xRRGGBB`) pero `<input
 * type="color">` habla en `#rrggbb`. Aquí se traduce, y solo aquí: el resto de
 * la aplicación no se entera de que ese número es un color.
 */
const packedToHex = (packed: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(packed))).toString(16).padStart(6, '0')}`
const hexToPacked = (hex: string) => parseInt(hex.slice(1), 16) || 0

/**
 * Medidor en vivo de la señal ya moldeada del efecto.
 *
 * Toca el DOM desde su propio rAF en vez de pasar por el estado de React: son
 * 60 actualizaciones por segundo y por efecto, y repintar el panel a ese ritmo
 * no lo aguanta nadie.
 */
function Meter({ id }: { id: string }) {
  const fill = useRef<HTMLDivElement>(null)

  // Por el reloj central: con muchas tarjetas abiertas, un bucle propio por
  // medidor eran decenas compitiendo (ver `ui/clock.ts`).
  useTick(() => {
    const level = effectLevels.get(id) ?? 0
    // En valor absoluto: un LFO bipolar publica señales NEGATIVAS (el mando
    // baja por debajo de su base), y sin esto la barra se quedaría clavada a
    // cero media onda, como si el oscilador estuviera parado.
    if (fill.current) fill.current.style.width = `${Math.min(Math.abs(level), 1) * 100}%`
  })

  return (
    <div className="meter" title="Señal que está entrando ahora mismo">
      <div className="meter-fill" ref={fill} />
    </div>
  )
}

/**
 * «Todos los mandos de esta tarjeta, a la misma fuente».
 *
 * Es un ATAJO, no otro sitio donde viva el dato: escribe la fuente en cada
 * mando y desaparece. La granularidad de verdad sigue siendo el mando —que es
 * lo que permite que el desplazamiento de un glitch siga al bombo mientras sus
 * cortes van al compás—, pero enganchar una tarjeta entera de seis mandos
 * uno a uno es un peaje que no aporta nada.
 *
 * Vuelve a «—» tras cada uso a propósito: no representa un estado (los mandos
 * pueden tener fuentes distintas), sino una acción.
 */
function BulkSource({ onPick }: { onPick: (source: ModSource) => void }) {
  const lfos = useStore((s) => s.lfos)
  return (
    <div className="slider-row bulk-source">
      <span className="audio-label">Todos los mandos</span>
      <select
        className="source-select"
        value=""
        onChange={(e) => {
          const v = e.target.value
          if (!v) return
          onPick(v === 'audio' ? { kind: 'audio' } : { kind: 'lfo', lfoId: v.slice(4) })
          e.target.value = ''
        }}
      >
        <option value="">—</option>
        <option value="audio">Al sonido</option>
        {lfos.map((l) => (
          <option key={l.id} value={`lfo:${l.id}`}>
            A {l.name}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Dónde caería la tarjeta arrastrada: antes o después de la tarjeta `id`. */
interface DropTarget {
  id: string
  before: boolean
}

/**
 * Cadena de efectos (barra lateral derecha). Se pueden tener varias tarjetas
 * desplegadas a la vez (para comparar y ajustar dos efectos en paralelo); los
 * efectos nuevos aparecen arriba y se abren solos. El orden se cambia
 * arrastrando la tarjeta por su asa (⠿).
 */
export function EffectsPanel() {
  const layer = useStore(selectedLayer)
  const effects = layer?.effects ?? []
  const addEffect = useStore((s) => s.addEffect)
  const moveEffects = useStore((s) => s.moveEffects)
  const selectEffects = useStore((s) => s.selectEffects)
  const rawSelected = useStore((s) => s.selectedEffectIds)
  const lastAddedId = useStore((s) => s.lastAddedId)

  // La selección puede arrastrar ids de efectos ya borrados (deshacer, quitar):
  // se poda contra la cadena actual en el momento de usarla.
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

  /** Clic en una tarjeta: normal la selecciona, ⇧ rango, ⌘ añade/quita. */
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

  // Arrastrar una tarjeta de la selección mueve el bloque entero.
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

  // Sin capa seleccionada no hay cadena que editar: los efectos son suyos.
  if (!layer) {
    return (
      <aside className="panel panel-right">
        <h2>Cadena de efectos</h2>
        <p className="hint no-margin">
          Añade una capa en el panel izquierdo y selecciónala: cada capa lleva su
          propia cadena de efectos.
        </p>
      </aside>
    )
  }

  return (
    <aside className="panel panel-right">
      <h2>
        Cadena de efectos <span className="panel-subject">· {layer.name}</span>
      </h2>

      <PresetsBar effects={effects} />

      {layer.kind === 'layer' && layer.mediaType === 'shape' && <ShapeSection node={layer} />}
      {layer.kind === 'layer' && layer.mediaType === 'text' && <TextSection node={layer} />}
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
            «Velocidad» actúa sobre el vídeo de la capa: en{' '}
            {layer.kind === 'group'
              ? 'un grupo'
              : layer.mediaType === 'camera'
                ? 'una cámara en directo, que no se puede acelerar ni frenar,'
                : 'una imagen'}{' '}
            no hace nada.
          </p>
        )}

      {/* Zoom y giro transforman el rastro acumulado: sin rastro no hay nada
          que transformar, y el efecto parecería roto. */}
      {effects.some((e) => e.type === 'trailZoom' || e.type === 'trailSpin') &&
        !effects.some((e) => e.type === 'trail') && (
          <p className="hint no-margin warn-hint">
            El zoom y el giro de estela transforman el rastro: añade también
            «Estelas» a esta capa o no se verá nada.
          </p>
        )}

      {effects.length === 0 && (
        <p className="hint">
          Añade un efecto a esta capa. Cada uno se modula con su propio rango de
          frecuencias; pon su sensibilidad a 0 para usarlo estático.
        </p>
      )}

      {/* La dirección de la cascada no se adivina mirando la lista, y aquí es
          donde se equivoca todo el mundo: hay que decirlo. */}
      {effects.length > 1 && (
        <p className="hint no-margin chain-note">
          El de <strong>arriba se aplica el último</strong>, encima de todos los
          demás — como las capas. Un difuminado sobre un pixelado difumina el
          pixelado.
        </p>
      )}

      {selectedIds.length > 1 && (
        <p className="hint no-margin clipboard-hint">
          {selectedIds.length} efectos seleccionados · arrastra para moverlos
          juntos · ⌘C copia · ⌫ borra · Esc suelta.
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
 * Colocación del nodo: escala, rotación y posición.
 *
 * Va FUERA de la cadena de efectos, y arriba, porque es una propiedad del nodo:
 * está siempre, no hay que añadir nada para mover una capa, y su sitio no
 * depende del orden. Antes eran cuatro efectos arrastrables, lo que sugería que
 * colocarlos antes o después cambiaba algo — y no cambiaba nada, porque se
 * acumulaban de forma conmutativa.
 */
/**
 * Los mandos de una capa DIBUJADA.
 *
 * Va encima de la cadena de efectos y debajo de la colocación, que es el orden
 * en que se piensa: qué es esta capa, dónde está, y qué le hacemos encima.
 *
 * No lleva la clase `.effect-card`: no es un efecto y no se arrastra. Es la
 * misma regla que ya se anotó con el bloque «Colocación» y con las tarjetas de
 * LFO — lo que no es un efecto no lleva esa clase, solo comparte el aspecto por
 * CSS. Saltársela costó tres tests del lab la última vez.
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
            Esta capa se dibuja, no viene de un fichero. Sus mandos reaccionan al
            audio como los de cualquier efecto.
          </p>
          {def.params.map((d) => {
            const state = node.shape?.params[d.key]
            if (!state) return null
            return (
              <ParamControls
                key={d.key}
                // El motor publica las señales de la forma bajo `sh:<nodo>`,
                // separadas de las de la colocación (`tr:`) y las de los
                // efectos: un nodo tiene las tres cosas a la vez.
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
 * Los mandos de una capa de TEXTO: la fuente y todo lo demás.
 *
 * Hermana de `ShapeSection` y, como ella, sin la clase `.effect-card`: no es un
 * efecto y no se arrastra.
 *
 * La fuente va ARRIBA y separada de los mandos a propósito. No es un mando —no
 * se modula, no se copia con la capa y se comparte entre capas— sino una
 * referencia a un recurso del proyecto, igual que la imagen de una capa de foto.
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
          Texto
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
                // Las señales del texto se publican bajo `tx:<nodo>`, separadas
                // de las de la colocación (`tr:`) y las de los efectos.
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

/**
 * La cámara de una capa de cámara: cuál, en espejo o no, y cómo está.
 *
 * Sin `.effect-card`, como las secciones de forma y de texto. El estado de la
 * conexión no está en el documento (ver `engine/cameras.ts`) y se lee con su
 * propia suscripción: cambia por cosas de fuera —un permiso, un cable— y no
 * debe repintar nada más que esto.
 */
function CameraSection({ node }: { node: Layer }) {
  const setCameraDevice = useStore((s) => s.setCameraDevice)
  const setCameraMirror = useStore((s) => s.setCameraMirror)
  const estado = useSyncExternalStore(subscribeCameras, () => getCameraStatus(node.id))
  const [camaras, setCamaras] = useState<InputDevice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(true)

  // La lista se rehace al conectar o desconectar algo, y cuando cambia el
  // estado: tras dar permiso, por fin llegan los nombres.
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
    connecting: `Conectando con «${cam.label}»…`,
    on: `En directo: ${cam.label}`,
    'needs-permission': 'Cámara desconectada: el navegador necesita permiso para abrirla.',
    denied: 'El permiso de la cámara está bloqueado: candado de la barra de direcciones → Cámara → Permitir, y pulsa Activar.',
    missing: `No encuentro «${cam.label}»: elige otra cámara en la lista.`,
    'in-use': 'La cámara la está usando otra aplicación. Ciérrala allí y pulsa Activar.',
    error: 'No se ha podido abrir la cámara.',
  }
  const pideClic = estado === 'needs-permission' || estado === 'denied' || estado === 'in-use' || estado === 'error'

  return (
    <div className="node-transform">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          Cámara
        </button>
      </div>

      {open && (
        <div className="effect-body">
          <div className="slider-row">
            <span>Cámara</span>
            <select
              className="source-select"
              value={conectada ? cam.deviceId : ''}
              onChange={(e) => {
                const elegida = camaras.find((d) => d.deviceId === e.target.value)
                if (elegida) setCameraDevice(node.id, { deviceId: elegida.deviceId, label: elegida.label })
              }}
            >
              {!conectada && <option value="">{cam.label || 'Elige una cámara'}</option>}
              {camaras.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Cámara sin nombre'}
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
            <span>Espejo</span>
          </label>

          {estado && (
            <p className={`hint no-margin ${estado === 'on' || estado === 'connecting' ? '' : 'warn-hint'}`}>
              {mensaje[estado]}
            </p>
          )}
          {pideClic && (
            <button className="load-btn" onClick={() => void activar()}>
              ● Activar
            </button>
          )}
          {error && <p className="hint no-margin warn-hint">{error}</p>}

          <p className="hint no-margin">
            La cámara corre en directo: sus efectos reaccionan al audio mientras te ves. Para
            guardarlo, ⏺ Grabar en la barra de abajo.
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
          Colocación
          {movido && <span className="layer-fx">●</span>}
        </button>
        <div className="effect-actions">
          <button
            className="icon-btn small"
            onClick={resetTransform}
            disabled={!movido}
            title="Devolver al centro, a tamaño natural y sin girar"
          >
            ⟲
          </button>
        </div>
      </div>

      {open && (
        <div className="effect-body">
          <p className="hint no-margin">
            Dónde va este {node.kind === 'group' ? 'grupo' : 'capa'} en la mesa. No
            forma parte de la cadena: da igual el orden, así que no se arrastra.
          </p>
          <BulkSource onPick={setNodeSource} />
          {TRANSFORM_PARAMS.map(({ key, def }) => (
            <ParamControls
              key={key}
              // El motor publica las señales de la colocación bajo `tr:<nodo>`,
              // separadas de las de los efectos.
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

/** Deslizador compacto para los parámetros de respuesta. */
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
   * Factor entre lo que se ve y lo que se guarda. El umbral se enseña en % pero
   * por dentro va de 0 a 1.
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

  // La tarjeta solo es arrastrable mientras se pulsa el asa: si no, cualquier
  // arrastre sobre un deslizador o sobre el espectro iniciaría un drag.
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

  // Efecto que esta build no conoce: viene de un proyecto guardado con una
  // versión más nueva, o de un tipo que se retiró. NO se borra solo (sería
  // destruir el trabajo del usuario en silencio) ni se deja reventar el panel
  // entero al leer sus metadatos: se muestra inerte y con la salida a mano.
  if (!meta) {
    return (
      <div className="effect-card disabled">
        <div className="effect-head">
          <span className="layer-name">Efecto no reconocido · {fx.type}</span>
          <div className="effect-actions">
            <button
              className="icon-btn small"
              onClick={() => removeEffect(fx.id)}
              title="Quitar este efecto del montaje"
            >
              ✕
            </button>
          </div>
        </div>
        <p className="hint no-margin">
          Esta versión de la aplicación no sabe qué es «{fx.type}». Se queda
          guardado y sin aplicar por si abres el proyecto en otra versión.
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
          title="Arrastrar para reordenar (con varios seleccionados, mueve el bloque)"
          onPointerDown={() => setArmed(true)}
          onPointerUp={() => setArmed(false)}
        >
          ⠿
        </span>
        <button
          className={`toggle ${fx.enabled ? 'on' : 'off'}`}
          onClick={() => toggleEffect(fx.id)}
          aria-pressed={fx.enabled}
          title={fx.enabled ? 'Aplicado · pulsa para desactivar' : 'Desactivado · pulsa para aplicar'}
        />
        <button className="effect-name-btn" onClick={onToggleOpen}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          {meta.label}
        </button>
        <div className="effect-actions">
          <button
            className="icon-btn small"
            onClick={() => removeEffect(fx.id)}
            title="Quitar"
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

/** De dónde a dónde va el relleno del deslizador bipolar: del cero al valor. */
function rellenoBipolar(valor: number, tope: number): React.CSSProperties {
  const pos = 50 + (Math.max(-tope, Math.min(tope, valor)) / tope) * 50
  return {
    ['--desde' as string]: `${Math.min(50, pos)}%`,
    ['--hasta' as string]: `${Math.max(50, pos)}%`,
  }
}

/**
 * Cómo va el mapa de profundidad de la capa, en los efectos que lo usan. La
 * primera vez se descarga el modelo (~50 MB): sin decirlo, el efecto parecería
 * roto durante ese rato.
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
      ? 'Solo funciona en capas de foto o de vídeo (la cámara en directo todavía no).'
      : estado === 'ready'
        ? null
        : estado === 'error'
          ? `No se pudo calcular la profundidad de ${url ? 'esta foto' : 'este vídeo'}.`
          : 'Calculando la profundidad… La primera vez se descarga el modelo (~50 MB).'
  return texto ? <p className="hint no-margin warn-hint">{texto}</p> : null
}

/**
 * El rombo de los keyframes de un mando, con ‹ › para saltar entre ellos.
 *
 * ◇ apagado: el mando no está animado; pulsarlo pone el primer keyframe con el
 * valor de ahora. ◇ encendido: está animado pero no hay keyframe en la cabeza;
 * pulsarlo pone uno. ◆: hay keyframe aquí; pulsarlo lo quita (y si era el
 * último, el mando se queda fijo en ese valor).
 */
const CURVAS: { value: Keyframe['ease']; label: string; hint: string }[] = [
  { value: 'linear', label: '╱', hint: 'Recta hasta el siguiente' },
  { value: 'smooth', label: '∿', hint: 'Suave: sale y llega despacio' },
  { value: 'hold', label: '⊓', hint: 'Se queda hasta el siguiente (corte seco)' },
]

function KeyButtons({
  state,
  cabeza,
  onToggle,
  target,
}: {
  state: ParamState
  cabeza: number
  onToggle: () => void
  target?: ParamTarget
}) {
  const setKeyEase = useStore((s) => s.setKeyEase)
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
          title="Keyframe anterior"
          aria-label="Keyframe anterior"
        >
          ‹
        </button>
      )}
      <button
        className={`key-btn${aqui ? ' aqui' : animado ? ' animado' : ''}`}
        onClick={onToggle}
        title={
          aqui
            ? 'Quitar el keyframe de aquí'
            : animado
              ? 'Poner un keyframe en la cabeza (o mueve el mando: se graba solo)'
              : 'Animar: pone un keyframe en la cabeza con el valor de ahora'
        }
        aria-label={aqui ? 'Quitar keyframe' : 'Poner keyframe'}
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
          aria-label="Curva hasta el siguiente keyframe"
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
          title="Keyframe siguiente"
          aria-label="Keyframe siguiente"
        >
          ›
        </button>
      )}
    </span>
  )
}

/**
 * El randomizer del efecto: cada mando numérico sortea su propio valor en cada
 * ciclo, encima de lo que ya haga con el sonido o con su LFO.
 *
 * Va al final de la tarjeta y plegado en una sola línea mientras está apagado:
 * es una capa por encima de los mandos, no uno más entre ellos.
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
        <span>🎲 Aleatorio al compás</span>
      </label>
      {random && (
        <div className="effect-param">
          <div className="slider-row">
            <span className="audio-label">Cada</span>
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
            <span className="audio-label">Cuánto</span>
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
            <span>Deslizar en vez de saltar</span>
          </label>
        </div>
      )}
    </div>
  )
}

/**
 * Los mandos de UN parámetro: valor estático, cuánto le afecta el audio, con
 * qué banda del ecualizador y con qué respuesta.
 *
 * Antes esto era el cuerpo entero de la tarjeta, porque un efecto era un
 * parámetro. Ahora se repite tantas veces como mandos tenga el efecto, y cada
 * repetición es independiente de verdad: su propia envolvente, su propio
 * medidor y su propio osciloscopio.
 */
/**
 * Editor de una rampa de color: la tira con el degradado y una fila por parada.
 *
 * La tira se pinta con el MISMO `linear-gradient` que describen las paradas, así
 * que lo que se ve aquí es lo que va a interpolar el shader — no una
 * aproximación dibujada aparte que se pueda quedar desincronizada.
 *
 * Las paradas se guardan siempre ordenadas (`normalizeStops`), así que arrastrar
 * una por encima de otra las intercambia en vez de romper el interpolador. Por
 * eso la fila se identifica por su POSICIÓN en la lista y no por un id: no hay
 * ninguno que conservar.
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
          title="Añadir una parada en el hueco más ancho"
          onClick={() =>
            escribir((copia) => {
              // En el hueco MÁS ANCHO, no al final: es donde de verdad hace
              // falta una parada, y evita que dos caigan en el mismo sitio (dos
              // paradas con la misma posición dejan un salto duro y una de las
              // dos deja de poder tocarse).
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
          + parada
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
            // Con menos de dos no hay entre qué interpolar. El botón se apaga en
            // vez de desaparecer para que la fila no baile al añadir la tercera.
            disabled={stops.length <= 2}
            title={
              stops.length <= 2
                ? 'Una rampa necesita al menos dos paradas'
                : 'Quitar esta parada'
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

/** Punto medio de dos colores empaquetados, canal a canal. */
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
  /** Dueño de la señal: el id del efecto, o `tr:<nodo>` para la colocación. */
  effectId: string
  def: ParamDef
  state: ParamState
  showName: boolean
  // Los manejadores llegan de fuera para que estos mismos controles sirvan
  // igual a un mando de efecto que a un canal de colocación.
  onBase: (value: number) => void
  onAmount: (value: number) => void
  onBand: (band: Band, coalesce: boolean) => void
  onShape: (patch: Partial<Shape>, coalesce?: boolean) => void
  onSource: (source: ModSource) => void
  /** Solo los mandos de un EFECTO pueden no ser números; la colocación no. */
  onRamp?: (stops: RampStop[]) => void
  onText?: (value: string) => void
  /** Pone o quita un keyframe en la cabeza. Sin él, el mando no se anima. */
  onToggleKey?: () => void
  /** Qué mando es, para cambiar la curva de su keyframe. */
  keyTarget?: ParamTarget
}) {
  const [showShape, setShowShape] = useState(false)
  const lfos = useStore((s) => s.lfos)
  // Un mando animado enseña su valor EN LA CABEZA, que se mueve al reproducir:
  // se sigue por el reloj central, y solo en los animados (los demás no
  // cambian solos y no tienen por qué repintarse a cada fotograma).
  const animado = state.kind === 'number' && !!state.keys?.length
  const [cabeza, setCabeza] = useState(0)
  useTick(() => {
    if (!animado) return
    const t = audioEngine.currentTime
    if (Math.abs(t - cabeza) > 1 / 60) setCabeza(t)
  })

  /*
    Los mandos que NO son números salen por aquí, antes de nada, y sin bloque de
    modulación. Al devolverlos ya, todo lo de abajo trabaja sobre un mando
    numérico sin tener que comprobarlo: TypeScript estrecha la unión solo.

    Que no se modulen es la misma decisión que se tomó con el color en la Fase
    1: lo que un degradado tiene de audio-reactivo —cuánto se mezcla, dónde
    empieza— son mandos NUMÉRICOS al lado de este, y esos ya se modulan.
  */
  if (state.kind === 'ramp') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <RampControl label={def.label} stops={state.stops} onChange={onRamp} />
      </div>
    )
  }
  // Una fuente se guarda como texto (su id), pero se elige con el mismo
  // selector que la de una capa de texto, no tecleando el id.
  if (state.kind === 'text' && def.control === 'font') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <FontPicker fontId={state.value} onChoose={(id) => onText?.(id)} />
        </div>
      </div>
    )
  }
  if (state.kind === 'text') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          {/*
            Un mando de texto de VARIAS líneas (el cuerpo de una capa escrita) y
            uno de una sola (el carácter que sella una bola) son el mismo dato
            pero no el mismo acto de editar: en el segundo, pulsar Intro no debe
            meter nada. De ahí el área en un caso y el campo en el otro.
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
  // Cada mando publica su señal bajo la clave efecto+parámetro.
  const key = signalKey(effectId, def.key)

  /*
    Una elección DISCRETA se pinta como una lista, no como un deslizador de tres
    posiciones: en un deslizador hay que adivinar cuál es cuál, y el valor
    guardado (un índice) no significa nada a la vista. Sin bloque de audio, por
    el mismo motivo que el color — saltar entre casos que no tienen nada que ver
    al ritmo del bombo no es un mando, es un fallo.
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

  // Un mando de color se pinta con un pozo de color y SIN el bloque de audio:
  // el valor sigue siendo un número (0xRRGGBB), pero interpolar un color con la
  // energía de una banda no está decidido (ver el mapa de degradado del
  // roadmap) y hacerlo por inercia sería peor que no ofrecerlo.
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
    // `showName` solo separa visualmente un mando del siguiente: el nombre ya
    // lo pone la fila del deslizador, y repetirlo arriba era ruido.
    <div className={showName ? 'param-block' : undefined}>
      <div className="effect-param">
        <div className="slider-row">
          <span className="param-label">
            <span>{def.label}</span>
            {onToggleKey && (
              <KeyButtons state={state} cabeza={cabeza} onToggle={onToggleKey} target={keyTarget} />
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
          <span className="audio-label">Lo mueve</span>
          <select
            className="source-select"
            value={mod.kind === 'lfo' ? `lfo:${mod.lfoId}` : 'audio'}
            onChange={(e) => {
              const v = e.target.value
              onSource(v === 'audio' ? { kind: 'audio' } : { kind: 'lfo', lfoId: v.slice(4) })
            }}
          >
            <option value="audio">Sonido</option>
            {lfos.map((l) => (
              <option key={l.id} value={`lfo:${l.id}`}>
                {l.name}
              </option>
            ))}
            {/* Enganchado a un LFO borrado: se muestra tal cual para poder
                reasignarlo, en vez de saltar solo a "Sonido" y hacer creer que
                el mando sigue configurado como estaba. */}
            {mod.kind === 'lfo' && !lfos.some((l) => l.id === mod.lfoId) && (
              <option value={`lfo:${mod.lfoId}`}>LFO borrado</option>
            )}
          </select>
        </div>

        {/* En los dos sentidos (Hugo, 2026-09-18): en positivo el golpe SUBE el
            mando, en negativo lo BAJA. Con la señal del sonido en 0..1, sin el
            lado negativo no había forma de que un bombo encogiera o apagara
            algo. El cero queda en el centro: quieto. */}
        <div className="slider-row">
          <span className="audio-label">Sensibilidad</span>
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
          title="Doble clic: sin modulación (0 %)"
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
 * Resumen del LFO al que está enganchado un mando.
 *
 * No se editan aquí sus ajustes a propósito: el LFO es COMPARTIDO, y tocar su
 * velocidad desde la tarjeta de un efecto movería en silencio todo lo demás que
 * cuelgue de él. Se dice a qué apunta y se manda al panel de Ritmo.
 */
function LfoSummary({ lfoId }: { lfoId: string }) {
  const lfo = useStore((s) => s.lfos.find((l) => l.id === lfoId))
  if (!lfo) {
    return (
      <p className="hint no-margin">
        Este mando apunta a un LFO que ya no existe, así que ahora mismo está
        quieto. Elige otro arriba.
      </p>
    )
  }
  const velocidad = lfo.sync
    ? (DIVISIONS.find((d) => Math.abs(d.value - lfo.division) < 1e-6)?.label ??
      `${lfo.division} compases`)
    : `${lfo.hz} Hz (libre)`
  return (
    <p className="hint no-margin">
      Va con <strong>{lfo.name}</strong>: {WAVE_LABELS[lfo.wave]} · {velocidad}
      {lfo.bipolar ? ' · a los dos lados' : ''}. Se ajusta en «Ritmo», y afecta a
      todo lo que cuelgue de él.
    </p>
  )
}

/** Banda del ecualizador y respuesta: solo tienen sentido con la fuente Sonido. */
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
      <label className="field-label">Ecualizador · {fmtBand(mod.band)}</label>
      <Spectrum
        band={mod.band}
        onChange={(b, c) => onBand(b, c)}
      />

      <button className="shape-toggle" onClick={onToggleShape}>
        <span className="chev">{showShape ? '▾' : '▸'}</span>
        Respuesta al audio
      </button>

      {showShape && (
        <div className="shape-controls">
          {/* Sin ver la señal, estos cinco mandos son adivinar. */}
          <ResponseScope id={key} shape={shape} />

          <div className="mode-selector">
            {(
              [
                ['follow', 'Sigue', 'El efecto sigue el volumen de su banda: ondula'],
                ['trigger', 'Golpe', 'Salta a tope en cada golpe y cae: pega'],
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
            label="Ganancia"
            unit="×"
            min={0.5}
            max={20}
            step={0.1}
            value={shape.gain}
            onChange={(gain) => onShape({ gain }, true)}
          />
          {shape.mode === 'follow' && (
            <ShapeSlider
              label="Ataque"
              unit="ms"
              min={0}
              max={500}
              step={5}
              value={shape.attack}
              onChange={(attack) => onShape({ attack }, true)}
            />
          )}
          <ShapeSlider
            label="Caída"
            unit="ms"
            min={20}
            max={2000}
            step={10}
            value={shape.release}
            onChange={(release) => onShape({ release }, true)}
          />
          <ShapeSlider
            label="Curva"
            unit=""
            min={0.25}
            max={4}
            step={0.05}
            value={shape.curve}
            onChange={(curve) => onShape({ curve }, true)}
          />
          <ShapeSlider
            label={shape.mode === 'trigger' ? 'Golpe mínimo' : 'Umbral'}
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
              ? 'Dispara cuando la energía SALTA por encima de su media reciente. "Golpe mínimo" es lo brusco que tiene que ser el salto; "Caída", cuánto tarda en bajar.'
              : 'Sube la ganancia hasta que la línea morada llegue arriba en los picos. Ataque corto y caída larga = golpe seco con estela. Curva por encima de 1 apaga lo flojo.'}
          </p>
        </div>
      )}
    </>
  )
}
