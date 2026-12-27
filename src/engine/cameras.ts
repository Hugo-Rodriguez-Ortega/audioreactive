import { t } from '../i18n'
import { createCameraPool } from './cameraPool'
import { openCamera } from './mediaDevices'

/**
 * The state of camera layers, outside the document and outside React.
 *
 * Whether a camera is connected, waiting for permission or unplugged is not
 * part of the project (it is neither saved nor undone) and it changes because
 * of things happening outside the application. It lives here, with its own
 * subscription, so only the camera panel hears about it; in the store it would
 * repaint the whole application.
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
 * How many times permission has been granted from this page. It goes into the
 * key the engine uses to decide whether a layer already has its camera open:
 * when it goes up, the layers that were waiting for permission try again.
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
 * Opens the camera from a click («Activar», or the button that creates the
 * layer).
 *
 * The browser only shows the permission prompt after a gesture, and opening it
 * here hands the track to the pool so the engine reuses it instead of opening
 * it again. If the saved id belongs to another computer, the default one is
 * opened. It returns the id and the name of the camera that was opened.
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
  return { deviceId: real, label: pista?.label || t('Cámara') }
}
