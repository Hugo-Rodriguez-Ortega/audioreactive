import { t } from '../i18n'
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
  pruneLayerFiles,
  renameProject,
  resolveFormat,
  saveProjectDoc,
  setActiveProjectId,
  type ProjectRecord,
  type SavedDoc,
} from './persist'
import { allNodes } from './tree'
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
 * Projects: what is stored and which one is open.
 *
 * This store only carries the LIST and the active one; the open project's
 * contents live in the main store (useStore) as always. Switching project =
 * saving the current one + hydrating the other.
 */
interface ProjectsState {
  activeId: string | null
  /**
   * The project whose document is ALREADY in the store. `activeId` is set
   * before reading it (the session's fonts and images need it during the load),
   * so it is no good for knowing whether the document can be touched: whatever
   * is assembled before this id arrives is overwritten by the load when it
   * lands.
   */
  loadedId: string | null
  list: ProjectRecord[]
  /** A project switch in progress: the UI locks so nothing is overwritten. */
  switching: boolean
  /** Why the work on screen is not reaching disk (or a project did not open). */
  saveError: string | null

  /** Restores at startup: it migrates the old if needed and opens the last one. */
  init: () => Promise<void>
  switchTo: (id: string) => Promise<void>
  /** The active project is being edited in another tab, so this one does not save. */
  openElsewhere: boolean
  /** Takes the project from the other tab, reopening it as last saved. */
  takeControl: () => Promise<void>
  createNew: () => Promise<void>
  duplicateActive: () => Promise<void>
  removeProject: (id: string) => Promise<void>
  rename: (id: string, name: string) => Promise<void>
  /** Keeps a synchronous copy of an edit that may not reach IndexedDB in time. */
  stash: (doc: SavedDoc) => void
  /** Saves the active project's document; `false` if it did not reach disk. */
  saveActive: (doc: SavedDoc, withThumbnail: boolean) => Promise<boolean>
  /** Packs the active project as an `.arproj` ready to download. */
  exportActive: () => Promise<{ blob: Blob; fileName: string } | null>
  /** Imports an `.arproj` as a new project and opens it. It throws if it is no good. */
  importFromFile: (file: File) => Promise<void>
}

const SAVE_FAILED =
  t('No se está guardando (¿disco lleno?). Exporta el proyecto antes de cerrar la pestaña.')
const OPEN_ELSEWHERE =
  t('Este proyecto está abierto en otra pestaña: lo que cambies aquí no se guarda.')

export function reportSaveError(error: unknown) {
  console.error('No se pudo guardar:', error)
  useProjects.setState({ saveError: SAVE_FAILED })
}

// IndexedDB writes are cut off when the page goes away; localStorage is not.
const STASH_KEY = 'audioreactive:unsaved:v1'

function takeStash(id: string): SavedDoc | null {
  try {
    const stash = JSON.parse(localStorage.getItem(STASH_KEY) ?? 'null')
    return stash?.id === id ? (stash.doc as SavedDoc) : null
  } catch {
    return null
  }
}

function dropStash() {
  try {
    localStorage.removeItem(STASH_KEY)
  } catch {
    // Nothing stashed either.
  }
}

let releaseLock: (() => void) | null = null

/**
 * One tab owns each project; a second one could overwrite it with stale content.
 * Resolves to `false` if another tab holds it, unless it is taken by `force`;
 * `onLost` is called if another tab takes it from this one.
 */
function claimProject(id: string, onLost: () => void, force = false): Promise<boolean> {
  releaseLock?.()
  releaseLock = null
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise((resolve) => {
    const options = force ? { steal: true } : { ifAvailable: true }
    navigator.locks
      .request(`audioreactive:project:${id}`, options, (lock) => {
        resolve(lock !== null)
        if (lock) return new Promise<void>((release) => (releaseLock = release))
      })
      .catch(onLost)
  })
}

/** The active project's document, as it is stored, read from the store. */
export function currentDoc(): SavedDoc {
  const s = useStore.getState()
  const stripUrls = (nodes: LayerNode[]): SavedDoc['layers'] =>
    nodes.map((node) =>
      node.kind === 'group'
        ? { ...node, children: stripUrls(node.children) as LayerNode[] }
        : (({ imageUrl: _url, ...rest }) => rest)(node),
    )
  return {
    // What is stored is marked with the version that wrote it: that is what
    // lets a future build know where to migrate it from.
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
    guides: s.guides,
  }
}

