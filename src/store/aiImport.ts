import { t } from '../i18n'
/**
 * Importing an Illustrator `.ai` (or a PDF), Hugo's note of 2026-09-19.
 *
 * An `.ai` is NOT an open format: inside it is Illustrator's private PGF. What
 * saves the day is that, with the «Create PDF Compatible File» box — on by
 * default — Illustrator also puts a complete PDF copy of the document in the
 * same file. That is what is read here, with pdf.js (Apache-2.0, loaded on
 * demand).
 *
 * What you get and what you do not, said plainly:
 *
 * - You get the DRAWING, rasterised at whatever resolution is asked for. An
 *   `.ai` saved without PDF compatibility cannot be opened, and it says so.
 * - If the document carries PDF layers (the «optional content groups»
 *   Illustrator writes when exporting a PDF with «Create Acrobat Layers»),
 *   **one layer per each** is imported. A normal `.ai` does not carry them and
 *   comes in as a single image.
 * - You do NOT get editable paths. That is what importing SVG is for, which
 *   Illustrator exports in two clicks and which arrives here as path layers
 *   with their audio-reactive trimming.
 */

/** Maximum side of the rasterisation: above it, the GPU will not take it as a texture. */
const MAX_LADO = 4096
/** How many times the format is rasterised, so it survives a zoom. */
const NITIDEZ = 2

export interface CapaAi {
  nombre: string
  lienzo: HTMLCanvasElement
}

export interface AiImportado {
  capas: CapaAi[]
  /** `true` if the document carried PDF layers and one was imported for each. */
  porCapas: boolean
}

/** The scale it is worth rasterising at for this format. */
export function escalaPara(
  pagina: { width: number; height: number },
  formato: { width: number; height: number },
): number {
  const encaje = Math.min(formato.width / pagina.width, formato.height / pagina.height)
  const deseada = encaje * NITIDEZ
  const tope = Math.min(MAX_LADO / pagina.width, MAX_LADO / pagina.height)
  return Math.max(0.05, Math.min(deseada, tope))
}

export async function aiACapas(
  datos: ArrayBuffer,
  formato: { width: number; height: number },
): Promise<AiImportado> {
  const pdfjs = await import('pdfjs-dist')
  // The worker lives in its own file; with Vite it is resolved this way and
  // stays in the same on-demand chunk as the library.
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).href

  let doc
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(datos) }).promise
  } catch {
    throw new Error(
      t('Este .ai no se puede leer: guárdalo desde Illustrator con «Crear archivo PDF compatible», o expórtalo a SVG.'),
    )
  }

  const page = await doc.getPage(1)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: escalaPara(base, formato) })

  const pintar = async (config?: unknown): Promise<HTMLCanvasElement> => {
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.max(1, Math.round(viewport.width))
    lienzo.height = Math.max(1, Math.round(viewport.height))
    await page.render({
      canvas: lienzo,
      canvasContext: lienzo.getContext('2d')!,
      viewport,
      /*
        TRANSPARENT background, which is not what pdf.js does by default: it
        paints the page white, as a page. Here the document is a LAYER, and a
        white rectangle behind it hides everything underneath — which was
        exactly the complaint (2026-09-20, Hugo): an `.ai` with no background
        came in with one.

        A PDF that really does carry a white rectangle (an artboard filled in
        Illustrator) still brings it, and that is correct: that white is part of
        the drawing.
      */
      background: 'rgba(0,0,0,0)',
      ...(config ? { optionalContentConfigPromise: Promise.resolve(config) } : {}),
    } as never).promise
    return lienzo
  }

  // Does it carry PDF layers? Then one project layer per each. The config
  // object is walked as a map of id → group.
  const config = await doc.getOptionalContentConfig()
  const grupos: [string, { name?: string }][] = config ? [...config] : []
  if (grupos.length > 1) {
    const capas: CapaAi[] = []
    for (const [id, grupo] of grupos) {
      // Only this one on: everything else off.
      for (const [otro] of grupos) config.setVisibility(otro, otro === id)
      capas.push({ nombre: grupo?.name?.trim() || t('Capa'), lienzo: await pintar(config) })
    }
    for (const [id] of grupos) config.setVisibility(id, true)
    return { capas, porCapas: true }
  }

  return { capas: [{ nombre: t('Dibujo'), lienzo: await pintar() }], porCapas: false }
}
