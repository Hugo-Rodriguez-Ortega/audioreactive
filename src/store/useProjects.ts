import { create } from 'zustand'
import { audioEngine } from '../engine/audio'
import { engineRef } from '../engine/VisualEngine'
import { useStore, FORMATS, type LayerNode } from './useStore'
import {
  audioKey,
  createProject,
  deleteProject,
  duplicateProject,
  getActiveProjectId,
  depthKey,
  layerKey,
  listProjects,
  loadFileBlob,
  loadProject,
  migrateLegacy,
  renameProject,
  resolveFormat,
  saveProjectDoc,
  setActiveProjectId,
  type ProjectRecord,
  type SavedDoc,
} from './persist'
import { exportProjectFile, importProjectFile, projectFileName } from './projectFile'
import { migrateDoc, DOC_VERSION } from './migrations'
import { setDepthMap } from '../engine/depth'
import { forgetFonts } from '../fonts'
import {
  LAYER_URL_PREFIX,
  adoptObjectUrl,
  layerUrlKey,
  releaseObjectUrls,
} from './objectUrls'

/**
 * Proyectos: qué hay guardado y cuál está abierto.
 *
 * Este store solo lleva la LISTA y el activo; el contenido del proyecto
 * abierto vive en el store principal (useStore) como siempre. Cambiar de
 * proyecto = guardar el actual + hidratar el otro.
 */
interface ProjectsState {
  activeId: string | null
  /**
   * El proyecto cuyo documento YA está en el store. `activeId` se marca antes
   * de leerlo (las fuentes y las imágenes de la sesión lo necesitan durante la
   * carga), así que no sirve para saber si se puede tocar el documento: lo que
   * se monte antes de que llegue este id lo pisa la carga al aterrizar.
   */
  loadedId: string | null
  list: ProjectRecord[]
  /** Cambio de proyecto en marcha: la UI se bloquea para no pisar nada. */
  switching: boolean

  /** Restaura al arrancar: migra lo antiguo si hace falta y abre el último. */
  init: () => Promise<void>
  switchTo: (id: string) => Promise<void>
  createNew: () => Promise<void>
  duplicateActive: () => Promise<void>
  removeProject: (id: string) => Promise<void>
  rename: (id: string, name: string) => Promise<void>
  /** Guarda el documento del proyecto activo (lo llama el autoguardado). */
  saveActive: (doc: SavedDoc, withThumbnail: boolean) => Promise<void>
  /** Empaqueta el proyecto activo como `.arproj` listo para descargar. */
  exportActive: () => Promise<{ blob: Blob; fileName: string } | null>
  /** Importa un `.arproj` como proyecto nuevo y lo abre. Lanza si no vale. */
  importFromFile: (file: File) => Promise<void>
}

/** El documento del proyecto activo, tal como se guarda, leído del store. */
export function currentDoc(): SavedDoc {
  const s = useStore.getState()
  const stripUrls = (nodes: LayerNode[]): SavedDoc['layers'] =>
    nodes.map((node) =>
      node.kind === 'group'
        ? { ...node, children: stripUrls(node.children) as LayerNode[] }
        : (({ imageUrl: _url, ...rest }) => rest)(node),
    )
  return {
    // Lo que se guarda queda marcado con la versión que lo escribió: es lo que
    // permite que una build futura sepa por dónde migrarlo.
    version: DOC_VERSION,
    formatId: s.format.id,
    formatWidth: s.format.width,
    formatHeight: s.format.height,
    canvasColor: s.canvasColor,
    autoGain: s.autoGain,
    layers: stripUrls(s.layers),
    selectedLayerId: s.selectedLayerId,
    audioName: s.audioName,
    tempo: s.tempo,
    lfos: s.lfos,
    fonts: s.fonts,
  }
}

/**
 * Miniatura JPEG del lienzo (para la lista de proyectos).
 *
 * Va por `toDataURL` (síncrono) y no por `toBlob` a propósito: el callback de
 * `toBlob` puede no llegar NUNCA en según qué momentos (visto en Chromium), y
 * como el guardado espera la miniatura, un cuelgue aquí dejaba el proyecto sin
 * guardar en silencio.
 */
function captureThumbnail(): Blob | undefined {
  const canvas = engineRef.current?.app.canvas
  if (!canvas || canvas.width === 0) return undefined
  const w = 320
  const h = Math.max(1, Math.round((320 * canvas.height) / canvas.width))
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx) return undefined
  ctx.drawImage(canvas, 0, 0, w, h)
  try {
    const dataUrl = out.toDataURL('image/jpeg', 0.75)
    const bytes = atob(dataUrl.split(',')[1])
    const buffer = new Uint8Array(bytes.length)
    for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i)
    return new Blob([buffer], { type: 'image/jpeg' })
  } catch {
    // Lienzo no legible: el proyecto se guarda igual, solo que sin miniatura.
    return undefined
  }
}

