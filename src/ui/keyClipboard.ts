import { t } from '../i18n'
/**
 * Copying and pasting animation between controls and between layers
 * (2026-09-27).
 *
 * `setParamKeys` existed in the store since the keyframes landed, loose and with
 * no interface. This is the interface's half: a clipboard for the SESSION —
 * not in the document, not in the history — and the two rules that decide
 * where each copied curve lands.
 *
 * 1. **One control → any control.** The curve is copied with the range of the
 *    control it came from, and pasted RESCALED to the range of the one it goes
 *    to: copying «Escala» (0.1-5) onto «Brillo» (0-2) carries the SHAPE of the
 *    animation — where it rises, where it holds, how it eases — not numbers that
 *    would be nonsense in the other control. Onto the same kind of control it is
 *    an exact copy.
 * 2. **A whole layer → another layer.** Each animated control is matched with
 *    its equivalent: placement by channel, effects by type and by order among
 *    the same type (the second Blur with the second Blur), and shape, text and
 *    gradient by key. What has no equivalent in the target is left out and
 *    counted, so the interface can say so instead of failing in silence.
 *
 * The instants are kept as they are: the animation is glued to the song, not to
 * the layer (same rule as `setParamKeys`).
 */

import { EFFECT_MAP } from '../effects/registry'
import type { ParamDef } from '../effects/types'
import { GRADIENT_PARAMS } from '../gradient'
import { SHAPE_MAP } from '../shapes'
import { TRANSFORM_PARAM_MAP, TRANSFORM_PARAMS } from '../store/transform'
import { isGroup, type Keyframe, type LayerNode } from '../store/tree'
import type { ParamTarget } from '../store/useStore'
import { TEXT_PARAMS } from '../text'

/** A copied curve, with the range it lives in. */
export interface CurvaCopiada {
  /** Where it came from, for the interface («Colocación · Escala»). */
  etiqueta: string
  keys: Keyframe[]
  min: number
  max: number
}

/**
 * A layer's animation, keyed by a descriptor that does not depend on ids:
 * `tr:scale`, `fx:blur:0:strength` (the first Blur), `sh:radius`, `tx:size`,
 * `gr:angle`.
 */
export type AnimacionCopiada = Map<string, CurvaCopiada>

export type Portapapeles =
  | { tipo: 'mando'; curva: CurvaCopiada }
  | { tipo: 'capa'; nombre: string; animacion: AnimacionCopiada }

/** A node's control: its target in the store, its descriptor, its def and its current state. */
interface Mando {
  target: ParamTarget
  descriptor: string
  def: ParamDef
  etiqueta: string
  keys: Keyframe[] | undefined
}

/** Every numeric control of a node, animated or not, in panel order. */
export function mandosDe(node: LayerNode): Mando[] {
  const out: Mando[] = []
  const leer = (p: unknown) => {
    const param = p as { kind?: string; keys?: Keyframe[] } | undefined
    return param?.kind === 'number' ? { keys: param.keys } : null
  }
  for (const { key } of TRANSFORM_PARAMS) {
    const p = leer(node.transform[key])
    if (!p) continue
    const def = TRANSFORM_PARAM_MAP[key]
    out.push({
      target: { kind: 'tr', channel: key },
      descriptor: `tr:${key}`,
      def,
      etiqueta: t('Colocación · {0}', def.label),
      keys: p.keys,
    })
  }
  const vistos = new Map<string, number>()
  for (const fx of node.effects) {
    const def = EFFECT_MAP[fx.type]
    const orden = vistos.get(fx.type) ?? 0
    vistos.set(fx.type, orden + 1)
    if (!def) continue
    for (const pd of def.params) {
      const p = leer(fx.params[pd.key])
      if (!p) continue
      out.push({
        target: { kind: 'fx', id: fx.id, key: pd.key },
        descriptor: `fx:${fx.type}:${orden}:${pd.key}`,
        def: pd,
        etiqueta: def.label === pd.label ? def.label : `${def.label} · ${pd.label}`,
        keys: p.keys,
      })
    }
  }
  if (!isGroup(node)) {
    const seccion = (
      prefijo: 'sh' | 'tx' | 'gr',
      nombre: string,
      defs: ParamDef[] | undefined,
      params: Record<string, unknown> | undefined,
    ) => {
      if (!defs || !params) return
      for (const pd of defs) {
        const p = leer(params[pd.key])
        if (!p) continue
        out.push({
          target: { kind: prefijo, key: pd.key },
          descriptor: `${prefijo}:${pd.key}`,
          def: pd,
          etiqueta: `${nombre} · ${pd.label}`,
          keys: p.keys,
        })
      }
    }
    if (node.shape) {
      const sd = SHAPE_MAP[node.shape.kind]
      seccion('sh', sd?.label ?? t('Forma'), sd?.params, node.shape.params)
    }
    if (node.text) seccion('tx', t('Texto'), TEXT_PARAMS, node.text.params)
    if (node.gradient) seccion('gr', t('Degradado'), GRADIENT_PARAMS, node.gradient.params)
  }
  return out
}

