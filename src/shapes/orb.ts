/**
 * The ORB: an XY oscilloscope figure wrapped around a sphere.
 *
 * Pure geometry, like `path.ts`: from the modulated values, the instant of the
 * song and the sound's own waveform it returns lines already projected onto the
 * stage. No canvas, no state and no `Math.random()`, so the preview, a scrub and
 * the export draw exactly the same frame.
 */

/** Seconds of sound the figure reads, per channel, from −1 to 1. */
export interface Wave {
  left: Float32Array
  right: Float32Array
}

export interface OrbOptions {
  /** 0 orbit (Lissajous), 1 rings, 2 vectorscope (left → X, right → Y), 3 the given SVG. */
  figure: number
  /** Turns around the axis, and pole-to-pole swings, in one lap of the line. */
  freqX: number
  freqY: number
  /** 0..1: offset between both axes. */
  phase: number
  /** How far the waveform pushes the line off the sphere (1 = one radius). */
  wave: number
  /** Noise over the surface, in radii, and how many bumps it has. */
  distort: number
  detail: number
  /** 0..1, a whole loop of the noise. */
  distortPhase: number
  seed: number
  /** Radians. */
  rotX: number
  rotY: number
  rotZ: number
  /** 0 = flat (orthographic), 1 = strong perspective. */
  perspective: number
}

/** A point on the stage, in radii. `depth`: 0 at the back, 1 at the front. */
export interface OrbPoint {
  x: number
  y: number
  depth: number
}

const TAU = Math.PI * 2
/** Samples of one line. Enough for the densest figure (12 × 12) to stay round. */
export const ORB_STEPS = 1536
/** Samples of each ring. */
const RING_STEPS = 128
/** Points shared by every copy of an SVG, so a dense one cannot sink the frame. */
const SVG_STEPS = 6000

/** The waveform at `f` (0..1) of its window, or 0 with no sound. */
function sampleAt(data: Float32Array | undefined, f: number): number {
  if (!data || data.length === 0) return 0
  const pos = Math.max(0, Math.min(1, f)) * (data.length - 1)
  const i = Math.floor(pos)
  const a = data[i]
  return a + ((data[i + 1] ?? a) - a) * (pos - i)
}

/**
 * The waveform as a CLOSED loop: its tail is blended into its head. Without it
 * the line has a cut where the window ends, which jumps around on every frame.
 */
function loopedSample(data: Float32Array | undefined, f: number): number {
  const v = sampleAt(data, f)
  const fade = 0.1
  if (f < 1 - fade) return v
  const k = (f - (1 - fade)) / fade
  return v * (1 - k) + sampleAt(data, 0) * k
}

/** Smooth, looping bumps on the sphere: a sum of sines, −1..1 or so. */
function bumps(x: number, y: number, z: number, o: OrbOptions): number {
  const p = o.distortPhase * TAU
  const s = o.seed * 1.618
  const d = o.detail
  return (
    (Math.sin(x * d + p + s) * Math.cos(y * d * 0.8 + s * 2.1) +
      Math.sin(y * d * 1.3 - p + s * 0.7) * Math.cos(z * d + s * 1.3) +
      Math.sin(z * d * 0.9 + p + s * 3.1) * Math.cos(x * d * 1.2 - s)) /
    2
  )
}

/** A flat line, with both axes in −1..1. */
export type FlatLine = readonly { x: number; y: number }[]

/** The line cut into `n` equal stretches: the wave needs points where a straight side has none. */
function resample(line: FlatLine, n: number): { x: number; y: number }[] {
  const at = [0]
  for (let i = 1; i < line.length; i++) {
    at.push(at[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y))
  }
  const total = at[at.length - 1]
  const out: { x: number; y: number }[] = []
  let j = 1
  for (let i = 0; i <= n; i++) {
    const d = (total * i) / n
    while (j < line.length - 1 && at[j] < d) j++
    const span = at[j] - at[j - 1]
    const k = span > 0 ? (d - at[j - 1]) / span : 0
    out.push({
      x: line[j - 1].x + (line[j].x - line[j - 1].x) * k,
      y: line[j - 1].y + (line[j].y - line[j - 1].y) * k,
    })
  }
  return out
}

/**
 * The figure's lines, projected. Every line that closes repeats its first point.
 *
 * `drawings` are the imported SVGs, each one a list of lines. With the SVG
 * figure and none loaded it falls back to the orbit: an empty layer would look
 * broken.
 */
