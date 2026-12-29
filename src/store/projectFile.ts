import { t } from '../i18n'
/**
 * The `.arproj` project file: exporting and importing whole projects (document
 * + images/videos + audio + fonts) to carry them to another computer or keep a
 * copy outside the browser.
 *
 * **The fonts travel inside, and that has a consequence worth saying out
 * loud.** It is what makes the project look the same on the other machine — and
 * what makes the export reproducible — but it also means that sending an
 * `.arproj` with a commercial font inside is REDISTRIBUTING it. The five
 * factory ones are free (SIL OFL 1.1) and do not even travel: the application
 * itself carries them. The ones taken from the system do.
 *
 * Our own container format, with no dependencies:
 *
 *   "ARPROJ1"                 · 7 magic bytes
 *   uint32 LE                 · manifest length in bytes
 *   JSON manifest (UTF-8)     · name, document and file table
 *   concatenated blobs        · in table order, with no separators
 *
 * It is written with `new Blob([...])` and read with `slice()`: the browser does
 * not load the blobs into memory until they are needed.
 */

import {
  createProject,
  deleteProject,
  depthKey,
  layerKey,
  audioKey,
  fontKey,
  listProjectFileKeys,
  loadFileBlob,
  loadProject,
  saveFileBlob,
  saveProjectDoc,
  type FileKey,
  type ProjectRecord,
  type SavedDoc,
} from './persist'
import { migrateDoc, DOC_VERSION } from './migrations'

const MAGIC = 'ARPROJ1'

interface ManifestFile {
  /** The key WITHOUT the project prefix: 'audio' or 'layer:<id>'. */
  key: string
  name: string
  type: string
  size: number
}

interface Manifest {
  version: 1
  name: string
  doc: SavedDoc | null
  files: ManifestFile[]
}

/** A safe file name built from the project's name. */
export function projectFileName(name: string): string {
  const clean = name.trim().replace(/[/\\:*?"<>|]+/g, '-') || 'proyecto'
  return `${clean}.arproj`
}

/** Packs a saved project as an `.arproj` file. */
export async function exportProjectFile(projectId: string): Promise<Blob | null> {
  const record = await loadProject(projectId)
  if (!record) return null

  const prefix = `p:${projectId}:`
  const files: ManifestFile[] = []
  const blobs: Blob[] = []
  for (const key of await listProjectFileKeys(projectId)) {
    const file = await loadFileBlob(key)
    if (!file) continue
    files.push({
      key: key.slice(prefix.length),
      name: file.name,
      type: file.blob.type,
      size: file.blob.size,
    })
    blobs.push(file.blob)
  }

  const manifest: Manifest = {
    version: 1,
    name: record.name,
    doc: record.doc,
    files,
  }
  const body = new TextEncoder().encode(JSON.stringify(manifest))
  const header = new Uint8Array(MAGIC.length + 4)
  header.set(new TextEncoder().encode(MAGIC), 0)
  new DataView(header.buffer).setUint32(MAGIC.length, body.length, true)

  return new Blob([header, body, ...blobs], { type: 'application/octet-stream' })
}

/**
 * Reads an `.arproj` and registers it as a NEW project (it overwrites none).
 * It returns the project it created, or throws if the file is not valid.
 */
export async function importProjectFile(file: File | Blob): Promise<ProjectRecord> {
  const headerSize = MAGIC.length + 4
  const head = new Uint8Array(await file.slice(0, headerSize).arrayBuffer())
  const magic = new TextDecoder().decode(head.slice(0, MAGIC.length))
  if (magic !== MAGIC) {
    throw new Error(t('Esto no parece un fichero de proyecto (.arproj)'))
  }
  const manifestLength = new DataView(head.buffer).getUint32(MAGIC.length, true)
  const manifestBytes = await file
    .slice(headerSize, headerSize + manifestLength)
    .arrayBuffer()

  let manifest: Manifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest
  } catch {
    throw new Error(t('El fichero de proyecto está dañado'))
  }
  if (manifest.version !== 1 || !Array.isArray(manifest.files)) {
    throw new Error(t('Versión de fichero de proyecto no reconocida'))
  }
  // A truncated file would otherwise import as a project with half its files.
  const sizes = manifest.files.map((f) => f.size)
  const expected = headerSize + manifestLength + sizes.reduce((a, b) => a + b, 0)
  if (!sizes.every((n) => Number.isInteger(n) && n >= 0) || expected !== file.size) {
    throw new Error(t('El fichero de proyecto está incompleto o dañado'))
  }
  if ((manifest.doc?.version ?? 0) > DOC_VERSION) {
    throw new Error(t('Este proyecto es de una versión más nueva de la aplicación.'))
  }
  // The CONTAINER is version 1, but the document inside can come from any
  // schema version: it is migrated before saving, so whatever lands in the
  // database is already up to date.
  const doc = manifest.doc ? migrateDoc<SavedDoc>(manifest.doc) : null
  if (manifest.doc && !doc) {
    throw new Error(t('El fichero de proyecto está dañado'))
  }

  const record = await createProject(manifest.name || t('Proyecto importado'))
  try {
    if (doc) await saveProjectDoc(record.id, doc)

    let offset = headerSize + manifestLength
    for (const entry of manifest.files) {
      const blob = file.slice(offset, offset + entry.size, entry.type)
      offset += entry.size
      // Known keys only: no writing wherever someone else's file says to.
      const key: FileKey | null =
        entry.key === 'audio'
          ? audioKey(record.id)
          : entry.key.startsWith('layer:')
            ? layerKey(record.id, entry.key.slice('layer:'.length))
            : entry.key.startsWith('font:')
              ? fontKey(record.id, entry.key.slice('font:'.length))
              : entry.key.startsWith('depth:')
                ? depthKey(record.id, entry.key.slice('depth:'.length))
                : null
      if (key) await saveFileBlob(key, { blob, name: entry.name })
    }
  } catch (error) {
    // A half-done import: better no project at all than a lame one.
    await deleteProject(record.id)
    throw error
  }
  return (await loadProject(record.id)) ?? record
}
