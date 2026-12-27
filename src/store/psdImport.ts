import { t } from '../i18n'
import type { BlendMode } from './tree'

/**
 * Importing a `.psd` with its LAYERS separated (Hugo's note, 2026-09-19).
 *
 * The idea the note carried: putting something together or trying it out in
 * Photoshop and bringing it here to apply what this program knows how to do.
 * That is why the flattened image is not imported — exporting a PNG is enough
 * for that — but one project layer per PSD layer, with its place, its opacity,
 * its blending and its groups.
 *
 * This part is PURE apart from the canvases: it receives what `ag-psd` read and
 * returns the list of layers already placed in document units, so the placement
 * can be tested without opening a real PSD.
 */

/** At most, so as not to assemble a project impossible to handle. */
export const MAX_CAPAS_PSD = 60
/** Each layer's maximum side: above it, the GPU would not take it as a texture. */
export const MAX_LADO_PSD = 4096

/** What `ag-psd` returns for each layer, cut down to what is used here. */
export interface CapaLeida {
  name?: string
  left?: number
  top?: number
  right?: number
  bottom?: number
  opacity?: number
  hidden?: boolean
  blendMode?: string
  clipping?: boolean
  canvas?: HTMLCanvasElement
  children?: CapaLeida[]
  /** A layer mask: its box belongs to the DOCUMENT, not to the layer. */
  mask?: {
    left?: number
    top?: number
    right?: number
    bottom?: number
    defaultColor?: number
    disabled?: boolean
    canvas?: HTMLCanvasElement
  }
  /** Layer styles (shadow, glow, stroke…): they come as DATA. */
  effects?: Record<string, unknown>
  /** An adjustment layer (curves, levels, hue…): it has no pixels of its own. */
  adjustment?: unknown
}

export interface NodoImportado {
  nombre: string
  visible: boolean
  /** 0-100, like the project's placement channel. */
  opacidad: number
  blend: BlendMode
  /** Only the layers with an image; a group carries `hijos`. */
  lienzo?: HTMLCanvasElement
  /** Placement in the project: x/y as a % of the format, relative scale. */
  x?: number
  y?: number
  escala?: number
  hijos?: NodoImportado[]
  /** The layer's mask, already in ITS canvas's coordinates. */
  mascara?: { lienzo: HTMLCanvasElement; x: number; y: number; fuera: number }
}

export interface PsdImportado {
  nodos: NodoImportado[]
  ancho: number
  alto: number
  descartadas: number
  /**
   * What Photoshop does and cannot be reproduced here, by layer name.
   *
   * Layer styles (shadow, glow, stroke) and adjustment layers (curves, levels,
   * hue) live in the PSD as PARAMETERS, not as pixels: reproducing them would be
   * reimplementing Photoshop. Instead of importing them half way and having the
   * montage come out different with no explanation, they are named.
   */
  sinSoporte: { estilos: string[]; ajustes: string[]; recortadas: string[] }
}

/**
 * The Photoshop blend modes this program has.
 *
 * The ones that are missing (soft light, difference, hue…) come in as
 * «normal»: better that the layer is correctly placed even if it blends
 * differently, and that way it is clear what is missing if the project's modes
 * are ever extended.
 */
const FUSION: Record<string, BlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'linear dodge': 'add',
  'linear dodge (add)': 'add',
  lighten: 'screen',
  add: 'add',
}

/** Does this layer have pixels to show? */
function tienePixeles(capa: CapaLeida): boolean {
  const w = (capa.right ?? 0) - (capa.left ?? 0)
  const h = (capa.bottom ?? 0) - (capa.top ?? 0)
  return !!capa.canvas && w > 0 && h > 0
}

/** Counts layers with an image, to know whether the list has to be trimmed. */
export function contarCapas(capas: CapaLeida[]): number {
  let n = 0
  for (const capa of capas) {
    if (capa.children?.length) n += contarCapas(capa.children)
    else if (tienePixeles(capa)) n++
  }
  return n
}

/**
 * Places a PSD layer in the project.
 *
 * The project's layers fit themselves to the format («they fit whole»), so for
 * a cropped layer to land where it was, that fit has to be undone: the scale is
 * the whole document's against its own, and the position is the distance from
 * its centre to the document's centre, as a % of the format.
 */
export function colocar(
  capa: { left: number; top: number; ancho: number; alto: number },
  doc: { ancho: number; alto: number },
  formato: { width: number; height: number },
): { x: number; y: number; escala: number } {
  const ajusteDoc = Math.min(formato.width / doc.ancho, formato.height / doc.alto)
  const ajusteCapa = Math.min(formato.width / capa.ancho, formato.height / capa.alto)
  const cx = capa.left + capa.ancho / 2 - doc.ancho / 2
  const cy = capa.top + capa.alto / 2 - doc.alto / 2
  return {
    x: +(((cx * ajusteDoc) / formato.width) * 100).toFixed(2),
    y: +(((cy * ajusteDoc) / formato.height) * 100).toFixed(2),
    escala: +(ajusteDoc / ajusteCapa).toFixed(4),
  }
}

