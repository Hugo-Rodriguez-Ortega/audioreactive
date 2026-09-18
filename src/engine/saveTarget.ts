/**
 * Dónde acaba el archivo que se exporta.
 *
 * EL DETALLE QUE MANDA SOBRE TODO LO DEMÁS: `showSaveFilePicker` exige un gesto
 * del usuario RECIENTE. Si se abriera el selector al terminar un render de
 * varios minutos, la activación del clic ya habría caducado y la llamada
 * fallaría con `SecurityError` — justo en los exports largos, que son los que
 * más duele perder.
 *
 * Por eso el destino se elige ANTES de empezar, dentro del propio manejador del
 * clic, y se escribe al final. De paso sale gratis algo mejor: si cancelas el
 * diálogo, no se desperdicia el render.
 *
 * Los navegadores sin la API (Firefox, Safari) caen al método de siempre: un
 * enlace con `download`, que deja el archivo en la carpeta de descargas.
 */

/** Destino ya elegido. Se resuelve antes del trabajo largo y se escribe al final. */
export interface SaveTarget {
  /** Nombre final del fichero (con extensión), para mensajes de la interfaz. */
  fileName: string
  /** `true` si el usuario eligió la carpeta; `false` si va a Descargas. */
  chosen: boolean
  write(blob: Blob): Promise<void>
  /**
   * Abre el fichero para escribirlo POR TROZOS, según se van produciendo.
   *
   * Solo existe con el selector de carpeta (en Descargas no se puede escribir a
   * medias). Lo usa la grabación en directo: una hora de vídeo en memoria
   * tumbaría la pestaña justo al pulsar parar.
   */
  openStream?: () => Promise<WritableSink>
}

