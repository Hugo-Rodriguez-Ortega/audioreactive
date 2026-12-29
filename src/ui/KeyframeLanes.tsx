import { t } from '../i18n'
import { memo, useRef, useState } from 'react'
import { useStore, selectedLayer, type LayerNode, type ParamTarget, type Keyframe } from '../store/useStore'
import { isGroup } from '../store/tree'
import { snapToBeat } from '../store/nodeSpan'
import { EFFECT_MAP } from '../effects/registry'
import { TRANSFORM_PARAM_MAP, TRANSFORM_PARAMS } from '../store/transform'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS } from '../text'
import { GRADIENT_PARAMS } from '../gradient'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { useTick } from './clock'
import { Icon } from './Icon'
import { copiarCapa, portapapeles } from './keyClipboard'

/**
 * The animation lanes: one row per ANIMATED control of the selected layer, with
 * its keyframes (item 9 of the plan, 2026-09-19).
 *
 * The transport's timeline shows the layer's keyframes ALL TOGETHER, which is
 * good for seeing where something happens but not for editing: if scale and
 * brightness both have one on the same bar, they are the same diamond. Here
 * each control has its own and can be dragged separately.
 *
 * Dragging moves the keyframe (snapped to the beat; with ⌥, free) and ⌘
 * DUPLICATES it, which is how a pose is repeated without setting it up again. A
 * click without dragging takes the playhead to that instant.
 */

const AGARRE = 6
let gestos = 0

interface Carril {
  clave: string
  etiqueta: string
  target: ParamTarget
  keys: Keyframe[]
}

/** The node's animated controls, named as they read in the panel. */
function carriles(node: LayerNode): Carril[] {
  const out: Carril[] = []
  const mirar = (etiqueta: string, target: ParamTarget, p: unknown) => {
    const param = p as { kind?: string; keys?: Keyframe[] } | undefined
    if (param?.kind === 'number' && param.keys?.length) {
      out.push({ clave: JSON.stringify(target), etiqueta, target, keys: param.keys })
    }
  }
  for (const { key } of TRANSFORM_PARAMS) {
    mirar(t('Colocación · {0}', TRANSFORM_PARAM_MAP[key].label), { kind: 'tr', channel: key }, node.transform[key])
  }
  for (const fx of node.effects) {
    const def = EFFECT_MAP[fx.type]
    for (const [key, p] of Object.entries(fx.params)) {
      const nombre = def?.params.find((d) => d.key === key)?.label ?? key
      const etiqueta = def?.label ?? fx.type
      // With a single control they usually read the same («Brillo · Brillo»): once is enough.
      mirar(etiqueta === nombre ? etiqueta : `${etiqueta} · ${nombre}`, { kind: 'fx', id: fx.id, key }, p)
    }
  }
  if (!isGroup(node)) {
    if (node.shape) {
      const def = SHAPE_MAP[node.shape.kind]
      for (const [key, p] of Object.entries(node.shape.params)) {
        const nombre = def?.params.find((d) => d.key === key)?.label ?? key
        mirar(`${def?.label ?? t('Forma')} · ${nombre}`, { kind: 'sh', key }, p)
      }
    }
    if (node.text) {
      for (const [key, p] of Object.entries(node.text.params)) {
        const nombre = TEXT_PARAMS.find((d) => d.key === key)?.label ?? key
        mirar(`${t('Texto')} · ${nombre}`, { kind: 'tx', key }, p)
      }
    }
    if (node.gradient) {
      for (const [key, p] of Object.entries(node.gradient.params)) {
        const nombre = GRADIENT_PARAMS.find((d) => d.key === key)?.label ?? key
        mirar(`${t('Degradado')} · ${nombre}`, { kind: 'gr', key }, p)
      }
    }
  }
  return out
}

const percent = (t: number, duration: number) => Math.max(0, Math.min(100, (t / duration) * 100))

/** Memoized: the lanes repaint with the playhead and with every slider, the diamonds do not. */
const LaneKeys = memo(function LaneKeys({ keys, duration }: { keys: Keyframe[]; duration: number }) {
  return keys.map((k) => (
    <div
      key={k.t}
      className={`lane-key${k.ease === 'hold' ? ' hold' : k.ease === 'smooth' ? ' smooth' : ''}`}
      style={{ left: `${percent(k.t, duration)}%` }}
      title={`${k.t.toFixed(2)} s · ${k.v.toFixed(2)}`}
    />
  ))
})

