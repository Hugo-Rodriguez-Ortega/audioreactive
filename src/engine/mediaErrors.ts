import { t } from '../i18n'
/**
 * Why a live input could not be opened, said for whoever is reading it.
 *
 * The browser explains capture failures with a `DOMException.name` and a
 * message written for programmers («Permission denied by system»). Showing that
 * leaves the person with no idea what to change; and the same name means
 * different things depending on the source — a `NotAllowedError` when sharing a
 * tab almost always means the picker was cancelled, and with the microphone it
 * means the permission is blocked. Here each case is translated into what to
 * do.
 *
 * Pure and browser-free, so the messages can be checked in Vitest.
 */

/** Where whatever was being opened came from. */
export type MediaKind = 'display' | 'microphone' | 'camera'

/** Our own failures, not the browser's but about what came back. */
export type LiveInputErrorCode = 'no-audio-track' | 'unsupported' | 'ended'

export class LiveInputError extends Error {
  readonly code: LiveInputErrorCode

  constructor(code: LiveInputErrorCode, message = code) {
    super(message)
    this.name = 'LiveInputError'
    this.code = code
  }
}

const QUE: Record<MediaKind, string> = {
  display: t('la pestaña o la pantalla'),
  microphone: t('la entrada de audio'),
  camera: t('la cámara'),
}

/** The padlock in the address bar, with the permission's name. */
const permisoDelNavegador = (kind: MediaKind) =>
  kind === 'camera'
    ? t('Dale permiso desde el candado de la barra de direcciones → Cámara → Permitir.')
    : t('Dale permiso desde el candado de la barra de direcciones → Micrófono → Permitir.')

/** Where macOS grants what the browser cannot grant on its own. */
const permisoDelSistema: Record<MediaKind, string> = {
  display:
    t('Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del sistema, y reinicia Chrome.'),
  microphone:
    t('Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Micrófono.'),
  camera: t('Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Cámara.'),
}

export function explainMediaError(err: unknown, kind: MediaKind): string {
  if (err instanceof LiveInputError) {
    switch (err.code) {
      case 'no-audio-track':
        return (
          t('Se ha compartido sin sonido. Vuelve a pulsar Activar y, en el selector de ') +
          t('Chrome, marca «Compartir también el audio de la pestaña» (o «Compartir el ') +
          t('audio del sistema» si eliges una ventana o la pantalla entera).')
        )
      case 'unsupported':
        return (
          t('Este navegador no deja capturar el sonido de pestañas ni del sistema. Chrome ') +
          t('sí; en otros, usa un dispositivo virtual como BlackHole desde «Micrófono / interfaz».')
        )
      case 'ended':
        return kind === 'display'
          ? t('Se ha dejado de compartir la pestaña o la pantalla.')
          : t('Se ha desconectado {0}.', QUE[kind])
    }
  }

  const name = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : ''
  const message =
    typeof err === 'object' && err !== null && 'message' in err ? String(err.message) : ''
  // Chrome's message distinguishes whether the person or the system denied it.
  const porElSistema = /system/i.test(message)

  switch (name) {
    case 'NotAllowedError':
      if (porElSistema) return t('macOS no deja a Chrome usar {0}. {1}', QUE[kind], permisoDelSistema[kind])
      if (kind === 'display') {
        // Cancelling the picker arrives this way too: nobody is blamed.
        return (
          t('No se ha compartido nada. Si cancelaste el selector, vuelve a pulsar Activar. ') +
          t('Si elegiste algo y aun así falla: {0}', permisoDelSistema.display)
        )
      }
      return t('No hay permiso para usar {0}. {1}', QUE[kind], permisoDelNavegador(kind))
    case 'NotFoundError':
      return kind === 'camera'
        ? t('No encuentro ninguna cámara. Conecta una y vuelve a probar.')
        : t('No encuentro ninguna entrada de audio. Conecta un micrófono o una interfaz y vuelve a probar.')
    case 'NotReadableError':
      return (
        t('No se puede abrir {0}: probablemente la está usando otra aplicación. ', QUE[kind]) +
        t('Ciérrala allí y vuelve a probar.')
      )
    case 'OverconstrainedError':
      return t('Ese dispositivo ya no está conectado. Elige otro en la lista.')
    case 'AbortError':
      return t('Chrome ha interrumpido {0}. Vuelve a probar.', QUE[kind])
    case 'InvalidStateError':
      return t('Chrome solo deja compartir justo después de un clic. Pulsa Activar de nuevo.')
    case 'TypeError':
      return explainMediaError(new LiveInputError('unsupported'), kind)
    default:
      return message
        ? t('No se ha podido abrir {0}: {1}', QUE[kind], message)
        : t('No se ha podido abrir {0}.', QUE[kind])
  }
}