/** Hidrata el store principal (documento + ficheros) desde un proyecto. */
async function openRecord(record: ProjectRecord) {
  // Nada de seguir sonando el audio del proyecto anterior.
  audioEngine.pause()
  useStore.setState({ isPlaying: false })

  // Las imágenes y vídeos del proyecto que se cierra dejan de existir: hay que
  // soltar sus urls `blob:` o el navegador retiene todos los ficheros de todos
  // los proyectos abiertos en esta pestaña. Se hace aquí y no al borrar cada
  // capa porque deshacer puede resucitarlas mientras el proyecto siga abierto;
  // al cambiar de proyecto, en cambio, el historial se tira entero.
  releaseObjectUrls(LAYER_URL_PREFIX)

  // Y las fuentes registradas: los ids son DEL PROYECTO, así que dos proyectos
  // pueden usar el mismo id para fuentes distintas. Quedarse con las del
  // anterior enseñaría el texto con la letra equivocada, sin ningún error.
  forgetFonts()

  // El documento guardado puede venir de una versión anterior: se sube a la
  // actual ANTES de tocar nada. Si no es reconocible se abre vacío en vez de
  // reventar al arrancar.
  const doc = migrateDoc<SavedDoc>(record.doc)
  const audio = await loadFileBlob(audioKey(record.id))

  /**
   * Devuelve al motor el mapa de profundidad guardado de una capa.
   *
   * Se dibuja en un lienzo porque es lo que espera `setDepthMap` (y lo que ya
   * usan los tests): un fallo aquí no puede impedir abrir el proyecto, así que
   * si el PNG no se puede leer, simplemente se recalculará.
   */
  const restaurarMapa = async (proyecto: string, capa: string, url: string) => {
    const guardado = await loadFileBlob(depthKey(proyecto, capa))
    if (!guardado) return
    try {
      const bitmap = await createImageBitmap(guardado.blob)
      const lienzo = document.createElement('canvas')
      lienzo.width = bitmap.width
      lienzo.height = bitmap.height
      lienzo.getContext('2d')!.drawImage(bitmap, 0, 0)
      bitmap.close()
      setDepthMap(url, lienzo)
    } catch {
      // Mapa ilegible: que lo calcule otra vez quien lo necesite.
    }
  }

  const restoreNodes = async (nodes: LayerNode[]): Promise<LayerNode[]> =>
    Promise.all(
      nodes.map(async (saved) => {
        if (saved.kind === 'group') {
          return { ...saved, children: await restoreNodes(saved.children) }
        }
        const file = await loadFileBlob(layerKey(record.id, saved.id))
        const imageUrl = file
          ? adoptObjectUrl(layerUrlKey(saved.id), URL.createObjectURL(file.blob))
          : null
        // El mapa de profundidad guardado, si lo hay: así un proyecto ya
        // calibrado se abre al momento, sin recalcular ni descargar el modelo.
        if (imageUrl) await restaurarMapa(record.id, saved.id, imageUrl)
        return {
          ...saved,
          imageUrl,
          imageName: file ? saved.imageName : null,
        }
      }),
    )

  const layers = doc ? await restoreNodes(doc.layers as LayerNode[]) : []
  useStore.getState().hydrate({
    format: (doc && resolveFormat(FORMATS, doc)) ?? FORMATS[0],
    canvasColor: doc?.canvasColor ?? '#111118',
    // Un proyecto anterior a la v9 no lo trae: activado, como los nuevos.
    autoGain: doc?.autoGain !== false,
    layers,
    selectedLayerId: doc?.selectedLayerId ?? layers[0]?.id ?? null,
    // `hydrate` los sanea (y les pone valores de fábrica si el proyecto es
    // anterior a la v7), así que aquí basta con pasarlos tal cual.
    tempo: doc?.tempo,
    lfos: doc?.lfos,
    // Sin fuentes si el proyecto es anterior a la v12; `hydrate` las sanea.
    fonts: doc?.fonts,
  })

  if (audio) {
    useStore.setState({
      audioName: audio.name,
      audioError: null,
      loopEnabled: false,
      loopStart: 0,
      loopEnd: null,
      duration: 0,
    })
    // Un proyecto puede haberse guardado en un navegador que SÍ leía su pista
    // (Safari abre AIFF y ALAC) y abrirse en otro que no: el proyecto se
    // restaura igual, y lo que falla es sólo el sonido, dicho por su nombre.
    try {
      await audioEngine.loadFile(audio.blob)
    } catch (error) {
      useStore.setState({
        audioName: null,
        audioError:
          error instanceof Error ? error.message : 'No se ha podido cargar el audio del proyecto.',
      })
    }
  } else {
    audioEngine.clear()
    useStore.setState({
      audioName: null,
      audioError: null,
      loopEnabled: false,
      loopStart: 0,
      loopEnd: null,
      duration: 0,
    })
  }
}

