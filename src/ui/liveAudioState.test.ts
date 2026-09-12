import { describe, expect, it } from 'vitest'
import { INITIAL_LIVE, liveReducer, type LiveEvent, type LiveState } from './liveAudioState'

const pasar = (eventos: LiveEvent[], desde: LiveState = INITIAL_LIVE) =>
  eventos.reduce(liveReducer, desde)

describe('liveReducer', () => {
  it('camino feliz: pedir, empezar, parar', () => {
    const on = pasar([{ type: 'request' }, { type: 'started', label: 'YouTube' }])
    expect(on).toMatchObject({ status: 'on', label: 'YouTube', error: null })
    expect(liveReducer(on, { type: 'stop' })).toMatchObject({ status: 'idle', label: null })
  })

  it('un stream que llega después de Parar no reactiva nada', () => {
    const s = pasar([{ type: 'request' }, { type: 'stop' }, { type: 'started', label: 'tarde' }])
    expect(s.status).toBe('idle')
    expect(s.label).toBeNull()
  })

  it('un fallo al abrir deja el motivo', () => {
    const s = pasar([{ type: 'request' }, { type: 'failed', error: 'sin permiso' }])
    expect(s).toMatchObject({ status: 'error', error: 'sin permiso' })
  })

  it('la pista que se corta pasa a error sin perder qué sonaba', () => {
    const s = pasar([
      { type: 'request' },
      { type: 'started', label: 'BlackHole 2ch' },
      { type: 'ended', error: 'desconectado' },
    ])
    expect(s).toMatchObject({ status: 'error', label: 'BlackHole 2ch', error: 'desconectado' })
  })

  it('un corte sin estar activo no inventa un error', () => {
    expect(liveReducer(INITIAL_LIVE, { type: 'ended', error: 'x' })).toBe(INITIAL_LIVE)
  })

  it('pedir dos veces seguidas no reinicia la petición', () => {
    const pidiendo = liveReducer(INITIAL_LIVE, { type: 'request' })
    expect(liveReducer(pidiendo, { type: 'request' })).toBe(pidiendo)
  })

  it('elegir otra fuente limpia un error y olvida el dispositivo si es pestaña', () => {
    const conError = pasar([{ type: 'request' }, { type: 'failed', error: 'x' }])
    const s = liveReducer(conError, { type: 'select', kind: 'device', deviceId: 'bb22' })
    expect(s).toMatchObject({ status: 'idle', error: null, kind: 'device', deviceId: 'bb22' })
    expect(liveReducer(s, { type: 'select', kind: 'display', deviceId: 'bb22' }).deviceId).toBeNull()
  })
})
