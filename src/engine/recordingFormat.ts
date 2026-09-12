/**
 * En qué formato se graba el directo.
 *
 * MP4 primero: es lo que abre cualquier editor y QuickTime, y Chrome lo graba
 * desde la versión 126. WebM como red para navegadores que no. Sin audio hay que
 * pedir un tipo SOLO de vídeo: si se pide `avc1,mp4a` y no se adjunta pista de
 * audio, `MediaRecorder` falla al arrancar.
 *
 * Recibe la comprobación de soporte en vez de llamar a `MediaRecorder` para
 * poder probar el orden de preferencia sin navegador.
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
