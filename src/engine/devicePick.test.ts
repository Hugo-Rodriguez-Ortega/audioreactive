import { describe, expect, it } from 'vitest'
import { looseLabel, pickDevice } from './devicePick'

const conectados = [
  { deviceId: 'default', label: 'Predeterminado - MacBook Pro Microphone (Built-in)' },
  { deviceId: 'aa11', label: 'MacBook Pro Microphone (Built-in)' },
  { deviceId: 'bb22', label: 'BlackHole 2ch (Virtual)' },
  { deviceId: 'cc33', label: 'Scarlett 2i2 USB (1235:8210)' },
]

describe('pickDevice', () => {
  it('el mismo id gana, aunque la etiqueta haya cambiado', () => {
    expect(pickDevice({ deviceId: 'bb22', label: 'otro nombre' }, conectados)).toEqual({
      device: conectados[2],
      match: 'id',
    })
  })

  it('otro ordenador: mismo nombre, otro id', () => {
    const r = pickDevice({ deviceId: 'zz99', label: 'BlackHole 2ch (Virtual)' }, conectados)
    expect(r.match).toBe('label')
    expect(r.device?.deviceId).toBe('bb22')
  })

  it('el sufijo USB o el prefijo de predeterminado no impiden reconocerlo', () => {
    const r = pickDevice({ deviceId: 'zz99', label: 'Scarlett 2i2 USB (1235:8211)' }, conectados)
    expect(r.match).toBe('label-loose')
    expect(r.device?.deviceId).toBe('cc33')
  })

  it('si no está conectado, lo dice en vez de coger otro', () => {
    expect(pickDevice({ deviceId: 'zz99', label: 'Loopback Audio' }, conectados)).toEqual({
      device: null,
      match: 'none',
    })
  })

  it('sin permiso aún (etiquetas vacías) no adivina', () => {
    const anonimos = conectados.map((d) => ({ ...d, label: '' }))
    expect(pickDevice({ deviceId: 'zz99', label: 'BlackHole 2ch (Virtual)' }, anonimos).match).toBe('unknown')
    // Pero el id sigue valiendo sin etiquetas.
    expect(pickDevice({ deviceId: 'aa11', label: 'x' }, anonimos).match).toBe('id')
  })

  it('nada guardado o nada conectado', () => {
    expect(pickDevice(null, conectados).match).toBe('none')
    expect(pickDevice({ deviceId: 'aa11', label: 'x' }, []).match).toBe('none')
  })
})

describe('looseLabel', () => {
  it('quita prefijo de predeterminado y sufijo de fabricante', () => {
    expect(looseLabel('Default - Scarlett 2i2 USB (1235:8210)')).toBe('scarlett 2i2 usb')
  })
})
