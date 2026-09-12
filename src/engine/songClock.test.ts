import { describe, expect, it } from 'vitest'
import { songClock, type SongClockInput } from './songClock'

const base: SongClockInput = {
  offline: false,
  offlineTime: 0,
  live: false,
  liveElapsed: 0,
  playing: false,
  fileTime: 0,
  latency: 0.046,
}

describe('songClock', () => {
  it('offline manda el exportador, sin congelar y sin tocar vídeos', () => {
    expect(songClock({ ...base, offline: true, offlineTime: 12.5, live: true, liveElapsed: 99 })).toEqual({
      songTime: 12.5,
      frozen: false,
      videos: 'none',
    })
  })

  it('fichero sonando: posición menos latencia', () => {
    const r = songClock({ ...base, playing: true, fileTime: 10 })
    expect(r.songTime).toBeCloseTo(9.954)
    expect(r.frozen).toBe(false)
    expect(r.videos).toBe('file')
  })

  it('fichero en pausa: congelado', () => {
    expect(songClock({ ...base, fileTime: 3 }).frozen).toBe(true)
  })

  it('nunca negativo al principio de la pista', () => {
    expect(songClock({ ...base, playing: true, fileTime: 0.01 }).songTime).toBe(0)
  })

  it('en directo el tiempo corre aunque el fichero esté en pausa, y sin latencia', () => {
    const r = songClock({ ...base, live: true, liveElapsed: 7.25, playing: false, fileTime: 40 })
    expect(r).toEqual({ songTime: 7.25, frozen: false, videos: 'live' })
  })
})
