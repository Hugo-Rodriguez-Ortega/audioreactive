import { t } from '../i18n'
/**
 * Local persistence: PROJECTS with their files.
 *
 * It all lives in IndexedDB: the `projects` store keeps each project (name,
 * dates, thumbnail and its document — format, colour, layer tree with its
 * effects), and the `files` store keeps the user's files (layer images/videos
 * and the audio) as Blobs, under keys prefixed with the project's:
 * `p:<project>:layer:<layer>` and `p:<project>:audio`. In localStorage only the
 * pointer to the active project remains (and the presets, which cut across
 * projects).
 *
 * Before projects existed, the document went to localStorage and the files
 * carried no prefix; `migrateLegacy` turns all of that into an «Sin título»
 * project without losing anything.
 */

import type { Format, LayerNode, Lfo, ProjectFont, Tempo } from './useStore'
import { migrateEffectChain } from './migrations'
import type { Guides } from './guides'

const DB_NAME = 'audioreactive'
const DB_VERSION = 2
const FILES = 'files'
const PROJECTS = 'projects'

// The pre-projects v2: the document in localStorage. For migrating only.
const LEGACY_DOC_KEY = 'audioreactive:doc:v2'
const ACTIVE_KEY = 'audioreactive:activeProject:v1'

/**
 * The tree as it is stored: without `imageUrl`, which is a `blob:` URL that
 * dies with the session (the image itself lives in IndexedDB, under its layer's
 * key).
 */
export type SavedNode = Omit<LayerNode, 'imageUrl'>

export interface SavedDoc {
  /**
   * The schema version it was written with (see `migrations.ts`). Absent in
   * documents from before versioning: they are treated as version 0.
   */
  version?: number
  formatId: string
  // The size travels apart from the id: a hand-made format is not in the list,
  // and with only the id it was lost on reload.
  formatWidth?: number
  formatHeight?: number
  canvasColor: string
  layers: SavedNode[]
  selectedLayerId: string | null
  audioName: string | null
  /**
   * The song's beat and the oscillators (since v7).
   *
   * Optional because a project saved earlier does not carry them; `migrateDoc`
   * fills them in when opening. And the beat is stored HERE, with the montage,
   * and not recomputed on load: that is what makes the project look the same
   * tomorrow even if the detector changes, and the exported video match the
   * preview.
   */
  tempo?: Tempo
  lfos?: Lfo[]
  /** Loudness auto-gain (since v9). Optional: old ones do not carry it. */
  autoGain?: boolean
  /**
   * The fonts the project uses (since v12).
   *
   * Only each one's ENTRY goes here (name, weight, whether it is embedded); the
   * embedded ones' bytes live in the file store under `fontKey`, just as a
   * layer's image lives outside the document and not inside it.
   */
  fonts?: ProjectFont[]
  /** Composition aids (since v24). */
  guides?: Guides
}

export interface ProjectMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

/** A complete project as it is stored in the `projects` store. */
export interface ProjectRecord extends ProjectMeta {
  doc: SavedDoc | null
  /** A JPEG thumbnail of the canvas for the project list. */
  thumbnail: Blob | null
}

/** An effect chain saved under a name, reusable across sessions. */
export interface Preset {
  id: string
  name: string
  effects: unknown[]
}

// v2: the chain's order started reading the other way (the first in the list is
// the last to apply), so v1 presets have to be reversed.
const PRESETS_KEY = 'audioreactive:presets:v2'
const PRESETS_KEY_V1 = 'audioreactive:presets:v1'

/**
 * The presets live in localStorage APART from the document, so they need the
 * same treatment when the schema changes: without this, every preset saved
 * before the multi-param model would silently stop applying, and those from
 * before the order change would apply backwards.
 */
export function loadPresets(): Preset[] {
  try {
    const actual = localStorage.getItem(PRESETS_KEY)
    if (actual) {
      const list = JSON.parse(actual) as Preset[]
      if (!Array.isArray(list)) return []
      return list.map((p) => ({ ...p, effects: migrateEffectChain(p.effects) }))
    }

    // Nothing under the new key: the old one is raised and stored already migrated.
    const previo = localStorage.getItem(PRESETS_KEY_V1)
    if (!previo) return []
    const list = JSON.parse(previo) as Preset[]
    if (!Array.isArray(list)) return []
    const migrados = list.map((p) => ({
      ...p,
      // Reversing the chain keeps the result of applying the preset.
      effects: migrateEffectChain(p.effects).reverse(),
    }))
    savePresets(migrados)
    try {
      localStorage.removeItem(PRESETS_KEY_V1)
    } catch {
      // If it cannot be deleted it makes no difference: the new key already takes priority.
    }
    return migrados
  } catch {
    return []
  }
}

