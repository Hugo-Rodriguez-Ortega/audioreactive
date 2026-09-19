/**
 * Importar un `.ai` de Illustrator (o un PDF), nota de Hugo del 2026-09-19.
 *
 * Un `.ai` NO es un formato abierto: por dentro es el formato privado PGF de
 * Illustrator. Lo que salva la papeleta es que, con la casilla «Crear archivo
 * PDF compatible» —activada por defecto—, Illustrator mete además una copia
 * PDF completa del documento en el mismo fichero. Eso es lo que se lee aquí,
 * con pdf.js (Apache-2.0, cargado a demanda).
 *
 * Lo que se obtiene y lo que no, dicho claro:
 *
 * - Se obtiene el DIBUJO, rasterizado a la resolución que se pida. Un `.ai`
 *   guardado sin compatibilidad PDF no se puede abrir, y se avisa.
 * - Si el documento trae capas de PDF (los «grupos de contenido opcional», que
 *   Illustrator escribe al exportar PDF con «Crear capas de Acrobat»), se
 *   importa **una capa por cada una**. Un `.ai` normal no las trae y entra como
 *   una sola imagen.
 * - NO se obtienen trazados editables. Para eso está importar SVG, que
 *   Illustrator exporta en dos clics y aquí entra como capas de trazado con su
 *   recorte audio-reactivo.
 */

/** Lado máximo del rasterizado: por encima, la GPU no lo admite como textura. */
const MAX_LADO = 4096
/** Cuántas veces el formato se rasteriza, para que aguante un zoom. */
const NITIDEZ = 2

export interface CapaAi {
  nombre: string
  lienzo: HTMLCanvasElement
}

export interface AiImportado {
  capas: CapaAi[]
  /** `true` si el documento traía capas de PDF y se ha importado una por cada una. */
  porCapas: boolean
}

/** La escala a la que conviene rasterizar para este formato. */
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
  // El worker va en su propio fichero; con Vite se resuelve así y se queda en
  // el mismo trozo a demanda que la librería.
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).href

  let doc
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(datos) }).promise
  } catch {
    throw new Error(
      'Este .ai no se puede leer: guárdalo desde Illustrator con «Crear archivo PDF compatible», o expórtalo a SVG.',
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
      ...(config ? { optionalContentConfigPromise: Promise.resolve(config) } : {}),
    } as never).promise
    return lienzo
  }

  // ¿Trae capas de PDF? Entonces una capa del proyecto por cada una. El objeto
  // de configuración se recorre como un mapa de id → grupo.
  const config = await doc.getOptionalContentConfig()
  const grupos: [string, { name?: string }][] = config ? [...config] : []
  if (grupos.length > 1) {
    const capas: CapaAi[] = []
    for (const [id, grupo] of grupos) {
      // Solo esta encendida: lo demás, apagado.
      for (const [otro] of grupos) config.setVisibility(otro, otro === id)
      capas.push({ nombre: grupo?.name?.trim() || 'Capa', lienzo: await pintar(config) })
    }
    for (const [id] of grupos) config.setVisibility(id, true)
    return { capas, porCapas: true }
  }

  return { capas: [{ nombre: 'Dibujo', lienzo: await pintar() }], porCapas: false }
}
