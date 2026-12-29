/** Ids, cloning and the registry defaults that fill in a loaded node. */
import { EFFECT_MAP } from '../effects/registry'
import { decodeLinks, decodeWeights, defaultParamState, isIdsControl } from '../effects/types'
import { SHAPE_MAP } from '../shapes'
import { cloneParams, cloneTransform, allNodes, isGroup, type LayerNode, type ParamState, type ProjectFont } from './tree'
import { TEXT_PARAMS } from '../text'
import { GRADIENT_PARAMS } from '../gradient'
import { BUNDLED_MAP, bundledProjectFont } from '../fonts'

let effectUid = 0
export const nextEffectId = () => `fx${++effectUid}`
let layerUid = 0
export const nextLayerId = () => `ly${++layerUid}`

/**
 * A deep copy of a node with NEW ids for it and its effects (the engine indexes
 * filters and envelopes by id: two nodes cannot share them).
 *
 * It records every copied LAYER in `pairs` as [oldId, newId]: the image lives in
 * IndexedDB under its layer's key, and whoever pastes/duplicates has to
 * duplicate the file too or the copy would lose its image on reload.
 */
const cloneNode = (node: LayerNode, pairs: [string, string][]): LayerNode => {
  const id = nextLayerId()
  const effects = node.effects.map((e) => ({
    ...e,
    id: nextEffectId(),
    params: cloneParams(e.params),
  }))
  const transform = cloneTransform(node.transform)
  if (isGroup(node)) {
    const children = node.children.map((c) => cloneNode(c, pairs))
    return { ...node, id, effects, transform, children }
  }
  pairs.push([node.id, id])
  return { ...node, id, effects, transform }
}

/**
 * Copies of several nodes made in one go.
 *
 * Whatever names a layer by id (weights, links) is translated here, once every
 * copy has its own: a link to something copied along points to its copy, and one
 * to a layer that stayed behind keeps pointing to it.
 */
export const cloneNodes = (nodes: LayerNode[], pairs: [string, string][]): LayerNode[] => {
  const clones = nodes.map((n) => cloneNode(n, pairs))
  const copies = allNodes(clones)
  // The same tree in the same order, so they line up.
  const nuevo = new Map(allNodes(nodes).map((n, i) => [n.id, copies[i].id]))
  const pasar = (id: string) => nuevo.get(id) ?? id
  for (const e of copies.flatMap((n) => n.effects)) {
    for (const p of EFFECT_MAP[e.type]?.params ?? []) {
      const state = e.params[p.key]
      if (!isIdsControl(p) || state?.kind !== 'text' || !state.value) continue
      const value =
        p.control === 'links'
          ? decodeLinks(state.value).map(pasar)
          : Object.fromEntries(
              Object.entries(decodeWeights(state.value)).map(([id, w]) => [pasar(id), w]),
            )
      e.params[p.key] = { kind: 'text', value: JSON.stringify(value) }
    }
  }
  return clones
}

/**
 * When restoring a session the counters have to be pushed past the ids already
 * in use; otherwise the next element would be born with a repeated id and React
 * would mix up two different cards.
 */
export const bumpUids = (nodes: LayerNode[]) => {
  const usado = (id: string) => {
    const ln = Number(id.replace(/^ly/, ''))
    if (Number.isFinite(ln) && ln > layerUid) layerUid = ln
  }
  for (const node of allNodes(nodes)) {
    usado(node.id)
    for (const e of node.effects) {
      // A deleted layer's id may still be linked: a new one must not inherit it.
      for (const p of EFFECT_MAP[e.type]?.params ?? []) {
        const state = e.params[p.key]
        if (!isIdsControl(p) || state?.kind !== 'text') continue
        for (const id of [...decodeLinks(state.value), ...Object.keys(decodeWeights(state.value))]) usado(id)
      }
      const n = Number(e.id.replace(/^fx/, ''))
      if (Number.isFinite(n) && n > effectUid) effectUid = n
    }
  }
}

/**
 * The initial state of all an effect's controls, according to the registry.
 *
 * A freshly added effect starts at each param's neutral value and its
 * recommended sensitivity.
 */
