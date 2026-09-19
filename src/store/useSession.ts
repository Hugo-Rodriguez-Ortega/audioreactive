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

const SAVE_DELAY = 400 // ms de calma antes de guardar (arrastrar un slider dispara muchos cambios)
const THUMB_EVERY = 5000 // ms mínimos entre capturas de miniatura (toBlob no es gratis)

/**
 * Restaura el último proyecto al arrancar y va guardando el activo solo.
 *
 * Devuelve `true` cuando ya ha terminado de restaurar: hasta entonces NO se
 * guarda, o el estado inicial vacío pisaría lo guardado antes de cargarlo.
 */
export function useSession(): boolean {
  const [restored, setRestored] = useState(false)

  useEffect(() => {
    let cancelled = false
    useProjects
      .getState()
      .init()
      .catch((error) => {
        // Sin persistencia (modo privado, cuota…) la app tiene que funcionar
        // igual: se trabaja en memoria y no se guarda.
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
    Las fuentes que el documento dice usar se cargan solas, aquí.

    Va junto al autoguardado y no en un componente porque es lo mismo que hace
    este módulo: sostener lo que el documento necesita de fuera del documento.
    Cubre las tres entradas de una fuente —abrir un proyecto, crear una capa de
    texto y elegir una fuente nueva— con una sola suscripción.
  */
  useEffect(() => {
    if (!restored) return
    return watchProjectFonts()
  }, [restored])

  // Autoguardado del documento (con espera, para no escribir en cada fotograma).
  useEffect(() => {
    if (!restored) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastSaved = ''
    let lastThumb = 0
    const unsubscribe = useStore.subscribe(() => {
      // El store cambia también por cosas que no son del documento (posición
      // del audio, progreso del export…): solo se reacciona si cambió el doc.
      const doc = currentDoc()
      const json = JSON.stringify(doc)
      if (json === lastSaved) return
      lastSaved = json
      clearTimeout(timer)
      timer = setTimeout(() => {
        // Al cambiar de proyecto, `switchTo` guarda él mismo antes de abrir el
        // otro: un guardado pendiente a mitad de cambio no debe disparar.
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

/** Id del proyecto activo (o `null` si aún no se ha restaurado nada). */
const activeId = () => useProjects.getState().activeId

/** Guarda el audio elegido en el proyecto activo. */
export function rememberAudio(file: File) {
  const id = activeId()
  if (id) saveFileBlob(audioKey(id), { blob: file, name: file.name })
}

/**
 * Guarda cada mapa de profundidad recién calculado en su capa.
 *
 * Se engancha una sola vez, al cargar el módulo: `depth.ts` avisa con la URL de
 * la foto y aquí se busca de qué capa es. Si el proyecto cambia a mitad de
 * cálculo, la capa ya no se encuentra y no se guarda nada — se recalculará.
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

/** Guarda la imagen de una capa en el proyecto activo. */
export function rememberLayerImage(layerId: string, file: File) {
  const id = activeId()
  if (id) saveFileBlob(layerKey(id, layerId), { blob: file, name: file.name })
}

/**
 * Olvida el fichero guardado de una capa borrada.
 *
 * OJO: aquí NO se suelta la url `blob:`. Deshacer resucita la capa con la MISMA
 * `imageUrl` en el documento, así que revocarla al borrar dejaría la capa
 * restaurada sin imagen hasta recargar. Las urls se sueltan todas juntas al
 * cerrar el proyecto (`releaseObjectUrls`), que es cuando el historial se tira
 * y ya nadie puede volver atrás.
 */
export function forgetLayerImage(layerId: string) {
  const id = activeId()
  if (!id) return
  deleteFileBlob(layerKey(id, layerId))
  // El mapa es de esa foto: sin ella no sirve de nada.
  deleteFileBlob(depthKey(id, layerId))
}

/**
 * Duplica el fichero guardado de una capa bajo el id de su copia (al pegar o
 * duplicar capas): sin esto la copia perdería su imagen al recargar.
 */
export async function duplicateLayerImage(oldId: string, newId: string) {
  const id = activeId()
  if (!id) return
  const file = await loadFileBlob(layerKey(id, oldId))
  if (file) await saveFileBlob(layerKey(id, newId), file)
  // Y su mapa, si ya estaba calculado: la copia es la misma foto.
  const mapa = await loadFileBlob(depthKey(id, oldId))
  if (mapa) await saveFileBlob(depthKey(id, newId), mapa)
}
