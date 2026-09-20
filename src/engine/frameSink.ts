/**
 * Where the offline render's frames go (item 12 of the plan).
 *
 * The loop that draws frame by frame — precomputed spectrogram, exact song
 * instants, videos seeked, echo pre-roll — is ONE (`renderOffline`, in the
 * exporter). What changes is what is done with each frame: encoding it into an
 * MP4/WebM, writing it as a PNG into a folder or, the day there is a desktop
 * build, handing it to a native encoder (ProRes, H.265, video with alpha) the
 * browser does not have.
 *
 * Splitting it now is cheap; doing it with Tauri already on top would have
 * forced changes to the loop, which is exactly what guarantees the export
 * matches the preview. A new destination means implementing this interface and
 * nothing else.
 */
export interface FrameSinkInfo {
  /** The canvas with the frame already drawn, at its FINAL size (downscaled if supersampled). */
  canvas: HTMLCanvasElement
  width: number
  height: number
  fps: number
  /** How many frames are going to arrive. */
  frames: number
  /**
   * The audio of the stretch, for whoever wants to put it in the file. It is a
   * function and not the buffer: trimming it costs memory (five minutes in
   * stereo is ~100 MB), and a PNG sequence does not need it.
   */
  audio: () => AudioBuffer
}

export interface FrameSink {
  /** Before the first frame: open the encoder, the file… */
  begin(info: FrameSinkInfo): Promise<void>
  /** Frame `index` is already on the canvas; `time` in seconds from the start of the stretch. */
  frame(index: number, time: number, duration: number): Promise<void>
  /** No more are coming: close whatever is open. */
  finish(): Promise<void>
  /** Cancelled or failed: release whatever is open without leaving anything half-done. */
  cancel(): Promise<void>
}