export function savePresets(list: Preset[]) {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(list))
  } catch {
    // Quota full: the preset is lost, not the session.
  }
}

export interface SavedFile {
  blob: Blob
  name: string
}

// --- Database ---

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES)
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/**
 * One request in its own transaction. It settles when the transaction does, not
 * when the request does: a write can be aborted at commit time (full quota), and
 * every failure has to reach the caller or work is lost without a word.
 */
async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb()
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const req = fn(tx.objectStore(store))
      tx.oncomplete = () => resolve(req.result ?? null)
      tx.onerror = () => reject(tx.error ?? req.error)
      tx.onabort = () => reject(tx.error ?? req.error)
    })
  } finally {
    db.close()
  }
}

// --- Files (the `files` store) ---

/** Keys prefixed with the owning project's. */
export type FileKey =
  | `p:${string}:audio`
  | `p:${string}:layer:${string}`
  | `p:${string}:font:${string}`
  | `p:${string}:depth:${string}`

export const audioKey = (projectId: string): FileKey => `p:${projectId}:audio`
export const layerKey = (projectId: string, layerId: string): FileKey =>
  `p:${projectId}:layer:${layerId}`
/**
 * An embedded font's bytes.
 *
 * They go into the same store as the images and the audio, and not into a
 * separate one, because they are exactly the same thing: a user file belonging
 * to THIS project. With the same prefixed key they get everything that already
 * works for free — deleting the project deletes them, duplicating it copies
 * them and the `.arproj` packs them.
 */
export const fontKey = (projectId: string, fontId: string): FileKey =>
  `p:${projectId}:font:${fontId}`

/**
 * A photo layer's already computed depth MAP.
 *
 * It is not a user file, but it is stored just like one: computing it costs a
 * few seconds and, the first time each session, downloading 50 MB of model.
 * Stored, an already calibrated project opens at once and offline — and, like
 * every key prefixed with the project's, it is deleted, duplicated and packed
 * into the `.arproj` with nothing else written.
 */
export const depthKey = (projectId: string, layerId: string): FileKey =>
  `p:${projectId}:depth:${layerId}`

export function saveFileBlob(key: FileKey, file: SavedFile) {
  return withStore(FILES, 'readwrite', (s) => s.put(file, key))
}

export function loadFileBlob(key: FileKey) {
  return withStore<SavedFile>(FILES, 'readonly', (s) => s.get(key))
}

export function deleteFileBlob(key: FileKey) {
  return withStore(FILES, 'readwrite', (s) => s.delete(key))
}

/** All of a project's file keys (for deleting or duplicating it). */
export async function listProjectFileKeys(projectId: string): Promise<FileKey[]> {
  const keys = await withStore<IDBValidKey[]>(FILES, 'readonly', (s) => s.getAllKeys())
  const prefix = `p:${projectId}:`
  return (keys ?? []).filter(
    (k): k is FileKey => typeof k === 'string' && k.startsWith(prefix),
  )
}

// --- Projects (the `projects` store) ---

