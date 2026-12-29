/**
 * The separated tracks, kept on disk between sessions (2026-09-26).
 *
 * Separating a three-minute song costs about eighty seconds. Without this, a
 * project with a control on the drums paid that again on every load. The tracks
 * are stored in their own IndexedDB database — apart from the projects', so its
 * schema is never touched — keyed by the SHA-256 of the audio FILE: the same
 * song in two projects is separated once, and a different edit of it is not
 * mistaken for the same one.
 *
 * They are 16-bit integers, half the size of the floats (~16 MB per stem and
 * three minutes), here and in memory. The fresh ones are rounded too: otherwise
 * the first session and the second would export slightly different videos, which
 * this project does not allow.
 *
 * Only the last `MAX_TEMAS` songs are kept; the oldest is dropped first. Any
 * failure — private mode, a full disk — is swallowed: without the cache the
 * application works exactly as before, it just separates again.
 */

import { STEMS, type Stem } from './stemModels'

const DB = 'audioreactive-stems'
const ALMACEN = 'pistas'
const MAX_TEMAS = 4

export type Pistas = Record<Stem, Int16Array<ArrayBuffer>>

interface Registro {
  hash: string
  usado: number
  pistas: Record<Stem, ArrayBuffer>
}

/** Rounds each sample to 16 bits: how a track is kept, in memory and on disk. */
export const aInt16 = (x: Float32Array): Int16Array<ArrayBuffer> => {
  const out = new Int16Array(x.length)
  for (let i = 0; i < x.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 32767)
  return out
}

export const deInt16 = (x: Int16Array): Float32Array<ArrayBuffer> => {
  const out = new Float32Array(x.length)
  for (let i = 0; i < x.length; i++) out[i] = x[i] / 32767
  return out
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolver, fallar) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      // The index on the date is what lets eviction look at WHEN each song was
      // used without loading its tracks.
      req.result.createObjectStore(ALMACEN, { keyPath: 'hash' }).createIndex('usado', 'usado')
    }
    req.onsuccess = () => resolver(req.result)
    req.onerror = () => fallar(req.error)
  })
}

const promesa = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolver, fallar) => {
    req.onsuccess = () => resolver(req.result)
    req.onerror = () => fallar(req.error)
  })

/** The file's fingerprint. The blob URL changes every session; its bytes do not. */
export async function huellaDe(url: string): Promise<string> {
  const bytes = await (await fetch(url)).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function leerPistas(hash: string): Promise<Pistas | null> {
  try {
    const db = await abrir()
    try {
      const tx = db.transaction(ALMACEN, 'readwrite')
      const almacen = tx.objectStore(ALMACEN)
      const r = (await promesa(almacen.get(hash))) as Registro | undefined
      if (!r) return null
      // Touched now: it moves to the back of the queue for eviction.
      almacen.put({ ...r, usado: Date.now() })
      const pistas = {} as Pistas
      for (const s of STEMS) {
        if (!r.pistas[s]) return null
        pistas[s] = new Int16Array(r.pistas[s])
      }
      return pistas
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

export async function guardarPistas(hash: string, pistas: Pistas): Promise<void> {
  try {
    const db = await abrir()
    try {
      const registro: Registro = {
        hash,
        usado: Date.now(),
        pistas: Object.fromEntries(STEMS.map((s) => [s, pistas[s].buffer])) as Record<Stem, ArrayBuffer>,
      }
      const tx = db.transaction(ALMACEN, 'readwrite')
      const almacen = tx.objectStore(ALMACEN)
      almacen.put(registro)
      // Out with the oldest beyond the cap, walking the date index newest
      // first. A key cursor reads only the dates and the hashes: going over
      // the records themselves would load megabytes of tracks to throw away.
      let vistos = 0
      const cursor = almacen.index('usado').openKeyCursor(null, 'prev')
      cursor.onsuccess = () => {
        const c = cursor.result
        if (!c) return
        if (++vistos > MAX_TEMAS) almacen.delete(c.primaryKey)
        c.continue()
      }
      await new Promise<void>((resolver, fallar) => {
        tx.oncomplete = () => resolver()
        tx.onerror = () => fallar(tx.error)
      })
    } finally {
      db.close()
    }
  } catch {
    // Without the cache it separates again next time; nothing else breaks.
  }
}
