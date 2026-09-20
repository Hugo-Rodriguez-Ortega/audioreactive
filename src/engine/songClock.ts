/**
 * The SONG clock: which instant is being drawn and whether the signals run.
 *
 * It is what the LFOs, the videos and the animated shaders read. Until live
 * input there were only two cases — the offline render, where the exporter is
 * in charge, and the file playing or paused — and the arithmetic lived inside
 * `VisualEngine.step`. Live input adds a third, and it is the one that breaks
 * silently most easily: with no file the player position is 0 forever, and
 * everything animated by song time stayed still even with music coming in.
 *
 * Pure, so the whole table can be checked with no browser.
 */

export interface SongClockInput {
  /** Offline render: the instant is dictated by the exporter. */
  offline: boolean
  offlineTime: number
  /** Live input running. */
  live: boolean
  /** Seconds since live input started, by the audio context's clock. */
  liveElapsed: number
  /** The file is playing. */
  playing: boolean
  /** The file player's position. */
  fileTime: number
  /** Delay between what is analysed and what is heard (see `audio.visualLatency`). */
  latency: number
}

export interface SongClock {
  songTime: number
  /** Signals still and trails not composed: the file is paused. */
  frozen: boolean
  /** Who positions the videos: the file clock, live input, or nobody (offline). */
  videos: 'file' | 'live' | 'none'
}

export function songClock(i: SongClockInput): SongClock {
  // Offline no video is touched: the exporter positions them frame by frame.
  if (i.offline) return { songTime: i.offlineTime, frozen: false, videos: 'none' }

  /*
    Live, time ALWAYS moves forward: there is no pause and no position to go
    back to. No latency is subtracted either: the sound in the room cannot be
    delayed to match the image, so the image trails by however long the analysis
    takes, and pretending otherwise would shift the LFOs against the beat being
    played.
  */
  if (i.live) return { songTime: Math.max(0, i.liveElapsed), frozen: false, videos: 'live' }

  // With a file, the instant being HEARD: the position minus the output delay
  // that lines sound up with image. Paused, everything freezes.
  return {
    songTime: Math.max(0, i.fileTime - i.latency),
    frozen: !i.playing,
    videos: 'file',
  }
}
