import { useStore } from '../store/useStore'
import { useProjects } from '../store/useProjects'
import { fontKey, loadFileBlob, saveFileBlob } from '../store/persist'
import { ensureFont, fontsReady } from './index'
import type { ProjectFont } from '../store/tree'

/**
 * Quién carga las fuentes del proyecto, y cuándo.
 *
 * El motor NO las carga. Dibuja con lo que haya en `document.fonts` y mira la
 * generación para saber si tiene que re-rasterizar; nada más. Es a propósito:
 * cargar una fuente embebida es leer un blob de IndexedDB, o sea persistencia, y
 * meter eso dentro de `VisualEngine` lo ataría a la base de datos — que es justo
 * lo que no tiene hoy y lo que permite que los tests visuales monten escenas sin
 * proyecto.
 *
 * Así que se hace desde fuera, en UN solo sitio: una suscripción al store que
 * reacciona a la lista `doc.fonts`. Ese único camino cubre las tres formas en
 * que una fuente aparece —abrir un proyecto guardado, crear una capa de texto y
 * elegir una fuente nueva— sin que ninguna de las tres tenga que acordarse.
 */

/** Lee los bytes de una fuente embebida del proyecto activo. */
function bytesOf(font: ProjectFont): () => Promise<ArrayBuffer | null> {
  return async () => {
    const projectId = useProjects.getState().activeId
    if (!projectId) return null
    const file = await loadFileBlob(fontKey(projectId, font.id))
    return file ? await file.blob.arrayBuffer() : null
  }
}

/** Deja cargadas todas las fuentes que el documento dice usar. */
export function syncProjectFonts() {
  for (const font of useStore.getState().fonts) {
    // `ensureFont` es idempotente y comparte la carga en curso, así que llamarlo
    // en cada cambio del store no repite trabajo: la segunda vez devuelve la
    // misma promesa.
    void ensureFont(font, bytesOf(font))
  }
}

/**
 * Empieza a vigilar la lista de fuentes. Devuelve cómo dejar de hacerlo.
 *
 * Se suscribe a TODO el store y filtra por identidad de `fonts` en vez de usar
 * un selector: la lista solo cambia de identidad cuando se añade una fuente, así
 * que la comprobación es un `!==` y se hace 60 veces por segundo sin coste
 * mientras se arrastra un deslizador.
 */
export function watchProjectFonts(): () => void {
  let previa = useStore.getState().fonts
  syncProjectFonts()
  return useStore.subscribe(() => {
    const fonts = useStore.getState().fonts
    if (fonts === previa) return
    previa = fonts
    syncProjectFonts()
  })
}

/**
 * Guarda los bytes de una fuente en el proyecto y la da de alta en el documento.
 *
 * Este es el momento en que se cumple lo decidido: **una fuente que viene de
 * fuera se embebe AL ELEGIRLA**, no al guardar. Hacerlo al guardar obligaría a
 * que el guardado supiera qué fuentes se han usado y a pedirle los bytes al
 * sistema otra vez —y en ese momento la fuente podría estar desinstalada, o el
 * permiso revocado, y el proyecto se guardaría cojo sin que nadie se enterara.
 */
export async function embedFont(font: ProjectFont, blob: Blob, name: string) {
  const projectId = useProjects.getState().activeId
  if (projectId) await saveFileBlob(fontKey(projectId, font.id), { blob, name })
  useStore.getState().addProjectFont(font)
  // La suscripción también la cargaría, pero se espera aquí para poder decir en
  // la interfaz si la fuente sirve ANTES de que el usuario la elija en una capa.
  return ensureFont(font, async () => await blob.arrayBuffer())
}

export { fontsReady }