export const defaultParams = (
  type: string,
  /**
   * `true` leaves the controls STATIC (sensitivity 0) instead of at the
   * recommended reaction. It is what to use when completing an effect that
   * already existed in a saved project: if a new control were born reacting to
   * the audio, opening an old project would change it by itself, with nobody
   * having touched it.
   */
  inert = false,
): Record<string, ParamState> => {
  const def = EFFECT_MAP[type]
  if (!def) return {}
  return Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, inert)]))
}

/**
 * Registers the FACTORY fonts some effect's font control points at and that the
 * document does not have yet.
 *
 * A text layer registers its font when it is created (`addText`); an effect has
 * no such moment of its own, and font controls reach it by many routes: adding
 * it, applying a preset, pasting a chain, duplicating a layer or completing a
 * project saved before the control existed. Without this, the Balls would be
 * born pointing at Inter with Inter never being loaded, and the letters would
 * come out in the fallback — which changes from one computer to another.
 *
 * Factory ones only: an embedded font needs its bytes, and those arrive when it
 * is chosen in the picker, which already registers it. It returns the SAME list
 * if none is missing, so as not to wake whoever watches `fonts` by identity.
 */
export const withEffectFonts = (fonts: ProjectFont[], nodes: LayerNode[]): ProjectFont[] => {
  let out = fonts
  for (const node of allNodes(nodes)) {
    for (const e of node.effects) {
      const def = EFFECT_MAP[e.type]
      if (!def) continue
      for (const p of def.params) {
        if (p.control !== 'font') continue
        const state = e.params[p.key]
        const id = state?.kind === 'text' ? state.value : ''
        if (!id || out.some((f) => f.id === id)) continue
        const bundledId = id.startsWith('b-') ? id.slice(2) : ''
        if (!BUNDLED_MAP[bundledId]) continue
        out = [...out, bundledProjectFont(bundledId)]
      }
    }
  }
  return out
}

/**
 * Completes the controls a saved effect did not have yet.
 *
 * When a new version adds a param to an effect that already existed (the
 * glitch's slices, the RGB's direction…), saved projects do not carry it. This
 * is NOT a migration — it is today's code completing today's schema — and that
 * is why it lives here and not in `migrations.ts`, which cannot look at the
 * registry. Each new param's default value was chosen to be exactly what the
 * previous version did, so the project looks the same.
 */
export const withRegistryDefaults = (nodes: LayerNode[]): LayerNode[] =>
  nodes.map((node) => {
    const effects = node.effects.map((e) => {
      const def = EFFECT_MAP[e.type]
      // Unknown type: left untouched, with whatever it carried. Neither
      // completed nor deleted.
      if (!def) return e
      // Missing controls come in STATIC, at their neutral value: opening a
      // saved project cannot change how it looks.
      return { ...e, params: { ...defaultParams(e.type, true), ...e.params } }
    })
    if (isGroup(node)) {
      return { ...node, effects, children: withRegistryDefaults(node.children) }
    }
    // The same with text: controls a new version adds come in STATIC and at
    // their neutral value, so the project looks the same.
    if (node.text) {
      const base = Object.fromEntries(
        TEXT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      return { ...node, effects, text: { ...node.text, params: { ...base, ...node.text.params } } }
    }
    // And with the gradient.
    if (node.gradient) {
      const base = Object.fromEntries(
        GRADIENT_PARAMS.map((p) => [p.key, defaultParamState(p, true)]),
      )
      return {
        ...node,
        effects,
        gradient: { ...node.gradient, params: { ...base, ...node.gradient.params } },
      }
    }
    // The same with the shape: if a new version adds a control, the saved
    // project does not carry it and it comes in STATIC at its neutral value.
    const shape = node.shape
    if (!shape) return { ...node, effects }
    const def = SHAPE_MAP[shape.kind]
    if (!def) return { ...node, effects }
    const base = Object.fromEntries(def.params.map((p) => [p.key, defaultParamState(p, true)]))
    return { ...node, effects, shape: { ...shape, params: { ...base, ...shape.params } } }
  })
