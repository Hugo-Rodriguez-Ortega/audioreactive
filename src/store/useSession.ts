import { useEffect, useState } from 'react'
import { useStore, FORMATS, isGroup, type LayerNode } from './useStore'
import { audioEngine } from '../engine/audio'
import {
  clearDoc,
  clearFileBlobs,
  deleteFileBlob,
  loadDoc,
  loadFileBlob,
  resolveFormat,
  saveDoc,
  saveFileBlob,
} from './persist'

/** Quita las URLs `blob:` de todo el árbol antes de serializarlo. */
const stripUrls = (nodes: LayerNode[]): unknown[] =>
  nodes.map((node) =>
    isGroup(node)
      ? { ...node, children: stripUrls(node.children) }
      : (({ imageUrl: _url, ...rest }) => rest)(node),
  )

const SAVE_DELAY = 400 // ms de calma antes de guardar (arrastrar un slider dispara muchos cambios)

/**
 * Restaura la sesión anterior al arrancar y la va guardando sola.
 *
 * Devuelve `true` cuando ya ha terminado de restaurar: hasta entonces NO se
 * guarda, o el estado inicial vacío pisaría lo guardado antes de cargarlo.
 */
export function useSession(): boolean {
  const [restored, setRestored] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function restore() {
      const doc = loadDoc()
      const audio = await loadFileBlob('audio')

      if (doc) {
        // Cada capa recupera su imagen y estrena URL: las `blob:` de la sesión
        // anterior murieron con ella. Los grupos solo bajan a sus hijos.
        const restoreNodes = async (nodes: LayerNode[]): Promise<LayerNode[]> =>
          Promise.all(
            nodes.map(async (saved) => {
              if (isGroup(saved)) {
                return { ...saved, children: await restoreNodes(saved.children) }
              }
              const file = await loadFileBlob(`layer:${saved.id}`)
              return {
                ...saved,
                imageUrl: file ? URL.createObjectURL(file.blob) : null,
                imageName: file ? saved.imageName : null,
              }
            }),
          )
        const layers = await restoreNodes(doc.layers as LayerNode[])
        if (cancelled) return
        useStore.getState().hydrate({
          format: resolveFormat(FORMATS, doc) ?? FORMATS[0],
          canvasColor: doc.canvasColor,
          layers,
          selectedLayerId: doc.selectedLayerId ?? layers[0]?.id ?? null,
        })
      }
      if (cancelled) return
      if (audio) {
        audioEngine.loadFile(audio.blob)
        useStore.setState({ audioName: audio.name })
      }
      setRestored(true)
    }

    restore()
    return () => {
      cancelled = true
    }
  }, [])

  // Autoguardado del documento (con espera, para no escribir en cada fotograma).
  useEffect(() => {
    if (!restored) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastSaved = ''
    const unsubscribe = useStore.subscribe((state) => {
      // El store cambia también por cosas que no son del documento (posición
      // del audio, progreso del export…): solo se reacciona si cambió el doc.
      const json = JSON.stringify({
        formatId: state.format.id,
        formatWidth: state.format.width,
        formatHeight: state.format.height,
        canvasColor: state.canvasColor,
        // `imageUrl` no se guarda: se reconstruye del blob al restaurar.
        layers: stripUrls(state.layers),
        selectedLayerId: state.selectedLayerId,
        audioName: state.audioName,
      })
      if (json === lastSaved) return
      lastSaved = json
      clearTimeout(timer)
      timer = setTimeout(() => saveDoc(JSON.parse(json)), SAVE_DELAY)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [restored])

  return restored
}

/** Guarda el audio elegido para la próxima sesión. */
export function rememberAudio(file: File) {
  saveFileBlob('audio', { blob: file, name: file.name })
}

/** Guarda la imagen de una capa para la próxima sesión. */
export function rememberLayerImage(layerId: string, file: File) {
  saveFileBlob(`layer:${layerId}`, { blob: file, name: file.name })
}

export function forgetLayerImage(layerId: string) {
  deleteFileBlob(`layer:${layerId}`)
}

/** Borra la sesión guardada (documento + ficheros). */
export async function clearSession() {
  clearDoc()
  await clearFileBlobs()
}
