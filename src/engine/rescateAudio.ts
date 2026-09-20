/**
 * Rescuing audio the browser cannot read.
 *
 * Chrome decodes neither AIFF, CAF nor ALAC — not through the `<audio>` element
 * nor through `decodeAudioData`, which share the same backend. And they are
 * precisely the formats that come out of rekordbox, Logic and an Apple Music
 * library: the first file dragged in by someone from the DJ world stands a very
 * good chance of being an AIFF.
 *
 * The good part is that AIFF and CAF are, almost always, UNCOMPRESSED PCM: the
 * same numbers as a WAV, with a different header and — in AIFF — with the bytes
 * the other way round. Rebuilding them as a WAV is a matter of reading the
 * header and flipping the samples, and that Chrome does play. No library and no
 * decompression are needed.
 *
 * What CANNOT be rescued this way is anything compressed with a codec the
 * browser does not carry (ALAC, WMA): there is nothing to reorder there, it has
 * to be decoded. For that `detectarFormato` gives the format's name and the app
 * says what to do, which is infinitely better than the old silence.
 */

/** A readable label for the format, deduced from the file's first bytes. */
export type Formato =
  | 'MP3'
  | 'WAV'
  | 'AIFF'
  | 'CAF'
  | 'FLAC'
  | 'OGG'
  | 'MP4/M4A'
  | 'ALAC'
  | 'WMA'
  | 'desconocido'

const texto = (v: DataView, pos: number, largo = 4) => {
  let s = ''
  for (let i = 0; i < largo; i++) s += String.fromCharCode(v.getUint8(pos + i))
  return s
}

/**
 * Which format it is, by looking at the bytes and not at the extension.
 *
 * The extension lies often (an `.m4a` can be AAC or ALAC, and only one of the
 * two plays), and the error message has to name what the file IS for the advice
 * accompanying it to be of any use.
 */
export function detectarFormato(cabecera: ArrayBuffer): Formato {
  if (cabecera.byteLength < 12) return 'desconocido'
  const v = new DataView(cabecera)
  const m4 = texto(v, 0)

  if (m4 === 'RIFF' && texto(v, 8) === 'WAVE') return 'WAV'
  if (m4 === 'FORM') {
    const tipo = texto(v, 8)
    if (tipo === 'AIFF' || tipo === 'AIFC') return 'AIFF'
  }
  if (m4 === 'caff') return 'CAF'
  if (m4 === 'fLaC') return 'FLAC'
  if (m4 === 'OggS') return 'OGG'
  if (m4 === 'ID3') return 'MP3'
  // A loose MP3 frame, with no ID3 tag in front.
  if (v.getUint8(0) === 0xff && (v.getUint8(1) & 0xe0) === 0xe0) return 'MP3'
  // Windows Media's ASF header: a fixed GUID.
  if (v.getUint32(0, false) === 0x3026b275) return 'WMA'
  if (texto(v, 4) === 'ftyp') {
    // Inside an MP4 the real codec is not here, but `alac` always appears as
    // the track's identifier; looking for it in the first chunk is enough.
    const bytes = new Uint8Array(cabecera)
    for (let i = 0; i < bytes.length - 4; i++) {
      if (bytes[i] === 0x61 && bytes[i + 1] === 0x6c && bytes[i + 2] === 0x61 && bytes[i + 3] === 0x63) {
        return 'ALAC'
      }
    }
    return 'MP4/M4A'
  }
  return 'desconocido'
}

/** Loose PCM samples, ready to be packed as a WAV. */
interface Pcm {
  datos: Uint8Array<ArrayBuffer>
  canales: number
  frecuencia: number
  bits: number
  /** Integer PCM (WAV format 1) or floating point (WAV format 3). */
  flotante: boolean
}

/**
 * Packs PCM as a WAV.
 *
 * WAV is always little-endian, so the caller has to have flipped the bytes
 * already if they arrived the other way round.
 */
function aWav(pcm: Pcm): Blob {
  const bytesPorFrame = (pcm.bits / 8) * pcm.canales
  const cab = new ArrayBuffer(44)
  const v = new DataView(cab)
  const marca = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i))
  }
  marca(0, 'RIFF')
  v.setUint32(4, 36 + pcm.datos.length, true)
  marca(8, 'WAVE')
  marca(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, pcm.flotante ? 3 : 1, true)
  v.setUint16(22, pcm.canales, true)
  v.setUint32(24, pcm.frecuencia, true)
  v.setUint32(28, pcm.frecuencia * bytesPorFrame, true)
  v.setUint16(32, bytesPorFrame, true)
  v.setUint16(34, pcm.bits, true)
  marca(36, 'data')
  v.setUint32(40, pcm.datos.length, true)
  // The VIEW, not `datos.buffer`: the samples are a slice of the original file
  // (an AIFF's `SSND` starts past the header), and passing the whole buffer put
  // the complete file from byte zero into the WAV — it sounded like noise.
  return new Blob([cab, pcm.datos], { type: 'audio/wav' })
}

/** Flips each sample's bytes (big-endian → little-endian). */
function voltear(datos: Uint8Array<ArrayBuffer>, bits: number): Uint8Array<ArrayBuffer> {
  const paso = bits / 8
  if (paso < 2) return datos
  const fuera = new Uint8Array(datos.length)
  for (let i = 0; i + paso <= datos.length; i += paso) {
    for (let b = 0; b < paso; b++) fuera[i + b] = datos[i + paso - 1 - b]
  }
  return fuera
}

