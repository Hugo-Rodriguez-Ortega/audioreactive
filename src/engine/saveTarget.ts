import { t } from '../i18n'
/**
 * Where the exported file ends up.
 *
 * THE DETAIL THAT RULES EVERYTHING ELSE: `showSaveFilePicker` demands a RECENT
 * user gesture. If the picker were opened when a render of several minutes
 * finished, the click's activation would already have expired and the call would
 * fail with `SecurityError` — precisely on the long exports, which are the ones
 * that hurt most to lose.
 *
 * That is why the destination is chosen BEFORE starting, inside the click
 * handler itself, and written at the end. Something better comes for free along
 * the way: if you cancel the dialog, the render is not wasted.
 *
 * Browsers without the API (Firefox, Safari) fall back to the old method: a link
 * with `download`, which leaves the file in the downloads folder.
 */

/** An already chosen destination. It is resolved before the long work and written at the end. */
export interface SaveTarget {
  /** The file's final name (with extension), for interface messages. */
  fileName: string
  /** `true` if the user chose the folder; `false` if it goes to Downloads. */
  chosen: boolean
  write(blob: Blob): Promise<void>
  /**
   * Opens the file to write it IN CHUNKS, as they are produced.
   *
   * It only exists with the folder picker (in Downloads there is no writing half
   * way). The live recording uses it: an hour of video in memory would bring the
   * tab down right as stop is pressed.
   */
  openStream?: () => Promise<WritableSink>
}

/** A destination written in parts and closed (or aborted) at the end. */
export interface WritableSink {
  write(blob: Blob): Promise<void>
  /**
   * Writes at a POSITION in the file. The offline export needs it: the MP4
   * container goes back to note sizes it does not know until the end, so it
   * cannot be written straight through.
   */
  writeAt?(position: number, data: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

interface PickOptions {
  /** The proposed name, with no extension. */
  baseName: string
  /** The extension with no dot: 'mp4', 'png', 'arproj'… */
  extension: string
  /** The MIME type, for the dialog's filter. */
  mimeType: string
  /** The file type's label in the dialog. */
  description: string
  /**
   * Groups the dialogs that should remember the SAME folder. Videos and frames
   * share one; projects go on their own.
   */
  rememberAs: string
}

/** A minimal signature of the API, which TypeScript does not yet ship in its DOM library. */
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
  getFile?: () => Promise<{ size: number }>
  createWritable: () => Promise<{
    write: (
      data: Blob | { type: 'write'; position: number; data: BufferSource },
    ) => Promise<void>
    close: () => Promise<void>
    abort?: () => Promise<void>
  }>
}

/** Can this browser let the folder be chosen? */
export function supportsFilePicker(): boolean {
  return typeof (window as FilePickerWindow).showSaveFilePicker === 'function'
}

/** The user cancelled the dialog. It is not an error: there is nothing to report. */
export class SaveCancelled extends Error {
  constructor() {
    super('Guardado cancelado')
    this.name = 'SaveCancelled'
  }
}

/**
 * Asks for the destination. **It has to be called inside the click handler**,
 * before any long `await`, or the browser will refuse the dialog.
 *
 * It throws `SaveCancelled` if the user closes the dialog without choosing.
 */
export async function pickSaveTarget(options: PickOptions): Promise<SaveTarget> {
  const fileName = `${options.baseName}.${options.extension}`
  const picker = (window as FilePickerWindow).showSaveFilePicker

  if (!picker) return downloadTarget(fileName)

  try {
    const handle = await picker({
      suggestedName: fileName,
      // With a stable `id`, Chrome reopens the dialog in the last folder used
      // for this same kind of file.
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
          // Without `abort` a half-written file would be left on disk.
          await writable.abort?.()
          throw error
        }
        await writable.close()
        // The dialog already left the file on disk, EMPTY. If the write did not
        // really land, what stays behind looks like a good save and is not
        // (it happened with a 1.3 GB project): check it before saying so.
        const onDisk = await handle.getFile?.()
        if (onDisk && onDisk.size !== blob.size) {
          throw new Error(
            t('El fichero quedó incompleto ({0} de {1} bytes)', onDisk.size, blob.size),
          )
        }
      },
      async openStream() {
        const writable = await handle.createWritable()
        return {
          write: (blob) => writable.write(blob),
          writeAt: (position, data) =>
            writable.write({ type: 'write', position, data: data as Uint8Array<ArrayBuffer> }),
          close: () => writable.close(),
          // Without `abort` a half-written file would be left on disk.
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
    // Any other failure of the dialog (browser policy, insecure context…) must
    // not prevent exporting: it falls back to the old method.
    console.warn('No se pudo abrir el selector de carpeta; se usará Descargas:', error)
    return downloadTarget(fileName)
  }
}

/** The old method: a link with `download`, to the downloads folder. */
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
      // Giving the browser time to start the download before releasing the blob.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    },
  }
}

/**
 * The destination folder for a SEQUENCE of frames.
 *
 * A video is one file; a sequence is thousands, and they do not fit the same
 * model: `showSaveFilePicker` asks for a name, not for a place to keep leaving
 * things. Here the folder is asked for ONCE — with the same discipline of doing
 * it inside the click, before the render — and then the frames are written as
 * they come out, without piling them up in memory.
 *
 * Writing as they come out is not a stylistic detail: 3,600 frames of 4K PNG are
 * several gigabytes, and keeping them until the end would bring the tab down
 * right as a long render finished.
 */
export interface SequenceTarget {
  /** The chosen folder's name, for the interface's messages. */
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
 * Can this browser let a folder be chosen?
 *
 * Without this API no sequence is possible: the alternative would be firing off
 * thousands of separate downloads, which no browser allows and no user would
 * want. The interface says so instead of offering a button it cannot honour.
 */
export function supportsDirectoryPicker(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
}

/**
 * Asks for the destination folder. **Inside the click handler**, just like
 * `pickSaveTarget` and for the same reason.
 */
export async function pickSequenceTarget(rememberAs: string): Promise<SequenceTarget> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker
  if (!picker) throw new Error(t('Este navegador no puede elegir una carpeta de destino'))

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
