/**
 * Which format live input is recorded in.
 *
 * MP4 first: it is what every editor and QuickTime open, and Chrome has
 * recorded it since version 126. WebM as a net for browsers that do not. With
 * no audio a VIDEO-ONLY type has to be requested: asking for `avc1,mp4a`
 * without attaching an audio track makes `MediaRecorder` fail to start.
 *
 * It takes the support check as an argument instead of calling `MediaRecorder`
 * itself, so the order of preference can be tested with no browser.
 */

export interface RecordingFormat {
  mimeType: string
  extension: 'mp4' | 'webm'
}

const CANDIDATOS = {
  withAudio: [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ],
  videoOnly: [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ],
}

export function pickRecordingFormat(
  withAudio: boolean,
  isTypeSupported: (type: string) => boolean,
): RecordingFormat | null {
  const tipo = CANDIDATOS[withAudio ? 'withAudio' : 'videoOnly'].find((t) => isTypeSupported(t))
  if (!tipo) return null
  return { mimeType: tipo, extension: tipo.startsWith('video/mp4') ? 'mp4' : 'webm' }
}
