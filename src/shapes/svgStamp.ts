import { t } from '../i18n'
/**
 * The SVGs a «Bolas» effect stamps with (Hugo's idea, 2026-09-22).
 *
 * Unlike importing an SVG as path layers (`svgImport.ts`), here nothing is
 * turned into geometry: the SVG is kept as it is and rasterised into the strip
 * the shader reads (`GlyphAtlas.syncSvgs`), so everything the browser can draw
 * — fills, strokes, gradients, masks — comes out in the silhouette.
 *
 * The list is stored inside the effect's `svgs` knob, as JSON text. That is the
 * same trick as the font knob: a TEXT state with its own control, so it costs
 * no migration and travels with the project, the `.arproj`, the presets and
 * any copy of the effect.
 *
 * The pieces that do not need a browser (the list, the limits, the viewBox
 * from width/height, the signature) have tests; `sanitizeSvg` needs a
 * `DOMParser` and is covered by `tests/e2e/bolas-svg.mjs`.
 */

/** How many SVGs one effect can hold: a strip of 4 × 4 cells of 256 px. */
export const MAX_SVGS = 16

/**
 * Size of ONE SVG after cleaning it. It lives inside the project document,
 * which is saved on every change: a 5 MB export from Illustrator would make
 * every autosave slow. A logo takes a few KB.
 */
export const MAX_SVG_BYTES = 512 * 1024

/** A list read from the knob. Anything that is not a list of strings is an empty list. */
export function decodeSvgList(text: string): string[] {
  if (!text) return []
  try {
    const v: unknown = JSON.parse(text)
    if (!Array.isArray(v)) return []
    return v.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, MAX_SVGS)
  } catch {
    return []
  }
}

export const encodeSvgList = (list: readonly string[]): string =>
  list.length === 0 ? '' : JSON.stringify(list.slice(0, MAX_SVGS))

/**
 * A length attribute to a number of user units. Percentages and relative units
 * mean nothing without a container, so they return null and the caller falls
 * back to a default.
 */
export function svgLength(v: string | null): number | null {
  if (!v) return null
  const m = /^\s*(\d*\.?\d+(?:[eE][-+]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/.exec(v)
  if (!m) return null
  const n = Number(m[1])
  const por: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }
  const r = n * (m[2] ? por[m[2]] : 1)
  return r > 0 && Number.isFinite(r) ? r : null
}

/**
 * The viewBox an SVG should have. Without one, an `<img>` has nothing to scale
 * and draws the drawing at its raw size, cropped. If it has width and height
 * they give it; if not, 100 × 100, which is what browsers assume anyway.
 */
export function viewBoxFor(viewBox: string | null, width: string | null, height: string | null): string {
  if (viewBox && viewBox.trim().split(/[\s,]+/).length === 4) return viewBox.trim()
  const w = svgLength(width) ?? 100
  const h = svgLength(height) ?? 100
  return `0 0 ${w} ${h}`
}

/**
 * A short, stable signature for a list: the strip is redrawn only if it
 * changes. FNV-1a over the text; a collision would only mean not redrawing
 * after an edit, and with 32 bits and the length mixed in it is not a real risk.
 */
export function svgListSignature(list: readonly string[]): string {
  let h = 0x811c9dc5
  let largo = 0
  for (const s of list) {
    largo += s.length + 1
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    h ^= 0x1f
    h = Math.imul(h, 0x01000193)
  }
  return `${list.length}:${largo}:${(h >>> 0).toString(36)}`
}

/** What goes out when cleaning: nothing that runs code or fetches from outside. */
const PROHIBIDOS = ['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video']

/**
 * An SVG file's text, ready to store and to draw.
 *
 * Drawn through an `<img>`, an SVG can neither run scripts nor fetch external
 * resources anyway; it is cleaned all the same because the text stays inside
 * the project and a project is shared. It also has its width and height set,
 * so the `<img>` has an intrinsic size — without it, some browsers load it as
 * 0 × 0 and `drawImage` paints nothing.
 */
export function sanitizeSvg(texto: string): string {
  const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new Error(t('El SVG no se entiende'))
  const raiz = doc.documentElement
  if (!raiz || raiz.tagName.toLowerCase() !== 'svg') throw new Error(t('El fichero no es un SVG'))

  for (const el of Array.from(doc.querySelectorAll('*'))) {
    if (PROHIBIDOS.includes(el.tagName.toLowerCase())) {
      el.remove()
      continue
    }
    for (const a of Array.from(el.attributes)) {
      const nombre = a.name.toLowerCase()
      if (nombre.startsWith('on')) el.removeAttribute(a.name)
      // Only internal references (#id) and embedded data are kept: an external
      // link would not load inside an `<img>` and would only take up room.
      else if ((nombre === 'href' || nombre === 'xlink:href') && !/^\s*(#|data:)/i.test(a.value)) {
        el.removeAttribute(a.name)
      }
    }
  }

  raiz.setAttribute(
    'viewBox',
    viewBoxFor(raiz.getAttribute('viewBox'), raiz.getAttribute('width'), raiz.getAttribute('height')),
  )
  // The size at which it is drawn into its cell (see `GlyphAtlas.syncSvgs`);
  // the default `preserveAspectRatio` fits it in without deforming it.
  raiz.setAttribute('width', '256')
  raiz.setAttribute('height', '256')
  if (!raiz.getAttribute('xmlns')) raiz.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

  const limpio = new XMLSerializer().serializeToString(raiz)
  if (new Blob([limpio]).size > MAX_SVG_BYTES) {
    throw new Error(t('El SVG pesa más de {0} KB; simplifícalo antes de importarlo', MAX_SVG_BYTES / 1024))
  }
  return limpio
}
