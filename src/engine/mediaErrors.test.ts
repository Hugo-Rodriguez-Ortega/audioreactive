import { describe, expect, it } from 'vitest'
import { LiveInputError, explainMediaError } from './mediaErrors'

/**
 * The messages for live inputs.
 *
 * What is watched is that every case says WHAT TO CHANGE, and that the same
 * error name reads differently depending on the source: cancelling the tab
 * picker is not a blocked permission, and a permission denied by macOS is not
 * fixed from the padlock.
 */

const dom = (name: string, message = '') => Object.assign(new Error(message), { name })

describe('explainMediaError', () => {
  it('sin pista de audio: explica que hay que marcar compartir el audio', () => {
    expect(explainMediaError(new LiveInputError('no-audio-track'), 'display')).toMatch(/Compartir también el audio/)
  })

  it('el mismo NotAllowedError dice cosas distintas según la fuente', () => {
    const pestana = explainMediaError(dom('NotAllowedError', 'Permission denied'), 'display')
    const micro = explainMediaError(dom('NotAllowedError', 'Permission denied'), 'microphone')
    expect(pestana).toMatch(/cancelaste el selector/)
    expect(micro).toMatch(/candado/)
    expect(micro).toMatch(/Micrófono/)
  })

  it('si lo niega el sistema, manda a Ajustes del Sistema y no al candado', () => {
    const texto = explainMediaError(dom('NotAllowedError', 'Permission denied by system'), 'display')
    expect(texto).toMatch(/Grabación de pantalla y audio del sistema/)
    expect(texto).not.toMatch(/candado/)
  })

  it('la cámara habla de cámara', () => {
    expect(explainMediaError(dom('NotAllowedError'), 'camera')).toMatch(/Cámara → Permitir/)
    expect(explainMediaError(dom('NotFoundError'), 'camera')).toMatch(/ninguna cámara/)
  })

  it('dispositivo en uso, desaparecido o sin gesto', () => {
    expect(explainMediaError(dom('NotReadableError'), 'microphone')).toMatch(/otra aplicación/)
    expect(explainMediaError(dom('OverconstrainedError'), 'microphone')).toMatch(/ya no está conectado/)
    expect(explainMediaError(dom('InvalidStateError'), 'display')).toMatch(/después de un clic/)
  })

  it('una pista que se corta', () => {
    expect(explainMediaError(new LiveInputError('ended'), 'display')).toMatch(/dejado de compartir/)
    expect(explainMediaError(new LiveInputError('ended'), 'microphone')).toMatch(/desconectado la entrada/)
  })

  it('un error desconocido no se pierde', () => {
    expect(explainMediaError(dom('RaroError', 'algo'), 'microphone')).toMatch(/algo/)
    expect(explainMediaError('texto suelto', 'camera')).toMatch(/la cámara/)
  })
})