export function KeyframeLanes() {
  const nodo = useStore(selectedLayer)
  const duration = useStore((s) => s.duration)
  const tempo = useStore((s) => s.tempo)
  const moveParamKey = useStore((s) => s.moveParamKey)
  const [abierto, setAbierto] = useState(true)
  const [cabeza, setCabeza] = useState(0)
  const gesto = useRef<{
    t: number
    x0: number
    movido: boolean
    /** The copy is made: from there on the copy MOVES, no more are made. */
    duplicado: boolean
    clave: string
    target: ParamTarget
  } | null>(null)

  useTick(() => {
    const t = audioEngine.currentTime
    if (Math.abs(t - cabeza) > 1 / 60) setCabeza(t)
  })

  const filas = nodo ? carriles(nodo) : []
  if (!nodo || filas.length === 0 || !(duration > 0)) return null

  const pct = (t: number) => percent(t, duration)

  const saltar = (t: number) => {
    audioEngine.seek(t)
    if (!useStore.getState().isPlaying) void engineRef.current?.previewAt(t)
  }

  const onDown = (e: React.PointerEvent<HTMLDivElement>, fila: Carril) => {
    const caja = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - caja.left
    const cerca = fila.keys.find((k) => Math.abs((k.t / duration) * caja.width - x) <= AGARRE)
    if (!cerca) return
    e.currentTarget.setPointerCapture(e.pointerId)
    gesto.current = {
      t: cerca.t,
      x0: e.clientX,
      movido: false,
      duplicado: false,
      clave: `carril:${++gestos}`,
      target: fila.target,
    }
  }

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesto.current
    if (!g) return
    // It is not a drag until it really moves: a still click means «go here».
    if (!g.movido && Math.abs(e.clientX - g.x0) < 3) return
    const caja = e.currentTarget.getBoundingClientRect()
    const bruto = Math.max(0, Math.min(duration, ((e.clientX - caja.left) / caja.width) * duration))
    const destino = e.altKey ? bruto : snapToBeat(bruto, tempo.bpm, tempo.offset)
    if (Math.abs(destino - g.t) < 1e-6) return
    // ⌘ duplicates instead of moving: repeating a pose without setting it up
    // again. It duplicates ONCE and from there the copy is dragged; otherwise
    // every intermediate position of the gesture would leave a keyframe behind.
    const duplicar = (e.metaKey || e.ctrlKey) && !g.duplicado
    moveParamKey(g.target, g.t, Math.max(0, Math.min(duration, destino)), duplicar, g.clave)
    if (duplicar) g.duplicado = true
    g.t = destino
    g.movido = true
  }

  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesto.current
    if (g && !g.movido) saltar(g.t)
    gesto.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  return (
    <section className={`keyframe-lanes${abierto ? '' : ' plegado'}`}>
      <div className="lanes-head">
        <button className="effect-name-btn" onClick={() => setAbierto((v) => !v)}>
          <span className="chev">{abierto ? '▾' : '▸'}</span>
          {t('Animación ·')} {nodo.name}
        </button>
        <span className="lanes-count">
          {filas.length} {filas.length === 1 ? t('mando') : t('mandos')}
        </span>
        {/* Copiar la animación entera para pegarla en otra capa: el botón de
            pegar aparece arriba del panel de la capa que se elija. */}
        <button
          className="key-btn nav"
          onClick={() =>
            portapapeles.set({ tipo: 'capa', nombre: nodo.name, animacion: copiarCapa(nodo) })
          }
          title={t('Copiar toda la animación de esta capa, para pegarla en otra')}
          aria-label={t('Copiar toda la animación')}
        >
          <Icon name="copy" size={12} />
        </button>
        {abierto && (
          <span className="hint no-margin lanes-help">
            {t('Arrastra un rombo para moverlo (⌥ libre, ⌘ duplica) · clic para ir a él · el icono de copiar se lleva toda la animación a otra capa')}
          </span>
        )}
      </div>

      {abierto && (
        <div className="lanes-body">
          {filas.map((fila) => (
            <div className="lane" key={fila.clave}>
              <span className="lane-label" title={fila.etiqueta}>
                {fila.etiqueta}
              </span>
              <div
                className="lane-track"
                onPointerDown={(e) => onDown(e, fila)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              >
                <div className="lane-rail" />
                <div className="lane-playhead" style={{ left: `${pct(cabeza)}%` }} />
                <LaneKeys keys={fila.keys} duration={duration} />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
