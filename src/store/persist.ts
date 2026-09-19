/**
 * Persistencia local: PROYECTOS con sus ficheros.
 *
 * Todo vive en IndexedDB: el almacén `projects` guarda cada proyecto (nombre,
 * fechas, miniatura y su documento — formato, color, árbol de capas con sus
 * efectos), y el almacén `files` los ficheros del usuario (imágenes/vídeos de
 * capa y el audio) como Blob, con claves con el prefijo del proyecto:
 * `p:<proyecto>:layer:<capa>` y `p:<proyecto>:audio`. En localStorage solo
 * queda el puntero al proyecto activo (y los presets, que son transversales).
 *
 * Antes de existir los proyectos, el documento iba a localStorage y los
 * ficheros sin prefijo; `migrateLegacy` convierte todo aquello en un proyecto
 * "Sin título" sin perder nada.
 */

import type { Format, LayerNode, Lfo, ProjectFont, Tempo } from './useStore'
import { migrateEffectChain } from './migrations'

const DB_NAME = 'audioreactive'
const DB_VERSION = 2
const FILES = 'files'
const PROJECTS = 'projects'

// v2 previa a proyectos: el documento en localStorage. Solo para migrar.
const LEGACY_DOC_KEY = 'audioreactive:doc:v2'
const ACTIVE_KEY = 'audioreactive:activeProject:v1'

/**
 * El árbol tal como se guarda: sin `imageUrl`, que es una URL `blob:` que muere
 * con la sesión (la imagen en sí vive en IndexedDB, con la clave de su capa).
 */
export type SavedNode = Omit<LayerNode, 'imageUrl'>

export interface SavedDoc {
  /**
   * Versión del esquema con la que se escribió (ver `migrations.ts`). Ausente
   * en los documentos anteriores al versionado: se tratan como versión 0.
   */
  version?: number
  formatId: string
  // El tamaño va aparte del id: un formato a mano no está en la lista, y con
  // solo el id se perdía al recargar.
  formatWidth?: number
  formatHeight?: number
  canvasColor: string
  layers: SavedNode[]
  selectedLayerId: string | null
  audioName: string | null
  /**
   * Pulso de la canción y osciladores (desde la v7).
   *
   * Opcionales porque un proyecto guardado antes no los trae; `migrateDoc` los
   * rellena al abrirlo. Y el pulso se guarda AQUÍ, con el montaje, y no se
   * recalcula al cargar: es lo que hace que el proyecto se vea igual mañana
   * aunque el detector cambie, y que el vídeo exportado coincida con la
   * previsualización.
   */
  tempo?: Tempo
  lfos?: Lfo[]
  /** Auto-gain por sonoridad (desde la v9). Opcional: los viejos no lo traen. */
  autoGain?: boolean
  /**
   * Las fuentes que usa el proyecto (desde la v12).
   *
   * Aquí va solo la FICHA de cada una (nombre, peso, si está embebida); los
   * bytes de las embebidas viven en el almacén de ficheros con `fontKey`, igual
   * que la imagen de una capa vive fuera del documento y no dentro de él.
   */
  fonts?: ProjectFont[]
}

export interface ProjectMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

/** Un proyecto completo tal como se guarda en el almacén `projects`. */
export interface ProjectRecord extends ProjectMeta {
  doc: SavedDoc | null
  /** Miniatura JPEG del lienzo para la lista de proyectos. */
  thumbnail: Blob | null
}

/** Cadena de efectos guardada con nombre, reutilizable entre sesiones. */
export interface Preset {
  id: string
  name: string
  effects: unknown[]
}

// v2: el orden de la cadena pasó a leerse al revés (el primero de la lista es
// el último en aplicarse), así que los presets de la v1 hay que darles la vuelta.
const PRESETS_KEY = 'audioreactive:presets:v2'
const PRESETS_KEY_V1 = 'audioreactive:presets:v1'

/**
 * Los presets viven en localStorage APARTE del documento, así que necesitan el
 * mismo trato al cambiar el esquema: sin esto, todos los presets guardados
 * antes del modelo multi-parámetro dejarían de aplicarse en silencio, y los
 * anteriores al cambio de orden se aplicarían al revés.
 */
export function loadPresets(): Preset[] {
  try {
    const actual = localStorage.getItem(PRESETS_KEY)
    if (actual) {
      const list = JSON.parse(actual) as Preset[]
      if (!Array.isArray(list)) return []
      return list.map((p) => ({ ...p, effects: migrateEffectChain(p.effects) }))
    }

    // Nada en la clave nueva: se sube lo de la vieja y se guarda ya migrado.
    const previo = localStorage.getItem(PRESETS_KEY_V1)
    if (!previo) return []
    const list = JSON.parse(previo) as Preset[]
    if (!Array.isArray(list)) return []
    const migrados = list.map((p) => ({
      ...p,
      // Dar la vuelta a la cadena mantiene el resultado de aplicar el preset.
      effects: migrateEffectChain(p.effects).reverse(),
    }))
    savePresets(migrados)
    try {
      localStorage.removeItem(PRESETS_KEY_V1)
    } catch {
      // Si no se puede borrar da igual: la clave nueva ya tiene prioridad.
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
    // Cuota llena: se pierde el preset, no la sesión.
  }
}

export interface SavedFile {
  blob: Blob
  name: string
}

// --- Base de datos ---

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

async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  try {
    const db = await openDb()
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const req = fn(tx.objectStore(store))
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
      tx.oncomplete = () => db.close()
    })
  } catch {
    return null
  }
}

