/**
 * Analysing audio WITHOUT playing it.
 *
 * The `AnalyserNode` can only measure what is sounding right now, so it is no
 * good for rendering faster (or slower) than the clock. Here each frame's
 * spectrum is computed straight from the samples, imitating what the analyser
 * would do so the exported video looks like the preview.
 */

/**
 * The window's size. **It has to be the same as `analyser.fftSize`** in
 * `audio.ts`: if the two drift apart, the preview and the exported video react
 * differently and nothing warns. `binCount === BINS` in
 * `tests/e2e/fft-lockstep.mjs` watches it.
 *
 * At 4096 each bin covers ~10.8 Hz at 44.1 kHz. With the old 1024 it was ~43 Hz
 * per bin and a kick (60 Hz) fell in the same bin as a bass (80 Hz): they were
 * inseparable by construction, however the user moved the band.
 *
 * Careful: the tempo detector (`tempo.ts`) keeps its own 1024 window ON PURPOSE.
 * It shares the `fft()` from here, not the size — an onset is located in TIME,
 * and lengthening the window blurs precisely that. They are two analyses with
 * opposite goals: here we want frequency resolution, there time resolution.
 */
export const FFT_SIZE = 4096
/** The spectrum's useful bins: half the window. */
export const BINS = FFT_SIZE / 2
/**
 * The decibel window the 0..255 values spread linearly over.
 *
 * They are the `AnalyserNode`'s default `minDecibels`/`maxDecibels`, copied here
 * so the offline analysis gives the same as the live one.
 *
 * The loudness correction SHIFTS this window instead of retouching the result,
 * and that is the difference between it working and not: the values are clipped
 * at both ends, so on a loud track the low bins already saturate at 255. Adding
 * the correction to a number that has already topped out raises nothing, while
 * it does raise the quiet track's — which was the opposite of the result being
 * sought. By moving the window, each track is measured in the decibel range
 * where it actually lives, and the clipping falls where it should.
 */
export const MIN_DB = -100
export const MAX_DB = -30
const SMOOTHING = 0.8 // analyser.smoothingTimeConstant

/**
 * An iterative in-place radix-2 FFT (Cooley-Tukey) over real/imaginary parts.
 *
 * It is exported for the tempo detector (`tempo.ts`), which needs the same
 * spectrum but with a different hop between windows: writing a second FFT would
 * mean having the same delicate loop twice and fixing the bugs in only one.
 */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length

  // Bit-reversal reordering.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wRe = Math.cos(ang)
    const wIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < len / 2; k++) {
        const aRe = re[i + k]
        const aIm = im[i + k]
        const bRe = re[i + k + len / 2] * curRe - im[i + k + len / 2] * curIm
        const bIm = re[i + k + len / 2] * curIm + im[i + k + len / 2] * curRe
        re[i + k] = aRe + bRe
        im[i + k] = aIm + bIm
        re[i + k + len / 2] = aRe - bRe
        im[i + k + len / 2] = aIm - bIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
}

/** Mixes every channel down to mono once. */
export function toMono(buffer: AudioBuffer): Float32Array {
  const mono = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += data[i]
  }
  if (buffer.numberOfChannels > 1) {
    for (let i = 0; i < mono.length; i++) mono[i] /= buffer.numberOfChannels
  }
  return mono
}

/**
 * The spectrum (0..255 per bin, like `getByteFrequencyData`) of each frame in
 * the requested range.
 *
 * The analyser's temporal smoothing is applied ~60 times a second; here there
 * are only `fps` frames, so the constant is adjusted to the real interval for
 * the result to have the same inertia as on screen.
 */
export function buildSpectrogram(
  buffer: AudioBuffer,
  start: number,
  end: number,
  fps: number,
  offsetDb = 0,
): Uint8Array[] {
  return spectrogramOfMono(toMono(buffer), buffer.sampleRate, start, end, fps, offsetDb)
}

/**
 * The same spectrogram, over the ALREADY mixed mono samples.
 *
 * It exists so a long analysis can be chunked without paying `toMono` over the
 * whole song on every chunk — which is O(n²) and freezes the tab, exactly what
 * the chunking is trying to avoid. The indices are absolute over `mono`, so two
 * calls with contiguous ranges read exactly the same samples as a single call
 * with the full range; the only thing that does NOT travel between calls is the
 * smoothing's state, and that is why whoever chunks discards a pre-roll.
 */
export function spectrogramOfMono(
  mono: Float32Array,
  rate: number,
  start: number,
  end: number,
  fps: number,
  offsetDb = 0,
): Uint8Array[] {
  // The loudness correction moves the window, not the result (see MIN_DB).
  const minDb = MIN_DB - offsetDb
  const maxDb = MAX_DB - offsetDb
  const frames = Math.max(1, Math.round((end - start) * fps))

  // A Hann window, so the spectrum is not dirtied by the edges.
  const window = new Float32Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)))
  }

  const smoothing = Math.pow(SMOOTHING, 60 / fps)
  const smoothed = new Float32Array(BINS)
  const re = new Float32Array(FFT_SIZE)
  const im = new Float32Array(FFT_SIZE)
  const out: Uint8Array[] = []

  for (let f = 0; f < frames; f++) {
    // The window is CENTRED on the frame's instant.
    //
    // The `AnalyserNode` looks at the last FFT_SIZE samples, so its window ends
    // at the current instant and its centre of mass falls half a window earlier
    // — 46 ms with 4096 samples at 44.1 kHz. Copying that as it is, the visual
    // reacted 46 ms LATE against the music, in the preview and in the exported
    // video alike. It looked like a hit arriving a touch after the kick, and
    // there was no way to correct it from the interface.
    //
    // By centring the window, instant `t`'s frame measures the sound at `t`.
    // Live the same cannot be done — nobody can analyse samples that have not
    // sounded yet — so there it is compensated from the other side: by delaying
    // what comes out of the speakers (see `visualLatency` in `audio.ts`). The
    // two halves have to move together or the preview and the export stop
    // matching.
    const endSample = Math.round((start + f / fps) * rate) + FFT_SIZE / 2
    const from = endSample - FFT_SIZE

    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = from + i
      re[i] = (idx >= 0 && idx < mono.length ? mono[idx] : 0) * window[i]
      im[i] = 0
    }
    fft(re, im)

    const row = new Uint8Array(BINS)
    for (let k = 0; k < BINS; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / FFT_SIZE
      smoothed[k] = smoothing * smoothed[k] + (1 - smoothing) * mag
      const db = 20 * Math.log10(smoothed[k] || 1e-12)
      const norm = (db - minDb) / (maxDb - minDb)
      row[k] = Math.max(0, Math.min(255, Math.round(norm * 255)))
    }
    out.push(row)
  }

  return out
}
