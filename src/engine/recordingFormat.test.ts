import { describe, expect, it } from 'vitest'
import { pickRecordingFormat } from './recordingFormat'

const soporta = (...tipos: string[]) => (t: string) => tipos.includes(t)

describe('pickRecordingFormat', () => {
  it('MP4 con audio si el navegador lo graba', () => {
    expect(pickRecordingFormat(true, soporta('video/mp4;codecs=avc1,mp4a.40.2', 'video/webm'))).toEqual({
      mimeType: 'video/mp4;codecs=avc1,mp4a.40.2',
      extension: 'mp4',
    })
  })

  it('sin audio nunca pide un tipo con pista de audio', () => {
    const r = pickRecordingFormat(false, soporta('video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9'))
    expect(r).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' })
  })

  it('WebM como red cuando no hay MP4', () => {
    expect(pickRecordingFormat(true, soporta('video/webm;codecs=vp8,opus'))?.extension).toBe('webm')
  })

  it('nada soportado: null', () => {
    expect(pickRecordingFormat(true, () => false)).toBeNull()
  })
})
