import { useRef, useState } from 'react'
import { useStore, selectedLayer, type LayerNode, type ParamTarget, type Keyframe } from '../store/useStore'
import { isGroup } from '../store/tree'
import { snapToBeat } from '../store/nodeSpan'
import { EFFECT_MAP } from '../effects/registry'
import { TRANSFORM_PARAM_MAP, TRANSFORM_PARAMS } from '../store/transform'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS } from '../text'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { useTick } from './clock'

/**
 * Los carriles de la animación: una fila por mando ANIMADO de la capa
 * seleccionada, con sus keyframes (punto 9 del plan, 2026-09-19).
 *
 * La línea de tiempo del transporte enseña los keyframes de la capa TODOS
 * JUNTOS, que sirve para ver dónde pasa algo pero no para editar: si la escala
 * y el brillo tienen uno en el mismo compás, son el mismo rombo. Aquí cada
 * mando tiene el suyo y se puede arrastrar por separado.
 *
 * Arrastrar mueve el keyframe (pegado al pulso; con ⌥, libre) y con ⌘ lo
 * DUPLICA, que es como se repite una pose sin volver a ajustarla. Un clic sin
 * arrastrar lleva la cabeza a ese instante.
 */

const AGARRE = 6
let gestos = 0

interface Carril {
  clave: string
  etiqueta: string
  target: ParamTarget
  keys: Keyframe[]
}

/** Los mandos animados del nodo, con su nombre tal como se lee en el panel. */
function carriles(node: LayerNode): Carril[] {
  const out: Carril[] = []
  const mirar = (etiqueta: string, target: ParamTarget, p: unknown) => {
    const param = p as { kind?: string; keys?: Keyframe[] } | undefined
    if (param?.kind === 'number' && param.keys?.length) {
      out.push({ clave: JSON.stringify(target), etiqueta, target, keys: param.keys })
    }
  }
  for (const { key } of TRANSFORM_PARAMS) {
    mirar(`Colocación · ${TRANSFORM_PARAM_MAP[key].label}`, { kind: 'tr', channel: key }, node.transform[key])
  }
  for (const fx of node.effects) {
    const def = EFFECT_MAP[fx.type]
    for (const [key, p] of Object.entries(fx.params)) {
      const nombre = def?.params.find((d) => d.key === key)?.label ?? key
      const etiqueta = def?.label ?? fx.type
      // Con un solo mando suelen llamarse igual («Brillo · Brillo»): una vez basta.
      mirar(etiqueta === nombre ? etiqueta : `${etiqueta} · ${nombre}`, { kind: 'fx', id: fx.id, key }, p)
    }
  }
  if (!isGroup(node)) {
    if (node.shape) {
      const def = SHAPE_MAP[node.shape.kind]
      for (const [key, p] of Object.entries(node.shape.params)) {
        const nombre = def?.params.find((d) => d.key === key)?.label ?? key
        mirar(`${def?.label ?? 'Forma'} · ${nombre}`, { kind: 'sh', key }, p)
      }
    }
    if (node.text) {
      for (const [key, p] of Object.entries(node.text.params)) {
        const nombre = TEXT_PARAMS.find((d) => d.key === key)?.label ?? key
        mirar(`Texto · ${nombre}`, { kind: 'tx', key }, p)
      }
    }
  }
  return out
}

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
    /** Ya se hizo la copia: a partir de ahí se MUEVE la copia, no se hacen más. */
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

  const pct = (t: number) => Math.max(0, Math.min(100, (t / duration) * 100))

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
    // Hasta que no se mueve de verdad no es arrastre: un clic quieto es «ir aquí».
    if (!g.movido && Math.abs(e.clientX - g.x0) < 3) return
    const caja = e.currentTarget.getBoundingClientRect()
    const bruto = Math.max(0, Math.min(duration, ((e.clientX - caja.left) / caja.width) * duration))
    const destino = e.altKey ? bruto : snapToBeat(bruto, tempo.bpm, tempo.offset)
    if (Math.abs(destino - g.t) < 1e-6) return
    // ⌘ duplica en vez de mover: repetir una pose sin volver a ajustarla. Se
    // duplica UNA vez y a partir de ahí se arrastra la copia; si no, cada
    // posición intermedia del gesto dejaría un keyframe por el camino.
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
          Animación · {nodo.name}
        </button>
        <span className="lanes-count">
          {filas.length} {filas.length === 1 ? 'mando' : 'mandos'}
        </span>
        {abierto && (
          <span className="hint no-margin lanes-help">
            Arrastra un rombo para moverlo (⌥ libre, ⌘ duplica) · clic para ir a él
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
                {fila.keys.map((k) => (
                  <div
                    key={k.t}
                    className={`lane-key${k.ease === 'hold' ? ' hold' : k.ease === 'smooth' ? ' smooth' : ''}`}
                    style={{ left: `${pct(k.t)}%` }}
                    title={`${k.t.toFixed(2)} s · ${k.v.toFixed(2)}`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
