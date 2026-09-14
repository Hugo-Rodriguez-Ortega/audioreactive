import { createCameraPool } from './cameraPool'
import { openCamera } from './mediaDevices'

/**
 * Estado de las capas de cámara, fuera del documento y fuera de React.
 *
 * Si una cámara está conectada, esperando permiso o desenchufada no es parte del
 * proyecto (no se guarda ni se deshace) y cambia por cosas que pasan fuera de la
 * aplicación. Vive aquí, con suscripción propia, para que solo el panel de la
 * cámara se entere; en el store repintaría la aplicación entera.
 */

export type CameraStatus =
  | 'connecting'
  | 'on'
  | 'needs-permission'
  | 'denied'
  | 'missing'
  | 'in-use'
  | 'error'

export const cameraPool = createCameraPool({ open: (deviceId) => openCamera(deviceId) })

const estados = new Map<string, CameraStatus>()
const suscriptores = new Set<() => void>()

export function setCameraStatus(nodeId: string, status: CameraStatus) {
  if (estados.get(nodeId) === status) return
  estados.set(nodeId, status)
  for (const cb of suscriptores) cb()
}

export function getCameraStatus(nodeId: string): CameraStatus | null {
  return estados.get(nodeId) ?? null
}

export function subscribeCameras(cb: () => void): () => void {
  suscriptores.add(cb)
  return () => {
    suscriptores.delete(cb)
  }
}

/**
 * Cuántas veces se ha concedido permiso desde esta página. Entra en la clave con
 * la que el motor decide si una capa ya tiene su cámara abierta: al subir, las
 * capas que esperaban permiso vuelven a intentarlo.
 */
let generacion = 0
const alConceder = new Set<() => void>()

export const cameraPermissionGeneration = () => generacion

export function onCameraPermissionChanged(cb: () => void): () => void {
  alConceder.add(cb)
  return () => {
    alConceder.delete(cb)
  }
}

/**
 * Abre la cámara desde un clic («Activar», o el botón de crear la capa).
 *
 * El navegador solo muestra la petición de permiso tras un gesto, y al abrir
 * aquí la pista se la queda el pool para que el motor la reutilice en vez de
 * abrirla otra vez. Si el id guardado es de otro ordenador, se abre la
 * predeterminada. Devuelve el id y el nombre de la cámara que se ha abierto.
 */
export async function activateCamera(
  deviceId: string | null,
): Promise<{ deviceId: string; label: string }> {
  let stream: MediaStream
  try {
    stream = await openCamera(deviceId)
  } catch (error) {
    const nombre = error instanceof Error ? error.name : ''
    if (deviceId && (nombre === 'OverconstrainedError' || nombre === 'NotFoundError')) {
      stream = await openCamera(null)
    } else {
      throw error
    }
  }
  const pista = stream.getVideoTracks()[0]
  const real = pista?.getSettings().deviceId ?? deviceId ?? ''
  cameraPool.adopt(real, stream)
  generacion++
  for (const cb of alConceder) cb()
  return { deviceId: real, label: pista?.label || 'Cámara' }
}