export function orbLines(
  o: OrbOptions,
  wave: Wave | null,
  drawings: readonly (readonly FlatLine[])[] = [],
): OrbPoint[][] {
  const [sx, cx] = [Math.sin(o.rotX), Math.cos(o.rotX)]
  const [sy, cy] = [Math.sin(o.rotY), Math.cos(o.rotY)]
  const [sz, cz] = [Math.sin(o.rotZ), Math.cos(o.rotZ)]

  const place = (lon: number, lat: number, push: number): OrbPoint => {
    let x = Math.cos(lat) * Math.sin(lon)
    let y = -Math.sin(lat)
    let z = Math.cos(lat) * Math.cos(lon)
    const r = Math.max(0, 1 + push + (o.distort > 0 ? o.distort * bumps(x, y, z, o) : 0))
    x *= r
    y *= r
    z *= r
    // Spin around the vertical axis, then the tilt, then the roll.
    const x1 = x * cy + z * sy
    const z1 = z * cy - x * sy
    const y2 = y * cx - z1 * sx
    const z2 = z1 * cx + y * sx
    // The camera never reaches the figure, however far the sound pushes it.
    const k = 1 / Math.max(0.25, 1 - z2 * 0.45 * o.perspective)
    return {
      x: (x1 * cz - y2 * sz) * k,
      y: (x1 * sz + y2 * cz) * k,
      depth: Math.max(0, Math.min(1, (z2 + 1) / 2)),
    }
  }

  const freqX = Math.max(1, Math.round(o.freqX))
  const freqY = Math.max(1, Math.round(o.freqY))
  const phase = o.phase * TAU

  const usable = drawings.map((d) => d.filter((l) => l.length > 1)).filter((d) => d.length > 0)
  if (o.figure === 3 && usable.length > 0) {
    // Copies spread over the sphere like a pattern: `freqX` around, `freqY` high.
    const copies = freqX * freqY
    // Half a copy in radians; the poles are left out, where everything pinches.
    const half = Math.min(Math.PI / freqX, (Math.PI * 0.42) / freqY) * 0.85
    const lines: OrbPoint[][] = []
    for (let c = 0; c < copies; c++) {
      const drawing = usable[c % usable.length]
      const lon0 = ((c % freqX) / freqX) * TAU + phase
      const lat0 = ((Math.floor(c / freqX) + 0.5) / freqY - 0.5) * Math.PI * 0.84
      const steps = Math.max(8, Math.floor(SVG_STEPS / copies / drawing.length))
      for (const flat of drawing) {
        const points = resample(flat, Math.min(ORB_STEPS, steps))
        lines.push(
          points.map((p, i) => {
            const f = i / (points.length - 1)
            const w = (loopedSample(wave?.left, f) + loopedSample(wave?.right, f)) / 2
            return place(lon0 + p.x * half, lat0 - p.y * half, w * o.wave)
          }),
        )
      }
    }
    return lines
  }

  if (o.figure === 1) {
    // Rings: parallels from pole to pole, each one playing its own stretch.
    const rings = freqY * 3
    const lines: OrbPoint[][] = []
    for (let r = 0; r < rings; r++) {
      const lat = ((r + 0.5) / rings - 0.5) * Math.PI
      const line: OrbPoint[] = []
      for (let i = 0; i <= RING_STEPS; i++) {
        const f = i / RING_STEPS
        // The wave goes around `freqX` times, mirrored so it always closes.
        const lap = 1 - Math.abs(((f * freqX) % 1) * 2 - 1)
        const w = sampleAt(r % 2 ? wave?.right : wave?.left, (r + lap) / rings)
        // Less push near the poles: there the ring is tiny and would tangle.
        line.push(place(f * TAU + phase, lat, w * o.wave * Math.sqrt(Math.cos(lat))))
      }
      lines.push(line)
    }
    return lines
  }

  const line: OrbPoint[] = []
  for (let i = 0; i <= ORB_STEPS; i++) {
    const f = i / ORB_STEPS
    const l = loopedSample(wave?.left, f)
    const r = loopedSample(wave?.right, f)
    if (o.figure === 2) {
      // Vectorscope: the sound itself steers the beam. The figure underneath is
      // small on purpose, so that silence leaves a figure and not a dot.
      const lon = 0.25 * Math.sin(freqX * f * TAU + phase) + l * o.wave * Math.PI
      const lat = 0.25 * Math.sin(freqY * f * TAU) + r * o.wave * (Math.PI / 2)
      line.push(place(lon, lat, 0))
    } else {
      const lat = (Math.PI / 2) * Math.sin(freqY * f * TAU + phase)
      line.push(place(freqX * f * TAU, lat, ((l + r) / 2) * o.wave))
    }
  }
  return [line]
}

/**
 * A window of the song's samples starting at second `t`, ready to draw.
 *
 * Like a real scope it waits for the wave to cross zero upwards before it
 * starts reading: without that the figure jumps to a random phase every frame.
 * Pure in `t`, so scrubbing and exporting read the very same window.
 */
export function readWave(
  left: Float32Array,
  right: Float32Array,
  rate: number,
  t: number,
  seconds: number,
  gain = 1,
  smooth = 0,
  n = 1024,
): Wave {
  const at = (i: number) => (left[i] ?? 0) + (right[i] ?? 0)
  let start = Math.max(0, Math.round(t * rate))
  const limit = start + Math.round(rate * 0.02)
  for (let i = start + 1; i < limit; i++) {
    if (at(i - 1) <= 0 && at(i) > 0) {
      start = i
      break
    }
  }
  const step = (seconds * rate) / n
  // Each point averages what it covers, plus the neighbours «smooth» asks for.
  const width = Math.max(1, Math.round(step + smooth * seconds * rate * 0.04))
  const read = (data: Float32Array) => {
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const from = start + Math.round(i * step)
      let sum = 0
      for (let j = 0; j < width; j++) sum += data[from + j] ?? 0
      out[i] = Math.max(-1, Math.min(1, (sum / width) * gain))
    }
    return out
  }
  return { left: read(left), right: read(right) }
}
