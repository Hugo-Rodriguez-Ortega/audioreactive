import { t } from '../i18n'
import type { LayerTransform } from './tree'
import type { ParamDef } from '../effects/types'

/**
 * A node's transform controls.
 *
 * They are described with the SAME `ParamDef` the effects use, so the interface
 * paints them with the same controls (static value, audio sensitivity, equaliser
 * and response) without duplicating anything.
 *
 * The ranges are the ones the transform effects this replaces used to have: that
 * way, when migrating a project, a value that used to be valid still is.
 *
 * `import type` on purpose: `effects/types` only contributes the type, it does
 * not drag PixiJS into the store nor into the migration tests, which run in
 * Node.
 */
export const TRANSFORM_PARAMS: { key: keyof LayerTransform; def: ParamDef }[] = [
  {
    key: 'scale',
    def: {
      key: 'scale',
      label: t('Escala'),
      min: 0.1,
      max: 5,
      step: 0.01,
      default: 1,
      amount: 25,
      amountMax: 600,
    },
  },
  {
    // Stretch/squash: below 1 it squashes, above it stretches. It multiplies
    // the uniform scale, so 1 means "leave it alone".
    key: 'stretchX',
    def: {
      key: 'stretchX',
      label: t('Estirar X'),
      min: 0.1,
      max: 4,
      step: 0.01,
      default: 1,
      amount: 25,
      amountMax: 600,
    },
  },
  {
    key: 'stretchY',
    def: {
      key: 'stretchY',
      label: t('Estirar Y'),
      min: 0.1,
      max: 4,
      step: 0.01,
      default: 1,
      amount: 25,
      amountMax: 600,
    },
  },
  {
    key: 'rotation',
    def: {
      key: 'rotation',
      label: t('Rotación'),
      min: -360,
      max: 360,
      step: 1,
      default: 0,
      amount: 20,
      amountMax: 600,
    },
  },
  {
    // As a PERCENTAGE of the stage, not in pixels: that way the framing
    // survives switching from 16:9 to 9:16.
    key: 'x',
    def: {
      key: 'x',
      label: t('Posición X'),
      min: -100,
      max: 100,
      step: 0.5,
      default: 0,
      amount: 20,
      amountMax: 400,
    },
  },
  {
    key: 'y',
    def: {
      key: 'y',
      label: t('Posición Y'),
      min: -100,
      max: 100,
      step: 0.5,
      default: 0,
      amount: 20,
      amountMax: 400,
    },
  },
  {
    // As a PERCENTAGE (100 = opaque). See the channel's comment in `tree.ts`.
    //
    // The default sensitivity is 0 and not a "recommended" value like the rest:
    // when dragging the control of a layer that was opaque, what you expect is
    // to lower its opacity, not to have it start flickering on its own.
    key: 'opacity',
    def: {
      key: 'opacity',
      label: t('Opacidad'),
      min: 0,
      max: 100,
      step: 1,
      default: 100,
      amount: 0,
      amountMax: 400,
    },
  },
]

/** Quick lookup by channel. */
export const TRANSFORM_PARAM_MAP = Object.fromEntries(
  TRANSFORM_PARAMS.map((p) => [p.key, p.def]),
) as Record<keyof LayerTransform, ParamDef>

/** Is this node at its factory placement? (so "reset" can be offered) */
export function isNeutralTransform(t: LayerTransform): boolean {
  return TRANSFORM_PARAMS.every(({ key, def }) => {
    const p = t[key]
    return p.base === def.default && p.mod.amount === 0 && !p.keys?.length
  })
}