// --- Ficheros (almacén `files`) ---

/** Claves con el prefijo del proyecto dueño. */
export type FileKey =
  | `p:${string}:audio`
  | `p:${string}:layer:${string}`
  | `p:${string}:font:${string}`
  | `p:${string}:depth:${string}`

export const audioKey = (projectId: string): FileKey => `p:${projectId}:audio`
export const layerKey = (projectId: string, layerId: string): FileKey =>
  `p:${projectId}:layer:${layerId}`
/**
 * Los bytes de una fuente embebida.
 *
 * Van al mismo almacén que las imágenes y el audio, y no a uno aparte, porque
 * son exactamente lo mismo: un fichero del usuario que pertenece a ESTE
 * proyecto. Con la misma clave prefijada se llevan gratis lo que ya funciona —
 * borrar el proyecto los borra, duplicarlo los copia y el `.arproj` los empaqueta.
 */
export const fontKey = (projectId: string, fontId: string): FileKey =>
  `p:${projectId}:font:${fontId}`

/**
 * El MAPA de profundidad ya calculado de una capa de foto.
 *
 * No es un fichero del usuario, pero se guarda igual que uno: calcularlo cuesta
 * unos segundos y, la primera vez de cada sesión, descargar 50 MB de modelo.
 * Guardado, un proyecto ya calibrado se abre al momento y sin conexión — y,
 * como toda clave con el prefijo del proyecto, se borra, se duplica y se
 * empaqueta en el `.arproj` sin escribir nada más.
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

/** Todas las claves de fichero de un proyecto (para borrarlo o duplicarlo). */
export async function listProjectFileKeys(projectId: string): Promise<FileKey[]> {
  const keys = await withStore<IDBValidKey[]>(FILES, 'readonly', (s) => s.getAllKeys())
  const prefix = `p:${projectId}:`
  return (keys ?? []).filter(
    (k): k is FileKey => typeof k === 'string' && k.startsWith(prefix),
  )
}

// --- Proyectos (almacén `projects`) ---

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
    // Sin localStorage la app sigue; solo que al volver abrirá el más reciente.
  }
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const all = await withStore<ProjectRecord[]>(PROJECTS, 'readonly', (s) => s.getAll())
  // El más reciente arriba, como en cualquier lista de "abrir proyecto".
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

/** Guarda el documento de un proyecto (y la miniatura, si viene). */
export async function saveProjectDoc(id: string, doc: SavedDoc, thumbnail?: Blob) {
  const record = await loadProject(id)
  if (!record) return
  const updated: ProjectRecord = {
    ...record,
    doc,
    updatedAt: Date.now(),
    thumbnail: thumbnail ?? record.thumbnail,
  }
  await withStore(PROJECTS, 'readwrite', (s) => s.put(updated, id))
}

export async function renameProject(id: string, name: string) {
  const record = await loadProject(id)
  if (!record) return
  await withStore(PROJECTS, 'readwrite', (s) =>
    s.put({ ...record, name, updatedAt: Date.now() }, id),
  )
}

/** Borra el proyecto Y todos sus ficheros. */
export async function deleteProject(id: string) {
  await withStore(PROJECTS, 'readwrite', (s) => s.delete(id))
  for (const key of await listProjectFileKeys(id)) {
    await deleteFileBlob(key)
  }
}

/** Copia completa de un proyecto: documento, miniatura y ficheros. */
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

// --- Migración de la sesión previa a proyectos ---

/**
 * Convierte la sesión antigua (documento en localStorage, ficheros sin
 * prefijo) en un proyecto "Sin título". Devuelve el proyecto, o `null` si no
 * había nada que migrar. Idempotente: al terminar borra los restos antiguos.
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

  const record = await createProject('Sin título')
  if (doc) await saveProjectDoc(record.id, doc)

  // Los ficheros antiguos pasan a llevar el prefijo del proyecto nuevo:
  // 'audio' → 'p:<id>:audio', 'layer:X' → 'p:<id>:layer:X'.
  for (const key of legacyKeys) {
    const file = await withStore<SavedFile>(FILES, 'readonly', (s) => s.get(key))
    if (file) await saveFileBlob(`p:${record.id}:${key}` as FileKey, file)
    await withStore(FILES, 'readwrite', (s) => s.delete(key))
  }
  try {
    localStorage.removeItem(LEGACY_DOC_KEY)
  } catch {
    // Da igual: si queda, la próxima migración no encontrará ficheros y el
    // documento ya no se usa.
  }
  return (await loadProject(record.id)) ?? record
}

/**
 * Reconstruye el formato guardado: el del catálogo si el id sigue existiendo,
 * y si no uno a medida con las dimensiones guardadas.
 */
export function resolveFormat(formats: Format[], doc: SavedDoc): Format | null {
  const conocido = formats.find((f) => f.id === doc.formatId)
  if (conocido) return conocido
  if (doc.formatWidth && doc.formatHeight) {
    return {
      id: 'custom',
      label: 'Personalizado',
      width: doc.formatWidth,
      height: doc.formatHeight,
    }
  }
  return null
}
