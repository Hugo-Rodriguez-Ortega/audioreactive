import { LiveInputError } from './mediaErrors'

/**
 * Dispositivos de captura del navegador: listarlos, pedir permiso y abrirlos.
 *
 * Es el único sitio que habla con `navigator.mediaDevices`. Lo usan la entrada
 * de audio en directo y la capa de cámara, y por eso vive aparte de los dos:
 * los permisos, los nombres de los dispositivos y los avisos al enchufar o
 * desenchufar son los mismos para ambos.
 */

export type InputKind = 'audioinput' | 'videoinput'

export interface InputDevice {
  deviceId: string
  label: string
  /** El que el sistema usa por defecto (el `deviceId` especial `default`). */
  isDefault: boolean
}

/**
 * Los dispositivos de un tipo, con nombres presentables.
 *
 * `labelsKnown` es falso hasta que la página tiene permiso: antes de eso el
 * navegador devuelve las etiquetas vacías a propósito (para que una web no
 * pueda saber qué hay conectado sin preguntar), y la lista no sirve para elegir.
 */
export async function listDevices(
  kind: InputKind,
): Promise<{ devices: InputDevice[]; labelsKnown: boolean }> {
  if (!navigator.mediaDevices?.enumerateDevices) return { devices: [], labelsKnown: false }
  const todos = await navigator.mediaDevices.enumerateDevices()
  const devices = todos
    .filter((d) => d.kind === kind)
    // `communications` es un alias de Windows del dispositivo de llamadas: sale
    // repetido y confunde.
    .filter((d) => d.deviceId !== 'communications')
    .map((d) => {
      const isDefault = d.deviceId === 'default'
      const limpia = d.label.replace(/^(default|predeterminado)\s*-\s*/i, '')
      return {
        deviceId: d.deviceId,
        label: isDefault ? `Predeterminado del sistema${limpia ? ` · ${limpia}` : ''}` : d.label,
        isDefault,
      }
    })
  return { devices, labelsKnown: todos.some((d) => d.label !== '') }
}

/**
 * Estado del permiso, si el navegador sabe decirlo.
 *
 * No es fiable para decidir sin más: con «Permitir esta vez» vuelve a `prompt`
 * al cerrar la página, y en algunos entornos (Chromium de pruebas) dice `prompt`
 * aunque el permiso ya se haya dado. Sirve para elegir qué enseñar, no para
 * dejar de intentarlo.
 */
export async function permissionState(
  name: 'microphone' | 'camera',
): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
  try {
    const estado = await navigator.permissions.query({ name: name as PermissionName })
    return estado.state
  } catch {
    return 'unknown'
  }
}

/**
 * Avisa cuando se conecta o desconecta un dispositivo.
 *
 * Un único listener de `devicechange` repartido entre quien se suscriba, en vez
 * de uno por panel: el evento llega varias veces seguidas al enchufar una
 * interfaz, y cada suscriptor volvería a enumerar por su cuenta.
 */
const suscriptores = new Set<() => void>()
let escuchando = false

export function onDevicesChanged(cb: () => void): () => void {
  suscriptores.add(cb)
  if (!escuchando && navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      for (const s of suscriptores) s()
    })
    escuchando = true
  }
  return () => suscriptores.delete(cb)
}

/**
 * Abre una entrada de audio (micrófono, interfaz o dispositivo virtual).
 *
 * Sin procesado de voz: la cancelación de eco, la supresión de ruido y el
 * control automático de ganancia están pensados para videollamadas y destrozan
 * la música — aplanan la dinámica, que es justo lo que los efectos miden, y el
 * cancelador de eco de Chrome además obliga a mono.
 */
export async function openAudioDevice(deviceId: string | null): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new LiveInputError('unsupported')
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
    },
  })
}

/**
 * Abre una cámara (la del portátil, una externa o el iPhone con Continuity).
 *
 * 1280×720 a 30 fps como ideal, no como requisito: con requisitos exactos una
 * webcam que no los cumpla se negaría a abrir. Sin audio: el sonido de la escena
 * lo pone la fuente de audio, no la cámara.
 */
export async function openCamera(deviceId: string | null): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new LiveInputError('unsupported')
  return navigator.mediaDevices.getUserMedia({
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
    audio: false,
  })
}

/**
 * Captura el sonido de una pestaña, una ventana o el ordenador entero.
 *
 * Tres cosas que no se pueden cambiar y marcan la forma de esto:
 *
 * - **El navegador exige pedir vídeo.** Se pide y se para en cuanto llega: el
 *   audio sigue vivo (comprobado en Chrome 154), y así no queda nada grabando
 *   la pantalla ni un indicador de más.
 * - **El selector sale siempre** y solo después de un clic: no se puede
 *   recordar ni preseleccionar la pestaña.
 * - **Compartir sin marcar el audio es posible**, y el navegador no dice nada:
 *   llega un stream sin pista de audio. Se comprueba y se explica.
 */
export async function openDisplayAudio(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new LiveInputError('unsupported')
  const opciones = {
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      // Que el sonido de la propia aplicación no entre en lo que se captura.
      restrictOwnAudio: true,
    },
    // Ofrecer el sonido del sistema al elegir una ventana o la pantalla (Chrome
    // 141+ en macOS 14.2+, y Windows con la pantalla entera).
    systemAudio: 'include',
    windowAudio: 'system',
    // La pestaña de la propia aplicación no tiene nada que capturar.
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
  } as DisplayMediaStreamOptions
  const stream = await navigator.mediaDevices.getDisplayMedia(opciones)
  if (stream.getAudioTracks().length === 0) {
    for (const t of stream.getTracks()) t.stop()
    throw new LiveInputError('no-audio-track')
  }
  for (const t of stream.getVideoTracks()) {
    t.stop()
    stream.removeTrack(t)
  }
  return stream
}