/** Destino que se escribe por partes y se cierra (o se aborta) al final. */
export interface WritableSink {
  write(blob: Blob): Promise<void>
  /**
   * Escribe en una POSICIÓN del fichero. La necesita el export offline: el
   * contenedor MP4 vuelve atrás a apuntar tamaños que no sabe hasta el final,
   * así que no se puede escribir solo de corrido.
   */
  writeAt?(position: number, data: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

interface PickOptions {
  /** Nombre propuesto, sin extensión. */
  baseName: string
  /** Extensión sin punto: 'mp4', 'png', 'arproj'… */
  extension: string
  /** Tipo MIME, para el filtro del diálogo. */
  mimeType: string
  /** Etiqueta del tipo de fichero en el diálogo. */
  description: string
  /**
   * Agrupa los diálogos que deben recordar la MISMA carpeta. Los vídeos y los
   * fotogramas comparten uno; los proyectos van por su cuenta.
   */
  rememberAs: string
}

/** Firma mínima de la API, que TypeScript todavía no trae en su librería DOM. */
interface FilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string
    id?: string
    startIn?: string
    types?: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandleLike>
}

interface FileSystemFileHandleLike {
  name: string
  createWritable: () => Promise<{
    write: (
      data: Blob | { type: 'write'; position: number; data: BufferSource },
    ) => Promise<void>
    close: () => Promise<void>
    abort?: () => Promise<void>
  }>
}

/** ¿Puede este navegador dejar elegir la carpeta? */
export function supportsFilePicker(): boolean {
  return typeof (window as FilePickerWindow).showSaveFilePicker === 'function'
}

/** El usuario canceló el diálogo. No es un error: no hay nada que contar. */
export class SaveCancelled extends Error {
  constructor() {
    super('Guardado cancelado')
    this.name = 'SaveCancelled'
  }
}

/**
 * Pide el destino. **Hay que llamarla dentro del manejador del clic**, antes de
 * cualquier `await` largo, o el navegador rechazará el diálogo.
 *
 * Lanza `SaveCancelled` si el usuario cierra el diálogo sin elegir.
 */
export async function pickSaveTarget(options: PickOptions): Promise<SaveTarget> {
  const fileName = `${options.baseName}.${options.extension}`
  const picker = (window as FilePickerWindow).showSaveFilePicker

  if (!picker) return downloadTarget(fileName)

  try {
    const handle = await picker({
      suggestedName: fileName,
      // Con un `id` estable, Chrome vuelve a abrir el diálogo en la última
      // carpeta que se usó para este mismo tipo de fichero.
      id: `audioreactive-${options.rememberAs}`,
      startIn: 'downloads',
      types: [
        {
          description: options.description,
          accept: { [options.mimeType]: [`.${options.extension}`] },
        },
      ],
    })
    return {
      fileName: handle.name,
      chosen: true,
      async write(blob) {
        const writable = await handle.createWritable()
        try {
          await writable.write(blob)
        } catch (error) {
          // Sin `abort` quedaría un fichero a medias en el disco.
          await writable.abort?.()
          throw error
        }
        await writable.close()
      },
      async openStream() {
        const writable = await handle.createWritable()
        return {
          write: (blob) => writable.write(blob),
          writeAt: (position, data) =>
            writable.write({ type: 'write', position, data: data as Uint8Array<ArrayBuffer> }),
          close: () => writable.close(),
          // Sin `abort` quedaría un fichero a medias en el disco.
          abort: async () => {
            await writable.abort?.()
          },
        }
      },
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new SaveCancelled()
    }
    // Cualquier otro fallo del diálogo (política del navegador, contexto no
    // seguro…) no debe impedir exportar: se cae al método de siempre.
    console.warn('No se pudo abrir el selector de carpeta; se usará Descargas:', error)
    return downloadTarget(fileName)
  }
}

/** Método de siempre: un enlace con `download`, a la carpeta de descargas. */
function downloadTarget(fileName: string): SaveTarget {
  return {
    fileName,
    chosen: false,
    async write(blob) {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      // Dar tiempo al navegador a arrancar la descarga antes de soltar el blob.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    },
  }
}

/**
 * Carpeta de destino para una SECUENCIA de fotogramas.
 *
 * Un vídeo es un fichero; una secuencia son miles, y no caben en el mismo
 * modelo: `showSaveFilePicker` pide un nombre, no un sitio donde ir dejando
 * cosas. Aquí se pide la carpeta UNA vez —con la misma disciplina de hacerlo
 * dentro del clic, antes del render— y luego se van escribiendo los fotogramas
 * según salen, sin acumularlos en memoria.
 *
 * Escribir según salen no es un detalle de estilo: 3.600 fotogramas de 4K en
 * PNG son varios gigas, y guardarlos para el final tumbaría la pestaña justo al
 * terminar un render largo.
 */
export interface SequenceTarget {
  /** Nombre de la carpeta elegida, para los mensajes de la interfaz. */
  folderName: string
  writeFrame(fileName: string, blob: Blob): Promise<void>
}

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: {
    id?: string
    mode?: 'read' | 'readwrite'
    startIn?: string
  }) => Promise<FileSystemDirectoryHandleLike>
}

interface FileSystemDirectoryHandleLike {
  name: string
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<FileSystemFileHandleLike>
}

/**
 * ¿Puede este navegador dejar elegir una carpeta?
 *
 * Sin esta API no hay secuencia posible: la alternativa sería lanzar miles de
 * descargas sueltas, que ningún navegador permite y ningún usuario querría. La
 * interfaz lo dice en vez de ofrecer un botón que no puede cumplir.
 */
export function supportsDirectoryPicker(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
}

/**
 * Pide la carpeta de destino. **Dentro del manejador del clic**, igual que
 * `pickSaveTarget` y por el mismo motivo.
 */
export async function pickSequenceTarget(rememberAs: string): Promise<SequenceTarget> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker
  if (!picker) throw new Error('Este navegador no puede elegir una carpeta de destino')

  let handle: FileSystemDirectoryHandleLike
  try {
    handle = await picker({
      id: `audioreactive-${rememberAs}`,
      mode: 'readwrite',
      startIn: 'downloads',
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new SaveCancelled()
    }
    throw error
  }

  return {
    folderName: handle.name,
    async writeFrame(fileName, blob) {
      const fichero = await handle.getFileHandle(fileName, { create: true })
      const writable = await fichero.createWritable()
      try {
        await writable.write(blob)
      } catch (error) {
        await writable.abort?.()
        throw error
      }
      await writable.close()
    },
  }
}