/**
 * An AIFF's sample rate comes as a 68000 80-bit `extended` — a floating point
 * format nobody else uses any more and that JavaScript cannot read. It is 44,100
 * written in a very convoluted way.
 */
function leerExtended80(v: DataView, pos: number): number {
  const exponente = ((v.getUint8(pos) & 0x7f) << 8) | v.getUint8(pos + 1)
  let mantisa = 0
  for (let i = 0; i < 8; i++) mantisa = mantisa * 256 + v.getUint8(pos + 2 + i)
  if (exponente === 0 && mantisa === 0) return 0
  const signo = v.getUint8(pos) & 0x80 ? -1 : 1
  return signo * mantisa * Math.pow(2, exponente - 16383 - 63)
}

/** Uncompressed AIFF/AIFC → PCM. `null` if it comes compressed with something. */
function pcmDeAiff(buffer: ArrayBuffer): Pcm | null {
  const v = new DataView(buffer)
  if (texto(v, 0) !== 'FORM') return null
  const tipo = texto(v, 8)
  if (tipo !== 'AIFF' && tipo !== 'AIFC') return null

  let canales = 0
  let frecuencia = 0
  let bits = 0
  let compresion = 'NONE'
  let datos: Uint8Array<ArrayBuffer> | null = null

  let pos = 12
  while (pos + 8 <= buffer.byteLength) {
    const id = texto(v, pos)
    const largo = v.getUint32(pos + 4, false)
    const cuerpo = pos + 8
    if (id === 'COMM') {
      canales = v.getUint16(cuerpo, false)
      bits = v.getUint16(cuerpo + 6, false)
      frecuencia = Math.round(leerExtended80(v, cuerpo + 8))
      if (tipo === 'AIFC' && largo >= 22) compresion = texto(v, cuerpo + 18)
    } else if (id === 'SSND') {
      // The first two fields are offset and block size; in practice they are 0,
      // but skipping them blindly would break the audio if they were not.
      const desplazamiento = v.getUint32(cuerpo, false)
      const inicio = cuerpo + 8 + desplazamiento
      datos = new Uint8Array(buffer, inicio, Math.max(0, largo - 8 - desplazamiento))
    }
    // An IFF's chunks are aligned to even boundaries: without rounding, the next
    // header is read one byte off and everything behind it is rubbish.
    pos = cuerpo + largo + (largo % 2)
  }

  if (!datos || !canales || !frecuencia || !bits) return null

  // `sowt` is PCM with the bytes already flipped (what macOS often writes);
  // `fl32`/`FL32` is 32-bit floating point, also uncompressed.
  const flotante = compresion === 'fl32' || compresion === 'FL32'
  if (compresion !== 'NONE' && compresion !== 'sowt' && !flotante) return null
  const yaEsLittleEndian = compresion === 'sowt'

  return {
    datos: yaEsLittleEndian ? datos : voltear(datos, bits),
    canales,
    frecuencia,
    bits,
    flotante,
  }
}

/** A CAF with `lpcm` samples → PCM. `null` if it carries another codec inside. */
function pcmDeCaf(buffer: ArrayBuffer): Pcm | null {
  const v = new DataView(buffer)
  if (texto(v, 0) !== 'caff') return null

  let canales = 0
  let frecuencia = 0
  let bits = 0
  let flotante = false
  let bigEndian = false
  let datos: Uint8Array<ArrayBuffer> | null = null

  let pos = 8
  while (pos + 12 <= buffer.byteLength) {
    const id = texto(v, pos)
    // The size is a 64-bit integer; the high part would only matter with files
    // over 4 GB, which are not going to turn up here.
    const largo = Number(v.getBigInt64(pos + 4, false))
    const cuerpo = pos + 12
    if (id === 'desc') {
      frecuencia = Math.round(v.getFloat64(cuerpo, false))
      if (texto(v, cuerpo + 8) !== 'lpcm') return null
      const banderas = v.getUint32(cuerpo + 12, false)
      flotante = (banderas & 1) !== 0
      bigEndian = (banderas & 2) === 0
      canales = v.getUint32(cuerpo + 24, false)
      bits = v.getUint32(cuerpo + 28, false)
    } else if (id === 'data') {
      // The `data` chunk's first 4 bytes are an edit counter.
      const largoReal = largo < 0 ? buffer.byteLength - cuerpo - 4 : largo - 4
      datos = new Uint8Array(buffer, cuerpo + 4, Math.max(0, largoReal))
    }
    if (largo < 0) break
    pos = cuerpo + largo
  }

  if (!datos || !canales || !frecuencia || !bits) return null
  return { datos: bigEndian ? voltear(datos, bits) : datos, canales, frecuencia, bits, flotante }
}

/**
 * Tries to rebuild as a WAV an audio file the browser has rejected.
 *
 * It returns `null` when there is nothing to be done without a real decoder
 * (ALAC, WMA, a compressed AIFF): in that case the caller warns the user.
 */
export async function rescatarComoWav(file: Blob): Promise<Blob | null> {
  const buffer = await file.arrayBuffer()
  try {
    const pcm = pcmDeAiff(buffer) ?? pcmDeCaf(buffer)
    if (!pcm) return null
    // Integer WAV only takes 8, 16, 24 and 32 bits; floating point, 32 and 64.
    const admitido = pcm.flotante
      ? pcm.bits === 32 || pcm.bits === 64
      : pcm.bits === 8 || pcm.bits === 16 || pcm.bits === 24 || pcm.bits === 32
    if (!admitido) return null
    return aWav(pcm)
  } catch {
    // A truncated file or one with an odd header must not bring the load down:
    // it is exactly the same case as "it cannot be rescued".
    return null
  }
}
