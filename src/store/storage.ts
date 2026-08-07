/**
 * Durabilidad del almacenamiento del navegador.
 *
 * Todo el trabajo (documentos, imágenes, vídeos y audio) vive en IndexedDB, y
 * por defecto eso es almacenamiento **"best-effort"**: si al navegador le
 * aprieta el disco, puede vaciarlo sin avisar. Para un editor donde el proyecto
 * ES el trabajo, eso no es aceptable en silencio.
 *
 * `navigator.storage.persist()` le pide al navegador que lo marque como
 * persistente; concedido, deja de poder desalojarlo por su cuenta (solo lo
 * borra el usuario). Chrome lo concede por heurística — sitio instalado como
 * aplicación, marcado en favoritos, mucho uso — así que **puede decir que no**,
 * y por eso el resultado se enseña en la interfaz en vez de tragárselo.
 *
 * Nada de esto sustituye a tener el proyecto en un fichero: ver el `.arproj` y,
 * en el futuro, la carpeta local (ver ROADMAP).
 */

export type StorageDurability =
  /** Marcado como persistente: el navegador no lo desaloja solo. */
  | { kind: 'persistent'; used: number | null; quota: number | null }
  /** El navegador PUEDE borrarlo si necesita espacio. */
  | { kind: 'best-effort'; used: number | null; quota: number | null }
  /** Navegador sin la API (Safari antiguo, contextos no seguros). */
  | { kind: 'unsupported' }

/** Cuánto ocupa lo guardado y cuánto deja el navegador, si lo sabe decir. */
async function measure(): Promise<{ used: number | null; quota: number | null }> {
  try {
    const est = await navigator.storage.estimate()
    return { used: est.usage ?? null, quota: est.quota ?? null }
  } catch {
    return { used: null, quota: null }
  }
}

/**
 * Pide que el almacenamiento sea persistente y devuelve en qué quedó la cosa.
 *
 * Es idempotente: si ya estaba concedido no vuelve a pedirlo, y si el navegador
 * dice que no, no insiste — volver a preguntar en cada arranque no cambia la
 * heurística y solo gasta tiempo.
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

/** Tamaño legible: 340 MB, 1.2 GB… */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
  return `${(mb / 1024).toFixed(1)} GB`
}
