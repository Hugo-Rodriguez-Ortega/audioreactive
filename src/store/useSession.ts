import { useEffect, useState } from 'react'
import { useStore } from './useStore'
import { allNodes } from './tree'
import { useProjects, currentDoc } from './useProjects'
import {
  audioKey,
  deleteFileBlob,
  depthKey,
  layerKey,
  loadFileBlob,
  saveFileBlob,
} from './persist'
import { onDepthComputed } from '../engine/depth'
import { watchProjectFonts } from '../fonts/project'

const SAVE_DELAY = 400 // ms of quiet before saving (dragging a slider fires many changes)
const THUMB_EVERY = 5000 // minimum ms between thumbnail captures (toBlob is not free)

/**
 * Restores the last project at startup and keeps saving the active one by
 * itself.
 *
 * It returns `true` once restoring is done: until then NOTHING is saved, or the
 * empty initial state would overwrite what was saved before loading it.
 */
export function useSession(): boolean {
  const [restored, setRestored] = useState(false)

  useEffect(() => {
    let cancelled = false
    useProjects
      .getState()
      .init()
      .catch((error) => {
        // With no persistence (private mode, quota…) the app still has to
        // work: you work in memory and nothing is saved.
        console.error('No se pudo restaurar la sesión:', error)
      })
      .then(() => {
        if (!cancelled) setRestored(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  /*
    The fonts the document says it uses load themselves, here.

    It sits next to the autosave and not in a component because it is the same
    thing this module does: holding up what the document needs from outside the
    document. It covers the three ways a font arrives — opening a project,
    creating a text layer and choosing a new font — with a single
    subscription.
  */
  useEffect(() => {
    if (!restored) return
    return watchProjectFonts()
  }, [restored])

  // Autosaving the document (debounced, so it does not write on every frame).
  useEffect(() => {
    if (!restored) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastSaved = ''
    let lastThumb = 0
    const unsubscribe = useStore.subscribe(() => {
      // The store also changes for things that are not the document (audio
      // position, export progress…): it only reacts if the doc changed.
      const doc = currentDoc()
      const json = JSON.stringify(doc)
      if (json === lastSaved) return
      lastSaved = json
      clearTimeout(timer)
      timer = setTimeout(() => {
        // When switching project, `switchTo` saves by itself before opening the
        // other one: a save pending mid-switch must not fire.
        if (useProjects.getState().switching) return
        const withThumbnail = Date.now() - lastThumb > THUMB_EVERY
        if (withThumbnail) lastThumb = Date.now()
        void useProjects.getState().saveActive(doc, withThumbnail)
      }, SAVE_DELAY)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [restored])

  return restored
}

/** The active project's id (or `null` if nothing has been restored yet). */
const activeId = () => useProjects.getState().activeId

/** Saves the chosen audio into the active project. */
export function rememberAudio(file: File) {
  const id = activeId()
  if (id) saveFileBlob(audioKey(id), { blob: file, name: file.name })
}

/**
 * Saves each freshly computed depth map onto its layer.
 *
 * It hooks in once, when the module loads: `depth.ts` announces the photo's URL
 * and here it is matched to a layer. If the project changes mid-computation the
 * layer is no longer found and nothing is saved — it will be recomputed.
 */
onDepthComputed((url, lienzo) => {
  const id = activeId()
  if (!id) return
  const capa = allNodes(useStore.getState().layers).find(
    (n) => n.kind === 'layer' && n.imageUrl === url,
  )
  if (!capa) return
  lienzo.toBlob((blob) => {
    if (blob) void saveFileBlob(depthKey(id, capa.id), { blob, name: 'profundidad.png' })
  }, 'image/png')
})

/** Saves a layer's image into the active project. */
export function rememberLayerImage(layerId: string, file: File) {
  const id = activeId()
  if (id) saveFileBlob(layerKey(id, layerId), { blob: file, name: file.name })
}

/**
 * Forgets a deleted layer's saved file.
 *
 * CAREFUL: the `blob:` url is NOT released here. Undo brings the layer back
 * with the SAME `imageUrl` in the document, so revoking it on delete would
 * leave the restored layer with no image until a reload. The urls are all
 * released together when the project is closed (`releaseObjectUrls`), which is
 * when the history is thrown away and nobody can go back any more.
 */
export function forgetLayerImage(layerId: string) {
  const id = activeId()
  if (!id) return
  deleteFileBlob(layerKey(id, layerId))
  // The map belongs to that photo: without it, it is of no use.
  deleteFileBlob(depthKey(id, layerId))
}

/**
 * Duplicates a layer's saved file under its copy's id (when pasting or
 * duplicating layers): without this the copy would lose its image on reload.
 */
export async function duplicateLayerImage(oldId: string, newId: string) {
  const id = activeId()
  if (!id) return
  const file = await loadFileBlob(layerKey(id, oldId))
  if (file) await saveFileBlob(layerKey(id, newId), file)
  // And its map, if it was already computed: the copy is the same photo.
  const mapa = await loadFileBlob(depthKey(id, oldId))
  if (mapa) await saveFileBlob(depthKey(id, newId), mapa)
}