const newId = () =>
  `pr${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

export function getActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function setActiveProjectId(id: string) {
  try {
    localStorage.setItem(ACTIVE_KEY, id)
  } catch {
    // With no localStorage the app carries on; it will just open the most recent one on return.
  }
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const all = await withStore<ProjectRecord[]>(PROJECTS, 'readonly', (s) => s.getAll())
  // The most recent on top, as in any "open project" list.
  return (all ?? []).sort((a, b) => b.updatedAt - a.updatedAt)
}

export function loadProject(id: string) {
  return withStore<ProjectRecord>(PROJECTS, 'readonly', (s) => s.get(id))
}

export async function createProject(name: string): Promise<ProjectRecord> {
  const now = Date.now()
  const record: ProjectRecord = {
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
    doc: null,
    thumbnail: null,
  }
  await withStore(PROJECTS, 'readwrite', (s) => s.put(record, record.id))
  return record
}

/**
 * Changes a stored project, reading and writing in ONE transaction: with two, a
 * rename and an autosave undid each other, and a save could bring a deleted
 * project back.
 */
async function updateProject(id: string, change: (record: ProjectRecord) => ProjectRecord) {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS, 'readwrite')
      const store = tx.objectStore(PROJECTS)
      const req = store.get(id) as IDBRequest<ProjectRecord | undefined>
      req.onsuccess = () => {
        if (req.result) store.put(change(req.result), id)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? req.error)
      tx.onabort = () => reject(tx.error ?? req.error)
    })
  } finally {
    db.close()
  }
}

/** Stores a project's document (and the thumbnail, if one comes). */
export function saveProjectDoc(id: string, doc: SavedDoc, thumbnail?: Blob) {
  return updateProject(id, (record) => ({
    ...record,
    doc,
    updatedAt: Date.now(),
    thumbnail: thumbnail ?? record.thumbnail,
  }))
}

export function renameProject(id: string, name: string) {
  return updateProject(id, (record) => ({ ...record, name, updatedAt: Date.now() }))
}

/** Deletes the project AND all its files. */
export async function deleteProject(id: string) {
  await withStore(PROJECTS, 'readwrite', (s) => s.delete(id))
  for (const key of await listProjectFileKeys(id)) {
    await deleteFileBlob(key)
  }
}

/**
 * Deletes the layer files whose layer is no longer in the document. It runs on
 * open, when there is no history left that could bring a deleted layer back.
 */
export async function pruneLayerFiles(projectId: string, layerIds: ReadonlySet<string>) {
  const prefix = `p:${projectId}:`
  for (const key of await listProjectFileKeys(projectId)) {
    const [kind, ...id] = key.slice(prefix.length).split(':')
    if ((kind === 'layer' || kind === 'depth') && !layerIds.has(id.join(':'))) {
      await deleteFileBlob(key)
    }
  }
}

/** A complete copy of a project: document, thumbnail and files. */
export async function duplicateProject(id: string, name: string): Promise<ProjectRecord | null> {
  const source = await loadProject(id)
  if (!source) return null
  const now = Date.now()
  const copy: ProjectRecord = {
    ...source,
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
  }
  await withStore(PROJECTS, 'readwrite', (s) => s.put(copy, copy.id))
  const prefix = `p:${id}:`
  for (const key of await listProjectFileKeys(id)) {
    const file = await loadFileBlob(key)
    if (file) {
      await saveFileBlob(`p:${copy.id}:${key.slice(prefix.length)}` as FileKey, file)
    }
  }
  return copy
}

// --- Migrating the pre-projects session ---

/**
 * Turns the old session (document in localStorage, files with no prefix) into
 * an «Sin título» project. It returns the project, or `null` if there was
 * nothing to migrate. Idempotent: when it finishes it deletes the old
 * remains.
 */
export async function migrateLegacy(): Promise<ProjectRecord | null> {
  let doc: SavedDoc | null = null
  try {
    const raw = localStorage.getItem(LEGACY_DOC_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SavedDoc
      if (Array.isArray(parsed.layers)) doc = parsed
    }
  } catch {
    doc = null
  }

  const keys = await withStore<IDBValidKey[]>(FILES, 'readonly', (s) => s.getAllKeys())
  const legacyKeys = (keys ?? []).filter(
    (k): k is string => typeof k === 'string' && !k.startsWith('p:'),
  )
  if (!doc && legacyKeys.length === 0) return null

  const record = await createProject(t('Sin título'))
  if (doc) await saveProjectDoc(record.id, doc)

  // The old files take on the new project's prefix: 'audio' → 'p:<id>:audio',
  // 'layer:X' → 'p:<id>:layer:X'.
  for (const key of legacyKeys) {
    const file = await withStore<SavedFile>(FILES, 'readonly', (s) => s.get(key))
    if (file) await saveFileBlob(`p:${record.id}:${key}` as FileKey, file)
    await withStore(FILES, 'readwrite', (s) => s.delete(key))
  }
  try {
    localStorage.removeItem(LEGACY_DOC_KEY)
  } catch {
    // It makes no difference: if it remains, the next migration will find no
    // files and the document is no longer used.
  }
  return (await loadProject(record.id)) ?? record
}

/**
 * Rebuilds the stored format: the catalogue's if the id still exists, and
 * otherwise a custom one with the stored dimensions.
 */
export function resolveFormat(formats: Format[], doc: SavedDoc): Format | null {
  const conocido = formats.find((f) => f.id === doc.formatId)
  if (conocido) return conocido
  if (doc.formatWidth && doc.formatHeight) {
    return {
      id: 'custom',
      label: t('Personalizado'),
      width: doc.formatWidth,
      height: doc.formatHeight,
    }
  }
  return null
}
