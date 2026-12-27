import { t } from '../i18n'
import { LiveInputError } from './mediaErrors'

/**
 * The browser's capture devices: listing them, asking for permission and
 * opening them.
 *
 * It is the only place that talks to `navigator.mediaDevices`. The live audio
 * input and the camera layer use it, and that is why it lives apart from both:
 * the permissions, the device names and the plug/unplug notices are the same for
 * either.
 */

export type InputKind = 'audioinput' | 'videoinput'

export interface InputDevice {
  deviceId: string
  label: string
  /** The one the system uses by default (the special `default` `deviceId`). */
  isDefault: boolean
}

/**
 * The devices of one kind, with presentable names.
 *
 * `labelsKnown` is false until the page has permission: before that the browser
 * returns empty labels on purpose (so a site cannot know what is plugged in
 * without asking), and the list is no good for choosing from.
 */
export async function listDevices(
  kind: InputKind,
): Promise<{ devices: InputDevice[]; labelsKnown: boolean }> {
  if (!navigator.mediaDevices?.enumerateDevices) return { devices: [], labelsKnown: false }
  const todos = await navigator.mediaDevices.enumerateDevices()
  const devices = todos
    .filter((d) => d.kind === kind)
    // `communications` is a Windows alias for the calls device: it shows up
    // duplicated and confuses.
    .filter((d) => d.deviceId !== 'communications')
    .map((d) => {
      const isDefault = d.deviceId === 'default'
      const limpia = d.label.replace(/^(default|predeterminado)\s*-\s*/i, '')
      return {
        deviceId: d.deviceId,
        label: isDefault ? t('Predeterminado del sistema{0}', limpia ? ` · ${limpia}` : '') : d.label,
        isDefault,
      }
    })
  return { devices, labelsKnown: todos.some((d) => d.label !== '') }
}

/**
 * The permission's state, if the browser can say.
 *
 * It is not reliable for deciding outright: with «Allow this time» it goes back
 * to `prompt` when the page closes, and in some environments (test Chromium) it
 * says `prompt` even though permission has already been granted. It is good for
 * choosing what to show, not for giving up trying.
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
 * Announces when a device is plugged in or unplugged.
 *
 * A single `devicechange` listener shared among whoever subscribes, instead of
 * one per panel: the event arrives several times in a row when an interface is
 * plugged in, and each subscriber would enumerate on its own.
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
 * Opens an audio input (microphone, interface or virtual device).
 *
 * With no voice processing: echo cancellation, noise suppression and automatic
 * gain control are meant for video calls and wreck music — they flatten the
 * dynamics, which is precisely what the effects measure, and Chrome's echo
 * canceller also forces mono.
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
 * Opens a camera (the laptop's, an external one or the iPhone with Continuity).
 *
 * 1280×720 at 30 fps as an ideal, not as a requirement: with exact requirements
 * a webcam that does not meet them would refuse to open. With no audio: the
 * scene's sound comes from the audio source, not from the camera.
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
 * Captures the sound of a tab, a window or the whole computer.
 *
 * Three things that cannot be changed and shape this:
 *
 * - **The browser demands that video be requested.** It is requested and
 *   stopped as soon as it arrives: the audio stays alive (checked in Chrome
 *   154), and that way nothing is left recording the screen nor an extra
 *   indicator showing.
 * - **The picker always appears** and only after a click: the tab can neither be
 *   remembered nor preselected.
 * - **Sharing without ticking the audio is possible**, and the browser says
 *   nothing: a stream arrives with no audio track. It is checked and
 *   explained.
 */
export async function openDisplayAudio(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new LiveInputError('unsupported')
  const opciones = {
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      // Keeping the application's own sound out of what is captured.
      restrictOwnAudio: true,
    },
    // Offering the system's sound when choosing a window or the screen (Chrome
    // 141+ on macOS 14.2+, and Windows with the whole screen).
    systemAudio: 'include',
    windowAudio: 'system',
    // The application's own tab has nothing to capture.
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
