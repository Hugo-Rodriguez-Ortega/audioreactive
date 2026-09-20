/**
 * How durable the browser's storage is.
 *
 * All the work (documents, images, videos and audio) lives in IndexedDB, and by
 * default that is **"best-effort"** storage: if the browser is short on disk it
 * can wipe it without warning. For an editor where the project IS the work,
 * that is not acceptable in silence.
 *
 * `navigator.storage.persist()` asks the browser to mark it as persistent; once
 * granted, it can no longer evict it on its own (only the user deletes it).
 * Chrome grants it by heuristics — site installed as an application,
 * bookmarked, heavy use — so it **can say no**, and that is why the result is
 * shown in the interface instead of being swallowed.
 *
 * None of this replaces having the project in a file: see the `.arproj` and, in
 * the future, the local folder (see ROADMAP).
 */

export type StorageDurability =
  /** Marked as persistent: the browser does not evict it on its own. */
  | { kind: 'persistent'; used: number | null; quota: number | null }
  /** The browser CAN delete it if it needs room. */
  | { kind: 'best-effort'; used: number | null; quota: number | null }
  /** A browser without the API (old Safari, insecure contexts). */
  | { kind: 'unsupported' }

/** How much the saved data takes and how much the browser allows, if it can say. */
async function measure(): Promise<{ used: number | null; quota: number | null }> {
  try {
    const est = await navigator.storage.estimate()
    return { used: est.usage ?? null, quota: est.quota ?? null }
  } catch {
    return { used: null, quota: null }
  }
}

/**
 * Asks for storage to be persistent and reports how it turned out.
 *
 * It is idempotent: if it was already granted it does not ask again, and if the
 * browser says no it does not insist — asking again on every start does not
 * change the heuristics and only wastes time.
 */
export async function ensurePersistentStorage(): Promise<StorageDurability> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { kind: 'unsupported' }
  }
  try {
    const yaEstaba = await navigator.storage.persisted()
    const concedido = yaEstaba || (await navigator.storage.persist())
    return { kind: concedido ? 'persistent' : 'best-effort', ...(await measure()) }
  } catch {
    return { kind: 'unsupported' }
  }
}

/** Readable size: 340 MB, 1.2 GB… */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
  return `${(mb / 1024).toFixed(1)} GB`
}