/**
 * A JPEG thumbnail of the canvas (for the project list).
 *
 * It goes through `toDataURL` (synchronous) and not through `toBlob` on
 * purpose: `toBlob`'s callback can NEVER arrive at certain moments (seen in
 * Chromium), and since the save waits for the thumbnail, a hang here silently
 * left the project unsaved.
 */
function captureThumbnail(): Blob | undefined {
  // With a layer isolated the canvas is not the piece: the previous one stays.
  if (useStore.getState().soloId) return undefined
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
    // An unreadable canvas: the project is saved all the same, just with no thumbnail.
    return undefined
  }
}

/**
 * Hydrates the main store (document + files) from a project. Returns the
 * document as it was just loaded, to tell later edits apart from it.
 */
async function openRecord(record: ProjectRecord): Promise<string> {
  // Saving a newer document with this build would silently drop what it does not know.
  if ((record.doc?.version ?? 0) > DOC_VERSION) {
    throw new Error(t('Este proyecto es de una versión más nueva de la aplicación.'))
  }

  // Copied layers point at files of the project being closed: pasting them into
  // another one would pick up whatever file shares the id.
  const clip = useStore.getState().clipboard
  if (clip?.kind === 'nodes' && allNodes(clip.nodes).some((n) => n.kind === 'layer' && n.imageUrl)) {
    useStore.setState({ clipboard: null })
  }

  // No carrying on playing the previous project's audio.
  audioEngine.pause()
  useStore.setState({ isPlaying: false })

  // The images and videos of the project being closed stop existing: their
  // `blob:` urls have to be released or the browser holds on to every file of
  // every project opened in this tab. It happens here and not when deleting each
  // layer because undo can bring them back while the project stays open; when
  // switching project, on the other hand, the whole history is thrown away.
  releaseObjectUrls(LAYER_URL_PREFIX)

  // And the registered fonts: the ids belong to THE PROJECT, so two projects
  // can use the same id for different fonts. Keeping the previous one's would
  // show the text in the wrong typeface, with no error at all.
  forgetFonts()

  // The stored document can come from an earlier version: it is raised to the
  // current one BEFORE anything is touched. If it is not recognisable, an empty
  // one is opened instead of blowing up at startup.
  const doc = migrateDoc<SavedDoc>(record.doc)
  const audio = await loadFileBlob(audioKey(record.id))

  /**
   * Hands a layer's stored depth map back to the engine.
   *
   * It is drawn onto a canvas because that is what `setDepthMap` expects (and
   * what the tests already use): a failure here cannot keep the project from
   * opening, so if the PNG cannot be read, it will simply be recomputed.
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
      // An unreadable map: let whoever needs it compute it again.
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
        // The stored depth map, if there is one: that way an already
        // calibrated project opens at once, with no recomputation and no model
        // download.
        if (imageUrl) await restaurarMapa(record.id, saved.id, imageUrl)
        return {
          ...saved,
          imageUrl,
          imageName: file ? saved.imageName : null,
        }
      }),
    )

  const layers = doc ? await restoreNodes(doc.layers as LayerNode[]) : []
  if (doc) {
    await pruneLayerFiles(record.id, new Set(allNodes(layers).map((n) => n.id)))
  }
  useStore.getState().hydrate({
    format: (doc && resolveFormat(FORMATS, doc)) ?? FORMATS[0],
    canvasColor: doc?.canvasColor ?? '#111118',
    // A project older than v9 does not carry it: switched on, like the new ones.
    autoGain: doc?.autoGain !== false,
    layers,
    selectedLayerId: doc?.selectedLayerId ?? layers[0]?.id ?? null,
    // `hydrate` sanitises them (and gives them factory values if the project is
    // older than v7), so passing them straight through is enough here.
    tempo: doc?.tempo,
    lfos: doc?.lfos,
    // No fonts if the project is older than v12; `hydrate` sanitises them.
    fonts: doc?.fonts,
    guides: doc?.guides,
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
    // Loading the track can take a while, with the document already editable.
    const loaded = JSON.stringify(currentDoc())
    // A project may have been saved in a browser that COULD read its track
    // (Safari opens AIFF and ALAC) and opened in one that cannot: the project is
    // restored all the same, and what fails is only the sound, said by name.
    try {
      await audioEngine.loadFile(audio.blob)
    } catch (error) {
      useStore.setState({
        audioName: null,
        audioError:
          error instanceof Error ? error.message : t('No se ha podido cargar el audio del proyecto.'),
      })
    }
    return loaded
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
    return JSON.stringify(currentDoc())
  }
}

export const useProjects = create<ProjectsState>((set, get) => {
  /** Only a project whose document is in the store can be written over. */
  const writable = () => {
    const { activeId, loadedId } = get()
    return activeId && activeId === loadedId ? activeId : null
  }
  let ownsLock = true

  /**
   * Saves the active project NOW (before switching or creating another). It
   * throws if it cannot, so the switch does not go ahead and lose the work.
   */
  const flush = async () => {
    const id = writable()
    if (!id || !ownsLock) return
    try {
      await saveProjectDoc(id, currentDoc(), captureThumbnail())
    } catch (error) {
      reportSaveError(error)
      throw error
    }
  }

  const refresh = async () => set({ list: await listProjects() })

  /** Opens a project and announces (`loadedId`) once its document is in. */
  const abrir = async (record: ProjectRecord, force = false) => {
    const previous = get().loadedId
    set({ loadedId: null })
    const lost = () => {
      if (get().loadedId !== record.id) return
      ownsLock = false
      set({ saveError: OPEN_ELSEWHERE, openElsewhere: true })
    }
    ownsLock = await claimProject(record.id, lost, force)
    let loaded: string
    try {
      loaded = await openRecord(record)
    } catch (error) {
      // The store still holds the previous project (or nothing): go back to it
      // so the autosave cannot write it over the one that failed.
      console.error('No se pudo abrir el proyecto:', error)
      set({ saveError: t('No se ha podido abrir «{0}».', record.name) })
      const back = previous && previous !== record.id ? await loadProject(previous) : null
      if (back) {
        setActiveProjectId(back.id)
        set({ activeId: back.id })
        await abrir(back)
        set({ saveError: t('No se ha podido abrir «{0}».', record.name) })
      }
      throw error
    }
    set({ loadedId: record.id, saveError: ownsLock ? null : OPEN_ELSEWHERE, openElsewhere: !ownsLock })
    // The autosave skips what changes while a project is opening.
    const now = currentDoc()
    if (JSON.stringify(now) !== loaded) await get().saveActive(now, false)
  }

  // `init` has side effects (it can CREATE a project): with StrictMode React's
  // effects run twice in development, so the promise is memoised for the second
  // call to reuse the first.
  let initPromise: Promise<void> | null = null

  return {
    activeId: null,
    loadedId: null,
    list: [],
    switching: false,
    saveError: null,
    openElsewhere: false,

    takeControl: async () => {
      const id = get().activeId
      if (!id || get().switching) return
      set({ switching: true })
      try {
        // From disk: this tab may hold an older copy than the other one saved.
        const record = await loadProject(id)
        if (record) await abrir(record, true)
      } finally {
        set({ switching: false })
      }
    },

    init: () =>
      (initPromise ??= (async () => {
        let list = await listProjects()
        if (list.length === 0) {
          // First time with projects: the old session becomes one.
          const migrated = await migrateLegacy()
          if (migrated) list = [migrated]
        }
        let record =
          list.find((r) => r.id === getActiveProjectId()) ?? list[0] ?? null
        if (!record) {
          record = await createProject(t('Sin título'))
          list = [record]
        }
        const unsaved = takeStash(record.id)
        if (unsaved) {
          record = { ...record, doc: unsaved }
          await saveProjectDoc(record.id, unsaved).then(dropStash, reportSaveError)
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
        const record = await createProject(t('Sin título'))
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
        // What is there is saved first: the copy must take the latest.
        await flush()
        const source = get().list.find((r) => r.id === id)
        const copy = await duplicateProject(id, t('{0} (copia)', source?.name ?? t('Proyecto')))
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
          // Deleting the open one: it moves to the most recent, or to a new empty one.
          const rest = await listProjects()
          let next = rest[0] ?? null
          if (!next) next = await createProject(t('Sin título'))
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
      // With the latest: the file must carry what is on screen, not the autosave.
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

    stash: (doc) => {
      const id = writable()
      if (!id || !ownsLock) return
      try {
        localStorage.setItem(STASH_KEY, JSON.stringify({ id, doc }))
      } catch {
        // Full: the normal save is still on its way.
      }
    },

    saveActive: async (doc, withThumbnail) => {
      const id = writable()
      // Nothing to write is not a failure: retrying would not change it.
      if (!id || !ownsLock) return true
      try {
        await saveProjectDoc(id, doc, withThumbnail ? captureThumbnail() : undefined)
      } catch (error) {
        reportSaveError(error)
        return false
      }
      // The list reflects the new `updatedAt` without rereading the whole database.
      dropStash()
      set({
        saveError: null,
        list: get().list
          .map((r) => (r.id === id ? { ...r, doc, updatedAt: Date.now() } : r))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      })
      return true
    },
  }
})
