import { useEffect, useState } from 'react'
import {
  ensurePersistentStorage,
  formatBytes,
  type StorageDurability,
} from '../store/storage'

/**
 * How safe the saved work actually is.
 *
 * The browser is asked to protect storage and the answer is reported WITHOUT
 * dressing it up. If it says no, the user has to know: their montage could
 * disappear if the disk fills up, and the way out is exporting an `.arproj`.
 * Keeping quiet would be the comfortable option and the worst one.
 */
export function StorageNote() {
  const [estado, setEstado] = useState<StorageDurability | null>(null)

  useEffect(() => {
    let vivo = true
    void ensurePersistentStorage().then((r) => {
      if (vivo) setEstado(r)
    })
    return () => {
      vivo = false
    }
  }, [])

  if (!estado) return null

  const ocupado =
    'used' in estado && estado.used !== null ? formatBytes(estado.used) : null

  if (estado.kind === 'persistent') {
    return (
      <p className="hint no-margin storage-note ok">
        ✓ Guardado en este navegador y protegido: el navegador no lo borrará por
        falta de espacio.
        {ocupado && ` Ocupa ${ocupado}.`} Aun así, «Exportar» te deja una copia
        en un fichero.
      </p>
    )
  }

  if (estado.kind === 'best-effort') {
    return (
      <p className="hint no-margin storage-note warn">
        ⚠ El navegador <strong>no ha garantizado</strong> el almacenamiento:
        podría borrar los proyectos si se queda sin espacio en disco.
        {ocupado && ` Ocupan ${ocupado}.`} Guarda un <code>.arproj</code> con
        «Exportar» de vez en cuando. Suele concederse al instalar la aplicación
        desde el navegador.
      </p>
    )
  }

  return (
    <p className="hint no-margin storage-note warn">
      ⚠ Este navegador no permite proteger el almacenamiento. Guarda un{' '}
      <code>.arproj</code> con «Exportar» para no depender de él.
    </p>
  )
}
