import { useStore } from '../store/useStore'
import { useProjects } from '../store/useProjects'
import { fontKey, loadFileBlob, saveFileBlob } from '../store/persist'
import { ensureFont, fontsReady } from './index'
import type { ProjectFont } from '../store/tree'

/**
 * Who loads the project's fonts, and when.
 *
 * The engine does NOT load them. It draws with whatever is in `document.fonts`
 * and watches the generation to know whether it has to re-rasterise; nothing
 * more. That is deliberate: loading an embedded font means reading a blob from
 * IndexedDB, that is, persistence, and putting that inside `VisualEngine` would
 * tie it to the database — which is exactly what it does not have today and
 * what lets the visual tests build scenes with no project.
 *
 * So it is done from outside, in ONE place: a store subscription that reacts to
 * the `doc.fonts` list. That single path covers the three ways a font shows up
 * — opening a saved project, creating a text layer and choosing a new font —
 * without any of the three having to remember.
 */

/** Reads the bytes of a font embedded in the active project. */
function bytesOf(font: ProjectFont): () => Promise<ArrayBuffer | null> {
  return async () => {
    const projectId = useProjects.getState().activeId
    if (!projectId) return null
    const file = await loadFileBlob(fontKey(projectId, font.id))
    return file ? await file.blob.arrayBuffer() : null
  }
}

/** Leaves every font the document says it uses loaded. */
export function syncProjectFonts() {
  for (const font of useStore.getState().fonts) {
    // `ensureFont` is idempotent and shares the load in progress, so calling it
    // on every store change repeats no work: the second time it returns the
    // same promise.
    void ensureFont(font, bytesOf(font))
  }
}

/**
 * Starts watching the font list. It returns how to stop.
 *
 * It subscribes to the WHOLE store and filters by the identity of `fonts`
 * instead of using a selector: the list only changes identity when a font is
 * added, so the check is a `!==` and it happens 60 times a second at no cost
 * while a slider is being dragged.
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
 * Saves a font's bytes into the project and registers it in the document.
 *
 * This is the moment the decision is kept: **a font that comes from outside is
 * embedded WHEN IT IS CHOSEN**, not when saving. Doing it on save would force
 * the save to know which fonts had been used and to ask the system for the
 * bytes again — and by then the font could be uninstalled, or the permission
 * revoked, and the project would be saved lame with nobody the wiser.
 */
export async function embedFont(font: ProjectFont, blob: Blob, name: string) {
  const projectId = useProjects.getState().activeId
  if (projectId) await saveFileBlob(fontKey(projectId, font.id), { blob, name })
  useStore.getState().addProjectFont(font)
  // The subscription would load it too, but it is awaited here so the interface
  // can say whether the font works BEFORE the user picks it on a layer.
  return ensureFont(font, async () => await blob.arrayBuffer())
}

export { fontsReady }