const mismoTarget = (a: ParamTarget, b: ParamTarget) => JSON.stringify(a) === JSON.stringify(b)

/** The control a target points at in `node`, if it is numeric. */
export function mandoEn(node: LayerNode, target: ParamTarget): Mando | null {
  return mandosDe(node).find((m) => mismoTarget(m.target, target)) ?? null
}

/** One control's animation, ready to copy. `null` if it has none. */
export function copiarMando(node: LayerNode, target: ParamTarget): CurvaCopiada | null {
  const m = mandoEn(node, target)
  if (!m?.keys?.length) return null
  return { etiqueta: m.etiqueta, keys: m.keys.map((k) => ({ ...k })), min: m.def.min, max: m.def.max }
}

/** Every animated control of a node. Empty if nothing moves. */
export function copiarCapa(node: LayerNode): AnimacionCopiada {
  const out: AnimacionCopiada = new Map()
  for (const m of mandosDe(node)) {
    if (!m.keys?.length) continue
    out.set(m.descriptor, {
      etiqueta: m.etiqueta,
      keys: m.keys.map((k) => ({ ...k })),
      min: m.def.min,
      max: m.def.max,
    })
  }
  return out
}

/**
 * The curve moved from its range to `[min, max]`: the same fraction of the
 * range, and never outside it. With equal ranges the values come out exactly
 * as they went in.
 */
export function reescalar(curva: CurvaCopiada, min: number, max: number): Keyframe[] {
  const mismo = curva.min === min && curva.max === max
  const ancho = curva.max - curva.min
  return curva.keys.map((k) => {
    const v = mismo
      ? k.v
      : ancho > 0
        ? min + ((k.v - curva.min) / ancho) * (max - min)
        : (min + max) / 2
    return { ...k, v: Math.max(min, Math.min(max, v)) }
  })
}

/** What pasting a layer's animation onto `node` does: each write, and what was left out. */
export function planPegarCapa(
  node: LayerNode,
  animacion: AnimacionCopiada,
): { escrituras: { target: ParamTarget; keys: Keyframe[] }[]; sinSitio: string[] } {
  const destino = new Map(mandosDe(node).map((m) => [m.descriptor, m]))
  const escrituras: { target: ParamTarget; keys: Keyframe[] }[] = []
  const sinSitio: string[] = []
  for (const [descriptor, curva] of animacion) {
    const m = destino.get(descriptor)
    if (!m) {
      sinSitio.push(curva.etiqueta)
      continue
    }
    escrituras.push({ target: m.target, keys: reescalar(curva, m.def.min, m.def.max) })
  }
  return { escrituras, sinSitio }
}

// --- The session's clipboard ---------------------------------------------------

let actual: Portapapeles | null = null
const oyentes = new Set<() => void>()

export const portapapeles = {
  get: () => actual,
  set(p: Portapapeles | null) {
    actual = p
    for (const fn of oyentes) fn()
  },
  /** For `useSyncExternalStore`. */
  suscribir(fn: () => void) {
    oyentes.add(fn)
    return () => {
      oyentes.delete(fn)
    }
  },
}
