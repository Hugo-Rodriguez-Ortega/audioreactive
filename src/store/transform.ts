import type { LayerTransform } from './tree'
import type { ParamDef } from '../effects/types'

/**
 * Los mandos de la transformación de un nodo.
 *
 * Se describen con el MISMO `ParamDef` que usan los efectos para que la interfaz
 * los pinte con los mismos controles (valor estático, sensibilidad al audio,
 * ecualizador y respuesta) sin duplicar nada.
 *
 * Los rangos son los que tenían los efectos de transformación que esto sustituye:
 * así, al migrar un proyecto, un valor que antes era válido lo sigue siendo.
 *
 * `import type` a propósito: `effects/types` solo aporta el tipo, no arrastra
 * PixiJS hasta el store ni hasta los tests de migración, que corren en Node.
 */
export const TRANSFORM_PARAMS: { key: keyof LayerTransform; def: ParamDef }[] = [
  {
    key: 'scale',
    def: {
      key: 'scale',
      label: 'Escala',
      min: 0.1,
      max: 5,
      step: 0.01,
      default: 1,
      amount: 25,
      amountMax: 600,
    },
  },
  {
    // Estirar/aplastar: por debajo de 1 aplasta, por encima estira. Multiplica
    // a la escala uniforme, así que 1 es "no tocar".
    key: 'stretchX',
    def: {
      key: 'stretchX',
      label: 'Estirar X',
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
      label: 'Estirar Y',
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
      label: 'Rotación',
      min: -360,
      max: 360,
      step: 1,
      default: 0,
      amount: 20,
      amountMax: 600,
    },
  },
  {
    // En PORCENTAJE de la mesa, no en píxeles: así el encuadre sobrevive a
    // cambiar de 16:9 a 9:16.
    key: 'x',
    def: {
      key: 'x',
      label: 'Posición X',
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
      label: 'Posición Y',
      min: -100,
      max: 100,
      step: 0.5,
      default: 0,
      amount: 20,
      amountMax: 400,
    },
  },
  {
    // En PORCENTAJE (100 = opaca). Ver el comentario del canal en `tree.ts`.
    //
    // La sensibilidad por defecto es 0 y no un valor "recomendado" como en el
    // resto: al arrastrar el mando de una capa que estaba opaca, lo que se
    // espera es bajarle la opacidad, no que empiece a parpadear sola.
    key: 'opacity',
    def: {
      key: 'opacity',
      label: 'Opacidad',
      min: 0,
      max: 100,
      step: 1,
      default: 100,
      amount: 0,
      amountMax: 400,
    },
  },
]

/** Búsqueda rápida por canal. */
export const TRANSFORM_PARAM_MAP = Object.fromEntries(
  TRANSFORM_PARAMS.map((p) => [p.key, p.def]),
) as Record<keyof LayerTransform, ParamDef>

/** ¿Está este nodo en su sitio de fábrica? (para poder ofrecer "restablecer") */
export function isNeutralTransform(t: LayerTransform): boolean {
  return TRANSFORM_PARAMS.every(({ key, def }) => {
    const p = t[key]
    return p.base === def.default && p.mod.amount === 0 && !p.keys?.length
  })
}
