/**
 * Which video frame belongs to each instant of the song.
 *
 * Everything here is a FUNCTION of song time, stateless, and not out of
 * elegance: it is what makes dragging the playhead always land in the same
 * place, every pass of the loop look the same, and the exported video match the
 * preview. The engine already treated videos this way — position by the modulo
 * of audio time, never a clock of their own — and this respects that.
 *
 * It lives outside `VisualEngine` because the engine needs WebGL to exist and
 * this is arithmetic: here it can really be tested.
 */

import type { Tempo, VideoClip } from '../store/tree'

/** Always-positive modulo (JavaScript's `%` keeps the sign). */
export function positiveMod(value: number, span: number): number {
  if (!(span > 0)) return 0
  return ((value % span) + span) % span
}

/** One bar's duration in seconds. */
export function barSeconds(tempo: Tempo): number {
  const beat = 60 / Math.max(1, tempo.bpm)
  return beat * Math.max(1, tempo.beatsPerBar)
}

/**
 * The stretch of video that repeats, resolved to seconds and clamped to the
 * clip.
 *
 * With no `clip` the whole video is returned, which is the usual behaviour.
 *
 * The clamping matters more than it looks: a stretch starting past the end of
 * the video, or of zero length, would leave the position at `NaN` and the video
 * would go black without saying why. And the length in bars depends on the BPM,
 * which the user can change at any moment to a value that no longer fits the
 * clip.
 */
export function clipRange(
  clip: VideoClip | null,
  tempo: Tempo,
  duration: number,
): { start: number; length: number } {
  if (!(duration > 0)) return { start: 0, length: 0 }
  if (!clip) return { start: 0, length: duration }

  // The start can never hug the end: room has to be left for the stretch.
  const start = Math.max(0, Math.min(clip.start, Math.max(0, duration - 0.05)))
  const pedida = clip.unit === 'bars' ? clip.length * barSeconds(tempo) : clip.length
  // Whatever video is left ahead wins: a 4-bar stretch over a 2-second clip
  // becomes 2 seconds instead of repeating into black.
  const length = Math.max(0.05, Math.min(pedida, duration - start))
  return { start, length }
}

/**
 * Position within a stretch of length `length` that goes and comes back
 * (A→B→A).
 *
 * A full cycle is TWO passes: the way out takes `[0, length)` and the way back
 * walks the same path in reverse. The ends are neither repeated nor jumped: on
 * reaching B it turns around from B, which is what removes the cut.
 */
export function pingPongAt(t: number, length: number): number {
  if (!(length > 0)) return 0
  const p = positiveMod(t, length * 2)
  return p < length ? p : length * 2 - p
}

/** Is it on the way back (B→A) at this instant? The engine needs this, since it
 * cannot play a video backwards and has to seek the frame by hand. */
export function isPingPongReturn(t: number, length: number): boolean {
  if (!(length > 0)) return false
  return positiveMod(t, length * 2) >= length
}

/**
 * The VIDEO instant that corresponds to a SONG instant.
 *
 * `loopStart` is the origin: the start of the audio loop, if it is active.
 * Hanging the stretch off it is what nests the two loops — when the parent loop
 * goes back to the beginning, so does the video's stretch.
 *
 * With `pingPong`, the stretch is walked out and back instead of snapping to the
 * beginning. It is still a function of song time, so the export comes out exact
 * just as with the usual loop.
 */
export function videoTimeAt(
  songTime: number,
  loopStart: number,
  clip: VideoClip | null,
  tempo: Tempo,
  duration: number,
  pingPong = false,
): number {
  const { start, length } = clipRange(clip, tempo, duration)
  if (length <= 0) return 0
  const t = songTime - loopStart
  return start + (pingPong ? pingPongAt(t, length) : positiveMod(t, length))
}
