/**
 * Persistencia de la sesión.
 *
 * El "documento" (formato, color y cadena de efectos) es JSON pequeño y va a
 * localStorage. Los ficheros del usuario (imagen y audio) van a IndexedDB como
 * Blob: pesan megas y en localStorage no caben — y además una URL `blob:` no
 * sobrevive a la recarga, así que hay que volver a crearla desde el fichero.
 */

import type { Format, LayerNode } from './useStore'

// v2: el documento pasó de una imagen suelta a una pila de capas.
const DOC_KEY = 'audioreactive:doc:v2'
const DB_NAME = 'audioreactive'
const STORE = 'files'

/**
 * El árbol tal como se guarda: sin `imageUrl`, que es una URL `blob:` que muere
 * con la sesión (la imagen en sí vive en IndexedDB, con la clave de su capa).
 */
export type SavedNode = Omit<LayerNode, 'imageUrl'>

export interface SavedDoc {
  formatId: string
  // El tamaño va aparte del id: un formato a mano no está en la lista, y con
  // solo el id se perdía al recargar.
  formatWidth?: number
  formatHeight?: number
  canvasColor: string
  layers: SavedNode[]
  selectedLayerId: string | null
  audioName: string | null
}

/** Cadena de efectos guardada con nombre, reutilizable entre sesiones. */
export interface Preset {
  id: string
  name: string
  effects: unknown[]
}

const PRESETS_KEY = 'audioreactive:presets:v1'

export function loadPresets(): Preset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY)
    const list = raw ? (JSON.parse(raw) as Preset[]) : []
    return Array.isArray(list) ? list : []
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

// --- Documento (localStorage) ---

export function saveDoc(doc: SavedDoc) {
  try {
    localStorage.setItem(DOC_KEY, JSON.stringify(doc))
  } catch {
    // Cuota llena o modo privado: la sesión sigue, solo que sin guardar.
  }
}

export function loadDoc(): SavedDoc | null {
  try {
    const raw = localStorage.getItem(DOC_KEY)
    if (!raw) return null
    const doc = JSON.parse(raw) as SavedDoc
    // Defensa mínima ante un JSON de una versión anterior.
    if (!Array.isArray(doc.layers)) return null
    return doc
  } catch {
    return null
  }
}

export function clearDoc() {
  localStorage.removeItem(DOC_KEY)
}

// --- Ficheros (IndexedDB) ---

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  try {
    const db = await openDb()
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
      tx.oncomplete = () => db.close()
    })
  } catch {
    return null
  }
}

/** Claves: 'audio' para la pista, `layer:<id>` para la imagen de cada capa. */
export type FileKey = 'audio' | `layer:${string}`

export function saveFileBlob(key: FileKey, file: SavedFile) {
  return withStore('readwrite', (s) => s.put(file, key))
}

export function loadFileBlob(key: FileKey) {
  return withStore<SavedFile>('readonly', (s) => s.get(key))
}

export function deleteFileBlob(key: FileKey) {
  return withStore('readwrite', (s) => s.delete(key))
}

/** Vacía TODOS los ficheros guardados (al empezar de cero). */
export function clearFileBlobs() {
  return withStore('readwrite', (s) => s.clear())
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
