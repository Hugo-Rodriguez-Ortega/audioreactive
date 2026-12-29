import { t } from '../i18n'
import { useEffect,useState,useSyncExternalStore } from 'react'
import {
  useStore,type LayerNode,type Layer,type RampStop
} from '../store/useStore'
import { TRANSFORM_PARAMS,isNeutralTransform } from '../store/transform'
import { gradientOwner,shapeOwner,textOwner } from '../engine/levels'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS } from '../text'
import { GRADIENT_PARAMS,GRADIENT_PRESETS } from '../gradient'
import { FontPicker } from './FontPicker'
import { activateCamera,getCameraStatus,subscribeCameras } from '../engine/cameras'
import { listDevices,onDevicesChanged,type InputDevice } from '../engine/mediaDevices'
import { explainMediaError } from '../engine/mediaErrors'
import { BulkSource } from './BulkSource'
import { ParamControls } from './paramControls'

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
export function ShapeSection({ node }: { node: Layer }) {
  const setShapeBase = useStore((s) => s.setShapeBase)
  const toggleShapeKey = useStore((s) => s.toggleShapeKey)
  const setShapeAmount = useStore((s) => s.setShapeAmount)
  const setShapeBand = useStore((s) => s.setShapeBand)
  const setShapeShape = useStore((s) => s.setShapeShape)
  const setShapeSource = useStore((s) => s.setShapeSource)
  const setShapeText = useStore((s) => s.setShapeText)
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
                onText={(v) => setShapeText(d.key, v)}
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
export function TextSection({ node }: { node: Layer }) {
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
export function GradientSection({ node }: { node: Layer }) {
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
export function CameraSection({ node }: { node: Layer }) {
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

export function TransformSection({ node }: { node: LayerNode }) {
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
