/**
 * Por qué no se ha podido abrir una entrada en directo, dicho para quien lo lee.
 *
 * El navegador explica los fallos de captura con un `DOMException.name` y un
 * mensaje en inglés pensado para programadores («Permission denied by system»).
 * Enseñar eso es dejar a la persona sin saber qué tocar; y el mismo nombre
 * significa cosas distintas según la fuente —un `NotAllowedError` al compartir
 * pestaña casi siempre es que se canceló el selector, y con el micrófono es que
 * el permiso está bloqueado—. Aquí se traduce cada caso a qué hacer.
 *
 * Puro y sin navegador, para poder comprobar los mensajes en Vitest.
 */

/** De dónde venía lo que se intentaba abrir. */
export type MediaKind = 'display' | 'microphone' | 'camera'

/** Fallos propios, que no son del navegador sino de lo que se ha recibido. */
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
  display: 'la pestaña o la pantalla',
  microphone: 'la entrada de audio',
  camera: 'la cámara',
}

/** El candado de la barra de direcciones, con el nombre del permiso. */
const permisoDelNavegador = (kind: MediaKind) =>
  kind === 'camera'
    ? 'Dale permiso desde el candado de la barra de direcciones → Cámara → Permitir.'
    : 'Dale permiso desde el candado de la barra de direcciones → Micrófono → Permitir.'

/** Dónde se concede en macOS lo que el navegador no puede conceder por sí solo. */
const permisoDelSistema: Record<MediaKind, string> = {
  display:
    'Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del sistema, y reinicia Chrome.',
  microphone:
    'Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Micrófono.',
  camera: 'Activa Chrome en Ajustes del Sistema → Privacidad y seguridad → Cámara.',
}

export function explainMediaError(err: unknown, kind: MediaKind): string {
  if (err instanceof LiveInputError) {
    switch (err.code) {
      case 'no-audio-track':
        return (
          'Se ha compartido sin sonido. Vuelve a pulsar Activar y, en el selector de ' +
          'Chrome, marca «Compartir también el audio de la pestaña» (o «Compartir el ' +
          'audio del sistema» si eliges una ventana o la pantalla entera).'
        )
      case 'unsupported':
        return (
          'Este navegador no deja capturar el sonido de pestañas ni del sistema. Chrome ' +
          'sí; en otros, usa un dispositivo virtual como BlackHole desde «Micrófono / interfaz».'
        )
      case 'ended':
        return kind === 'display'
          ? 'Se ha dejado de compartir la pestaña o la pantalla.'
          : `Se ha desconectado ${QUE[kind]}.`
    }
  }

  const name = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : ''
  const message =
    typeof err === 'object' && err !== null && 'message' in err ? String(err.message) : ''
  // Chrome distingue en el mensaje si lo ha negado la persona o el sistema.
  const porElSistema = /system/i.test(message)

  switch (name) {
    case 'NotAllowedError':
      if (porElSistema) return `macOS no deja a Chrome usar ${QUE[kind]}. ${permisoDelSistema[kind]}`
      if (kind === 'display') {
        // Cancelar el selector también llega así: no se acusa a nadie.
        return (
          'No se ha compartido nada. Si cancelaste el selector, vuelve a pulsar Activar. ' +
          `Si elegiste algo y aun así falla: ${permisoDelSistema.display}`
        )
      }
      return `No hay permiso para usar ${QUE[kind]}. ${permisoDelNavegador(kind)}`
    case 'NotFoundError':
      return kind === 'camera'
        ? 'No encuentro ninguna cámara. Conecta una y vuelve a probar.'
        : 'No encuentro ninguna entrada de audio. Conecta un micrófono o una interfaz y vuelve a probar.'
    case 'NotReadableError':
      return (
        `No se puede abrir ${QUE[kind]}: probablemente la está usando otra aplicación. ` +
        'Ciérrala allí y vuelve a probar.'
      )
    case 'OverconstrainedError':
      return 'Ese dispositivo ya no está conectado. Elige otro en la lista.'
    case 'AbortError':
      return `Chrome ha interrumpido ${QUE[kind]}. Vuelve a probar.`
    case 'InvalidStateError':
      return 'Chrome solo deja compartir justo después de un clic. Pulsa Activar de nuevo.'
    case 'TypeError':
      return explainMediaError(new LiveInputError('unsupported'), kind)
    default:
      return message
        ? `No se ha podido abrir ${QUE[kind]}: ${message}`
        : `No se ha podido abrir ${QUE[kind]}.`
  }
}
