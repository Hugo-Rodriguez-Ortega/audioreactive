import { describe, expect, it } from 'vitest'
import { detectarFormato, rescatarComoWav } from './rescateAudio'

/**
 * Los ficheros se fabrican aquí byte a byte en vez de traer un AIFF de muestra:
 * lo que se está comprobando es precisamente la LECTURA de la cabecera, y un
 * binario opaco en el repositorio no dejaría ver qué caso cubre cada test ni
 * permitiría cambiar un solo campo (los bytes al revés, la frecuencia rara, el
 * trozo de tamaño impar) para provocar el fallo que se quiere descartar.
 */

const RATE = 44100

/** Escribe cuatro letras ASCII. */
function marca(v: DataView, pos: number, s: string) {
  for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i))
}

/** La frecuencia de un AIFF va en coma flotante de 80 bits del 68000. */
function extended80(v: DataView, pos: number, valor: number) {
  const exponente = Math.floor(Math.log2(valor))
  const mantisa = valor / Math.pow(2, exponente)
  v.setUint16(pos, exponente + 16383, false)
  // 64 bits de mantisa, con el bit implícito puesto: se escribe en dos mitades
  // porque `setBigUint64` obligaría a arrastrar BigInt por todo el test.
  const alta = Math.floor(mantisa * 0x80000000)
  v.setUint32(pos + 2, alta, false)
  v.setUint32(pos + 6, 0, false)
}

/**
 * AIFF de 16 bits, dos canales y `frames` muestras, con las muestras en el
 * orden que pida `compresion` ('NONE' = big-endian, 'sowt' = little-endian).
 */
function aiff(frames: number, compresion: 'NONE' | 'sowt' | 'ima4' = 'NONE'): Blob {
  const aifc = compresion !== 'NONE'
  const datos = frames * 4
  const commLargo = aifc ? 24 : 18
  const total = 12 + 8 + commLargo + 8 + 8 + datos
  const buf = new ArrayBuffer(total)
  const v = new DataView(buf)

  marca(v, 0, 'FORM')
  v.setUint32(4, total - 8, false)
  marca(v, 8, aifc ? 'AIFC' : 'AIFF')

  marca(v, 12, 'COMM')
  v.setUint32(16, commLargo, false)
  v.setUint16(20, 2, false) // canales
  v.setUint32(22, frames, false)
  v.setUint16(26, 16, false) // bits
  extended80(v, 28, RATE)
  if (aifc) {
    marca(v, 38, compresion)
    v.setUint16(42, 0, false) // nombre legible, vacío
  }

  const ssnd = 12 + 8 + commLargo
  marca(v, ssnd, 'SSND')
  v.setUint32(ssnd + 4, 8 + datos, false)
  v.setUint32(ssnd + 8, 0, false) // desplazamiento
  v.setUint32(ssnd + 12, 0, false) // tamaño de bloque
  for (let i = 0; i < frames; i++) {
    const muestra = 1000 + i
    const pos = ssnd + 16 + i * 4
    // El mismo valor en los dos canales, escrito como diga el formato.
    v.setInt16(pos, muestra, compresion === 'sowt')
    v.setInt16(pos + 2, muestra, compresion === 'sowt')
  }
  return new Blob([buf])
}

/** Lee la cabecera de un WAV ya construido. */
async function leerWav(blob: Blob) {
  const buf = await blob.arrayBuffer()
  const v = new DataView(buf)
  const txt = (p: number) => String.fromCharCode(...new Uint8Array(buf, p, 4))
  return {
    riff: txt(0),
    wave: txt(8),
    formato: v.getUint16(20, true),
    canales: v.getUint16(22, true),
    frecuencia: v.getUint32(24, true),
    bits: v.getUint16(34, true),
    datos: new DataView(buf, 44),
  }
}

describe('detectarFormato', () => {
  it('reconoce un AIFF por sus bytes, no por la extensión', async () => {
    const cabecera = await aiff(4).arrayBuffer()
    expect(detectarFormato(cabecera)).toBe('AIFF')
  })

  it('distingue ALAC de un M4A normal', () => {
    // Los dos son ficheros MP4; sólo el códec de dentro decide si Chrome puede.
    const conAlac = new Uint8Array(64)
    conAlac.set([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70], 0) // ....ftyp
    conAlac.set([0x61, 0x6c, 0x61, 0x63], 40) // 'alac'
    expect(detectarFormato(conAlac.buffer)).toBe('ALAC')

    const sinAlac = new Uint8Array(64)
    sinAlac.set([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70], 0)
    expect(detectarFormato(sinAlac.buffer)).toBe('MP4/M4A')
  })

  it('un fichero que no es audio no se hace pasar por uno', () => {
    const texto = new TextEncoder().encode('esto no es un audio, es un texto largo')
    expect(detectarFormato(texto.buffer as ArrayBuffer)).toBe('desconocido')
  })
})

describe('rescatarComoWav', () => {
  it('un AIFF sin comprimir sale como WAV con las mismas muestras', async () => {
    const wav = await rescatarComoWav(aiff(3))
    expect(wav).not.toBeNull()
    const r = await leerWav(wav!)
    expect(r.riff).toBe('RIFF')
    expect(r.wave).toBe('WAVE')
    expect(r.formato).toBe(1)
    expect(r.canales).toBe(2)
    expect(r.frecuencia).toBe(RATE)
    expect(r.bits).toBe(16)
    // Las muestras tienen que llegar con su valor, ya en little-endian: si los
    // bytes se quedaran del revés el archivo se reproduciría como ruido blanco
    // a todo volumen, que es peor que no sonar.
    expect(r.datos.getInt16(0, true)).toBe(1000)
    expect(r.datos.getInt16(4, true)).toBe(1001)
    expect(r.datos.getInt16(8, true)).toBe(1002)
  })

  it('un AIFC `sowt` ya viene al derecho y no se toca', async () => {
    const wav = await rescatarComoWav(aiff(2, 'sowt'))
    const r = await leerWav(wav!)
    expect(r.datos.getInt16(0, true)).toBe(1000)
    expect(r.datos.getInt16(4, true)).toBe(1001)
  })

  it('un AIFF comprimido no se rescata: hay que decodificarlo de verdad', async () => {
    expect(await rescatarComoWav(aiff(2, 'ima4'))).toBeNull()
  })

  it('un fichero que no es AIFF ni CAF devuelve null sin reventar', async () => {
    const basura = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])])
    expect(await rescatarComoWav(basura)).toBeNull()
  })
})