export const useProjects = create<ProjectsState>((set, get) => {
  /** Guarda el proyecto activo AHORA (antes de cambiar o crear otro). */
  const flush = async () => {
    const id = get().activeId
    if (!id) return
    await saveProjectDoc(id, currentDoc(), captureThumbnail())
  }

  const refresh = async () => set({ list: await listProjects() })

  /** Abre un proyecto y avisa (`loadedId`) cuando su documento ya está dentro. */
  const abrir = async (record: ProjectRecord) => {
    set({ loadedId: null })
    await openRecord(record)
    set({ loadedId: record.id })
  }

  // `init` tiene efectos (puede CREAR un proyecto): con StrictMode los
  // efectos de React corren dos veces en desarrollo, así que se memoriza la
  // promesa para que la segunda llamada reutilice la primera.
  let initPromise: Promise<void> | null = null

  return {
    activeId: null,
    loadedId: null,
    list: [],
    switching: false,

    init: () =>
      (initPromise ??= (async () => {
        let list = await listProjects()
        if (list.length === 0) {
          // Primera vez con proyectos: la sesión antigua se convierte en uno.
          const migrated = await migrateLegacy()
          if (migrated) list = [migrated]
        }
        let record =
          list.find((r) => r.id === getActiveProjectId()) ?? list[0] ?? null
        if (!record) {
          record = await createProject('Sin título')
          list = [record]
        }
        setActiveProjectId(record.id)
        set({ activeId: record.id, list })
        await abrir(record)
      })()),

    switchTo: async (id) => {
      if (id === get().activeId || get().switching) return
      const record = await loadProject(id)
      if (!record) return
      set({ switching: true })
      try {
        await flush()
        setActiveProjectId(id)
        set({ activeId: id })
        await abrir(record)
        await refresh()
      } finally {
        set({ switching: false })
      }
    },

    createNew: async () => {
      if (get().switching) return
      set({ switching: true })
      try {
        await flush()
        const record = await createProject('Sin título')
        setActiveProjectId(record.id)
        set({ activeId: record.id })
        await abrir(record)
        await refresh()
      } finally {
        set({ switching: false })
      }
    },

    duplicateActive: async () => {
      const id = get().activeId
      if (!id || get().switching) return
      set({ switching: true })
      try {
        // Primero se guarda lo que hay: la copia debe llevarse lo último.
        await flush()
        const source = get().list.find((r) => r.id === id)
        const copy = await duplicateProject(id, `${source?.name ?? 'Proyecto'} (copia)`)
        if (copy) {
          setActiveProjectId(copy.id)
          set({ activeId: copy.id })
          await abrir(copy)
        }
        await refresh()
      } finally {
        set({ switching: false })
      }
    },

    removeProject: async (id) => {
      if (get().switching) return
      set({ switching: true })
      try {
        await deleteProject(id)
        if (get().activeId === id) {
          // Borrar el abierto: se pasa al más reciente, o a uno nuevo vacío.
          const rest = await listProjects()
          let next = rest[0] ?? null
          if (!next) next = await createProject('Sin título')
          setActiveProjectId(next.id)
          set({ activeId: next.id })
          await abrir(next)
        }
        await refresh()
      } finally {
        set({ switching: false })
      }
    },

    rename: async (id, name) => {
      const clean = name.trim()
      if (!clean) return
      await renameProject(id, clean)
      await refresh()
    },

    exportActive: async () => {
      const id = get().activeId
      if (!id) return null
      // Con lo último: el fichero debe llevar lo que se ve, no el autoguardado.
      await flush()
      const blob = await exportProjectFile(id)
      if (!blob) return null
      const record = get().list.find((r) => r.id === id)
      return { blob, fileName: projectFileName(record?.name ?? 'proyecto') }
    },

    importFromFile: async (file) => {
      if (get().switching) return
      set({ switching: true })
      try {
        await flush()
        const record = await importProjectFile(file)
        setActiveProjectId(record.id)
        set({ activeId: record.id })
        await abrir(record)
        await refresh()
      } finally {
        set({ switching: false })
      }
    },

    saveActive: async (doc, withThumbnail) => {
      const id = get().activeId
      if (!id) return
      await saveProjectDoc(id, doc, withThumbnail ? captureThumbnail() : undefined)
      // La lista refleja el `updatedAt` nuevo sin releer toda la base.
      set({
        list: get().list
          .map((r) => (r.id === id ? { ...r, doc, updatedAt: Date.now() } : r))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      })
    },
  }
})