/**
 * Turns `ag-psd`'s tree into nodes ready for the store.
 *
 * Photoshop's order — bottom first — is preserved by reversing it: here index 0
 * is the TOP layer.
 */
export function psdANodos(
  psd: { width: number; height: number; children?: CapaLeida[] },
  formato: { width: number; height: number },
): PsdImportado {
  const doc = { ancho: psd.width, alto: psd.height }
  let quedan = MAX_CAPAS_PSD
  let descartadas = 0
  const sinSoporte = { estilos: [] as string[], ajustes: [] as string[], recortadas: [] as string[] }

  const convertir = (capas: CapaLeida[]): NodoImportado[] => {
    const out: NodoImportado[] = []
    // Top to bottom: in the PSD the last child is the one drawn on top.
    for (const capa of capas.slice().reverse()) {
      const comun = {
        nombre: capa.name?.trim() || t('Capa'),
        visible: !capa.hidden,
        opacidad: Math.round(Math.max(0, Math.min(1, capa.opacity ?? 1)) * 100),
        blend: FUSION[(capa.blendMode ?? 'normal').toLowerCase()] ?? 'normal',
      }
      // What Photoshop resolves and this does not: it is noted to be said, not
      // silently ignored.
      if (capa.effects && Object.keys(capa.effects).some((k) => k !== 'disabled' && k !== 'scale')) {
        sinSoporte.estilos.push(comun.nombre)
      }
      if (capa.adjustment) sinSoporte.ajustes.push(comun.nombre)
      if (capa.clipping) sinSoporte.recortadas.push(comun.nombre)

      if (capa.children?.length) {
        const hijos = convertir(capa.children)
        // An empty group (or one whose children were discarded) adds nothing.
        if (hijos.length) out.push({ ...comun, hijos })
        continue
      }
      if (!tienePixeles(capa)) continue
      if (quedan <= 0) {
        descartadas++
        continue
      }
      quedan--
      const left = capa.left ?? 0
      const top = capa.top ?? 0
      const ancho = (capa.right ?? 0) - left
      const alto = (capa.bottom ?? 0) - top
      // The layer mask is stored with its document box; here it is converted to
      // the layer canvas's coordinates, which is where it has to be applied.
      const m = capa.mask
      const mascara =
        m?.canvas && !m.disabled
          ? {
              lienzo: m.canvas,
              x: (m.left ?? 0) - left,
              y: (m.top ?? 0) - top,
              // What happens OUTSIDE the mask's box: 0 hides, 255 shows.
              fuera: m.defaultColor ?? 0,
            }
          : undefined
      out.push({
        ...comun,
        lienzo: capa.canvas,
        ...colocar({ left, top, ancho, alto }, doc, formato),
        ...(mascara ? { mascara } : {}),
      })
    }
    return out
  }

  const nodos = convertir(psd.children ?? [])
  return { nodos, ancho: psd.width, alto: psd.height, descartadas, sinSoporte }
}

/**
 * A layer's canvas with its MASK already applied.
 *
 * In Photoshop the mask is a separate channel that does not show in the layer's
 * pixels: without applying it, a masked layer comes in whole and the montage
 * does not look like what was on screen. The mask's grey becomes the layer's
 * alpha, multiplying with whatever it already had.
 */
export function conMascara(nodo: NodoImportado): HTMLCanvasElement | undefined {
  const base = nodo.lienzo
  if (!base) return undefined
  if (!nodo.mascara) return base
  const { lienzo: mascara, x, y, fuera } = nodo.mascara
  const salida = document.createElement('canvas')
  salida.width = base.width
  salida.height = base.height
  const ctx = salida.getContext('2d')!
  ctx.drawImage(base, 0, 0)
  const pix = ctx.getImageData(0, 0, salida.width, salida.height)

  // The mask, repositioned over the same canvas: whatever falls outside its box
  // takes the fill colour the PSD states (almost always black = hidden).
  const cajaM = document.createElement('canvas')
  cajaM.width = salida.width
  cajaM.height = salida.height
  const mc = cajaM.getContext('2d')!
  mc.fillStyle = `rgb(${fuera},${fuera},${fuera})`
  mc.fillRect(0, 0, cajaM.width, cajaM.height)
  mc.drawImage(mascara, x, y)
  const datosM = mc.getImageData(0, 0, cajaM.width, cajaM.height)

  for (let i = 0; i < pix.data.length; i += 4) {
    pix.data[i + 3] = Math.round((pix.data[i + 3] * datosM.data[i]) / 255)
  }
  ctx.putImageData(pix, 0, 0)
  return salida
}
