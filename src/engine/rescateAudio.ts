/**
 * Rescate de audios que el navegador no sabe leer.
 *
 * Chrome no decodifica AIFF, CAF ni ALAC — ni por el elemento `<audio>` ni por
 * `decodeAudioData`, que comparten el mismo backend. Y son justo los formatos
 * que salen de rekordbox, de Logic y de una biblioteca de Apple Music: el
 * primer archivo que arrastra alguien que viene del mundo DJ tiene muchas
 * papeletas de ser un AIFF.
 *
 * La parte buena es que AIFF y CAF son, casi siempre, PCM SIN COMPRIMIR: los
 * mismos números que un WAV, con otra cabecera y —en el AIFF— con los bytes al
 * revés. Rehacerlos como WAV es cuestión de leer la cabecera y darle la vuelta
 * a las muestras, y eso Chrome sí lo reproduce. No hace falta ninguna librería
 * ni descomprimir nada.
 *
 * Lo que NO se puede rescatar así es lo que viene comprimido con un códec que
 * el navegador no trae (ALAC, WMA): ahí no hay nada que reordenar, hay que
 * decodificar. Para eso `detectarFormato` da el nombre del formato y la app
 * dice qué hacer, que es infinitamente mejor que el silencio de antes.
 */

/** Etiqueta legible del formato, deducida de los primeros bytes del fichero. */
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
 * Qué formato es, mirando los bytes y no la extensión.
 *
 * La extensión miente a menudo (un `.m4a` puede ser AAC o ALAC, y sólo uno de
 * los dos se reproduce), y el mensaje de error tiene que nombrar lo que el
 * fichero ES para que el consejo que lo acompaña sirva de algo.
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
  // Trama MP3 suelta, sin etiqueta ID3 delante.
  if (v.getUint8(0) === 0xff && (v.getUint8(1) & 0xe0) === 0xe0) return 'MP3'
  // Cabecera ASF de Windows Media: GUID fijo.
  if (v.getUint32(0, false) === 0x3026b275) return 'WMA'
  if (texto(v, 4) === 'ftyp') {
    // Dentro de un MP4 el códec real no está aquí, pero `alac` aparece siempre
    // como identificador de la pista; con buscarlo en el primer trozo basta.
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

/** Muestras PCM sueltas, ya listas para empaquetar como WAV. */
interface Pcm {
  datos: Uint8Array<ArrayBuffer>
  canales: number
  frecuencia: number
  bits: number
  /** PCM entero (WAV formato 1) o coma flotante (WAV formato 3). */
  flotante: boolean
}

/**
 * Empaqueta PCM como WAV.
 *
 * WAV siempre es little-endian, así que quien llame tiene que haber dado ya la
 * vuelta a los bytes si venían al revés.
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
  // La VISTA, no `datos.buffer`: las muestras son un trozo del fichero original
  // (el `SSND` de un AIFF empieza pasada la cabecera), y pasar el buffer entero
  // metía en el WAV el fichero completo desde el byte cero — sonaba a ruido.
  return new Blob([cab, pcm.datos], { type: 'audio/wav' })
}

/** Le da la vuelta a los bytes de cada muestra (big-endian → little-endian). */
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
 * La frecuencia de muestreo del AIFF viene como un `extended` de 80 bits del
 * 68000 — un formato de coma flotante que ya no usa nadie más y que JavaScript
 * no sabe leer. Son 44.100 escritos de una forma muy rebuscada.
 */
function leerExtended80(v: DataView, pos: number): number {
  const exponente = ((v.getUint8(pos) & 0x7f) << 8) | v.getUint8(pos + 1)
  let mantisa = 0
  for (let i = 0; i < 8; i++) mantisa = mantisa * 256 + v.getUint8(pos + 2 + i)
  if (exponente === 0 && mantisa === 0) return 0
  const signo = v.getUint8(pos) & 0x80 ? -1 : 1
  return signo * mantisa * Math.pow(2, exponente - 16383 - 63)
}

/** AIFF/AIFC sin comprimir → PCM. `null` si viene comprimido con algo. */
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
      // Los dos primeros campos son desplazamiento y tamaño de bloque; en la
      // práctica valen 0, pero saltárselos a ciegas rompería el audio si no.
      const desplazamiento = v.getUint32(cuerpo, false)
      const inicio = cuerpo + 8 + desplazamiento
      datos = new Uint8Array(buffer, inicio, Math.max(0, largo - 8 - desplazamiento))
    }
    // Los trozos de un IFF van alineados a par: sin redondear, el siguiente
    // encabezado se lee desplazado un byte y todo lo que venga detrás es basura.
    pos = cuerpo + largo + (largo % 2)
  }

  if (!datos || !canales || !frecuencia || !bits) return null

  // `sowt` es PCM con los bytes ya al revés (lo que escribe macOS a menudo);
  // `fl32`/`FL32` es coma flotante de 32 bits, también sin comprimir.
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

/** CAF con muestras `lpcm` → PCM. `null` si trae otro códec dentro. */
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
    // El tamaño es un entero de 64 bits; la parte alta sólo importaría con
    // ficheros de más de 4 GB, que aquí no se van a dar.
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
      // Los primeros 4 bytes del trozo `data` son un contador de ediciones.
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
 * Intenta rehacer como WAV un audio que el navegador ha rechazado.
 *
 * Devuelve `null` cuando no hay nada que hacer sin un decodificador de verdad
 * (ALAC, WMA, un AIFF comprimido): en ese caso el que llama avisa al usuario.
 */
export async function rescatarComoWav(file: Blob): Promise<Blob | null> {
  const buffer = await file.arrayBuffer()
  try {
    const pcm = pcmDeAiff(buffer) ?? pcmDeCaf(buffer)
    if (!pcm) return null
    // WAV entero sólo admite 8, 16, 24 y 32 bits; en coma flotante, 32 y 64.
    const admitido = pcm.flotante
      ? pcm.bits === 32 || pcm.bits === 64
      : pcm.bits === 8 || pcm.bits === 16 || pcm.bits === 24 || pcm.bits === 32
    if (!admitido) return null
    return aWav(pcm)
  } catch {
    // Un fichero truncado o con una cabecera rara no debe tumbar la carga: es
    // exactamente el mismo caso que "no se puede rescatar".
    return null
  }
}
