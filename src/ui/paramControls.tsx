import { t } from '../i18n'
import { useState,useSyncExternalStore } from 'react'
import {
  useStore,
  selectedLayer,
  type AudioModulation,
  type Band,type EffectRandom,
  type ParamTarget,
  type Keyframe,
  DEFAULT_EFFECT_RANDOM,normalizeStops,type ModSource,
  type ParamState,
  type RampStop,
  type Shape,
  type ShapeMode
} from '../store/useStore'
import { useTick } from './clock'
import { DIVISIONS,WAVE_LABELS } from './lfoLabels'
import {
  type ParamDef
} from '../effects/registry'
import { signalKey } from '../engine/levels'
import { Spectrum } from './Spectrum'
import { ResponseScope } from './ResponseScope'
import { NumberValue } from './NumberValue'
import { StemHint } from './StemsSection'
import { copiarMando,portapapeles,reescalar } from './keyClipboard'
import { Icon } from './Icon'
import { STEM_LABEL } from '../engine/stemModels'
import { AUDIO_STEMS } from '../store/tree'
import { FontPicker } from './FontPicker'
import { LinksControl } from './LinksControl'
import { WeightsControl } from './WeightsControl'
import { SvgStampControl } from './SvgStampControl'
import { RANDOM_DIVISIONS } from '../engine/randomizer'
import { baseAt,keyIndexAt,neighbourKey } from '../store/keyframes'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { depthStatus,subscribeDepth,videoDepthStatus } from '../engine/depth'
import { ShapeSlider } from './ShapeSlider'
import { Meter } from './Meter'
import { fmtBand, packedToHex, hexToPacked, valorDeFuente, fuenteDeValor } from './paramFormat'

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
export function DepthHint() {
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
          : t('Calculando la profundidad… La primera vez tarda más: hay que cargar el modelo.')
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
export function RandomControls({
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

export function ParamControls({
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
  if (state.kind === 'text' && def.control === 'links') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <LinksControl effectId={effectId} label={def.label} value={state.value} onChange={(v) => onText?.(v)} />
        </div>
      </div>
    )
  }
  if (state.kind === 'text' && def.control === 'weights') {
    return (
      <div className={showName ? 'param-block' : undefined}>
        <div className="effect-param">
          <WeightsControl effectId={effectId} label={def.label} value={state.value} onChange={(v) => onText?.(v)} />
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
      `${lfo.division} ${t('compases')}`)
    : `${lfo.hz} Hz (${t('libre')})`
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
                ['follow', t('Sigue'), t('El efecto sigue el volumen de su banda: ondula')],
                ['trigger', t('Golpe'), t('Salta a tope en cada golpe y cae: pega')],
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
