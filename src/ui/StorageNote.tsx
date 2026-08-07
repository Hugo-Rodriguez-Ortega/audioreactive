import { useEffect, useState } from 'react'
import {
  ensurePersistentStorage,
  formatBytes,
  type StorageDurability,
} from '../store/storage'

/**
 * Qué tan a salvo está el trabajo guardado.
 *
 * Se pide al navegador que proteja el almacenamiento y se cuenta el resultado
 * SIN adornarlo. Si dice que no, el usuario tiene que saberlo: su montaje
 * podría desaparecer si el disco se llena, y la salida es exportar un
 * `.arproj`. Callarlo sería lo cómodo y lo peor.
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
