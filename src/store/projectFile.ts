/**
 * Fichero de proyecto `.arproj`: exportar e importar proyectos completos
 * (documento + imágenes/vídeos + audio + fuentes) para llevarlos a otro
 * ordenador o guardar copia fuera del navegador.
 *
 * **Las fuentes viajan dentro, y eso tiene una consecuencia que conviene decir
 * en voz alta.** Es lo que hace que el proyecto se vea igual en la otra máquina
 * —y lo que hace reproducible el export— pero también significa que mandar un
 * `.arproj` con una fuente comercial dentro es REDISTRIBUIRLA. Las cinco de
 * fábrica son libres (SIL OFL 1.1) y no viajan siquiera: las trae la propia
 * aplicación. Las que se cogen del sistema, sí.
 *
 * Formato contenedor propio, sin dependencias:
 *
 *   "ARPROJ1"                 · 7 bytes de magia
 *   uint32 LE                 · longitud del manifiesto en bytes
 *   manifiesto JSON (UTF-8)   · nombre, documento y tabla de ficheros
 *   blobs concatenados        · en el orden de la tabla, sin separadores
 *
 * Se escribe con `new Blob([...])` y se lee con `slice()`: el navegador no
 * carga los blobs en memoria hasta que hacen falta.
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
import { migrateDoc } from './migrations'

const MAGIC = 'ARPROJ1'

interface ManifestFile {
  /** Clave SIN el prefijo de proyecto: 'audio' o 'layer:<id>'. */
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

/** Nombre de fichero seguro a partir del nombre del proyecto. */
export function projectFileName(name: string): string {
  const clean = name.trim().replace(/[/\\:*?"<>|]+/g, '-') || 'proyecto'
  return `${clean}.arproj`
}

/** Empaqueta un proyecto guardado como fichero `.arproj`. */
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
 * Lee un `.arproj` y lo da de alta como proyecto NUEVO (no pisa ninguno).
 * Devuelve el proyecto creado, o lanza si el fichero no es válido.
 */
export async function importProjectFile(file: File | Blob): Promise<ProjectRecord> {
  const headerSize = MAGIC.length + 4
  const head = new Uint8Array(await file.slice(0, headerSize).arrayBuffer())
  const magic = new TextDecoder().decode(head.slice(0, MAGIC.length))
  if (magic !== MAGIC) {
    throw new Error('Esto no parece un fichero de proyecto (.arproj)')
  }
  const manifestLength = new DataView(head.buffer).getUint32(MAGIC.length, true)
  const manifestBytes = await file
    .slice(headerSize, headerSize + manifestLength)
    .arrayBuffer()

  let manifest: Manifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest
  } catch {
    throw new Error('El fichero de proyecto está dañado')
  }
  if (manifest.version !== 1 || !Array.isArray(manifest.files)) {
    throw new Error('Versión de fichero de proyecto no reconocida')
  }
  // El CONTENEDOR es de la versión 1, pero el documento de dentro puede venir de
  // cualquier versión del esquema: se sube antes de guardarlo, para que lo que
  // quede en la base ya esté al día.
  const doc = manifest.doc ? migrateDoc<SavedDoc>(manifest.doc) : null
  if (manifest.doc && !doc) {
    throw new Error('El fichero de proyecto está dañado')
  }

  const record = await createProject(manifest.name || 'Proyecto importado')
  try {
    if (doc) await saveProjectDoc(record.id, doc)

    let offset = headerSize + manifestLength
    for (const entry of manifest.files) {
      const blob = file.slice(offset, offset + entry.size, entry.type)
      offset += entry.size
      // Solo claves conocidas: nada de escribir donde diga un fichero ajeno.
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
    // Importación a medias: mejor ningún proyecto que uno cojo.
    await deleteProject(record.id)
    throw error
  }
  return (await loadProject(record.id)) ?? record
}
