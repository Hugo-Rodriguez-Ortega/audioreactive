/**
 * From a spectrum to ONE number: a frequency band's energy.
 *
 * It is the signal that drives the whole application — the user drags a range
 * over the spectrum and this is what comes out the other side.
 *
 * It lives in its own module, with nothing from Web Audio, for the same reason
 * as `shaping.ts`: `audio.ts` creates an `AudioContext` when imported, so
 * nothing living there can be checked without a browser. Here the arithmetic is
 * verified with Vitest, which is where errors of this kind are caught.
 */


/**
 * The mean energy (0..1) of a range [loHz, hiHz] within an already computed
 * spectrum (magnitudes 0..255 per bin, like `getByteFrequencyData`).
 *
 * **The mean is weighted by 1/f, not bin by bin.** The analyser's bins are
 * spread evenly in HERTZ, but the ear — and music — spread their content evenly
 * in OCTAVES. From 20 Hz to 20 kHz there are ten octaves: the last one
 * (10–20 kHz) takes half the bins on its own, and on a normal track it is
 * practically empty. With a flat mean, that dead half dragged the result down
 * and a wide band barely moved however hard the kick hit: the control looked
 * broken and had to be compensated by raising the gain.
 *
 * Each bin weighs what it takes up IN OCTAVES, that is, `ln(upper edge / lower
 * edge)` of the slice that really falls inside the requested band. That way each
 * octave contributes the same, which is what the user expects when opening a
 * band "from lows to highs".
 *
 * Weighting by 1/f (the whole bin, by its centre) looks equivalent and is not:
 * the edges are left to rounding to whole bins, and since the low weights are
 * the ones that rule, the result moved a lot depending on where the first bin
 * fell. The same band measured at two different resolutions gave different
 * numbers. By clipping each bin's real slice, the edges are the ones the user
 * asked for and not the ones the grid imposed.
 *
 * On a narrow band nothing noticeable changes against the flat mean (within it
 * the frequency is almost constant and all the weights come out alike). The
 * effect is where the problem was: on wide bands.
 *
 * BOTH paths use it — the live analyser and the offline render's spectrogram —
 * and that is the point of it being a single function: two separate
 * calculations were two places to touch, and the day only one was touched the
 * preview and the exported video would stop matching with no warning.
 */
export function energyOf(freq: Uint8Array, sampleRate: number, loHz: number, hiHz: number): number {
  const hzPerBin = sampleRate / 2 / freq.length
  // Bin 0 is the DC component (0 Hz): it is not sound, and on a logarithmic
  // scale its lower edge does not even exist. The band starts, at the earliest,
  // at the first real bin.
  const desde = Math.max(loHz, hzPerBin)
  const hasta = Math.min(hiHz, sampleRate / 2)
  if (hasta <= desde) return 0

  const primero = Math.max(1, Math.floor(desde / hzPerBin))
  const ultimo = Math.min(freq.length - 1, Math.floor(hasta / hzPerBin))

  let sum = 0
  let weight = 0
  for (let i = primero; i <= ultimo; i++) {
    const bajo = Math.max(desde, i * hzPerBin)
    const alto = Math.min(hasta, (i + 1) * hzPerBin)
    if (alto <= bajo) continue
    const w = Math.log(alto / bajo)
    sum += freq[i] * w
    weight += w
  }
  return weight ? sum / weight / 255 : 0
}

/**
 * A band's SPECTRAL FLUX: how much energy RISES against the previous instant,
 * summing only the rises.
 *
 * It is what tells a beat from a loud passage. The old heuristic — «the energy
 * is well above its recent average» — confuses the two: a synth that enters and
 * sustains fires just like a snare, and inside an already loud passage the
 * average rises and the beats stop standing out. A beat, on the other hand, is
 * energy APPEARING suddenly across many bins at once, and that is exactly what
 * this measures.
 *
 * Only the rises count: when a note dies a lot of energy drops at once, and
 * summing the falls too would turn every note's ending into a beat.
 *
 * The analyser's values already come in decibels, so the subtraction happens
 * directly on them. The offline detector (`tempo.ts`) compresses with `log1p`
 * because there it works with linear magnitudes: it is the same criterion
 * expressed on each place's scale.
 *
 * The octave weighting is `energyOf`'s, so a wide band's flux is not dominated
 * by the highs.
 */
export function fluxOf(
  freq: Uint8Array,
  prev: Uint8Array,
  sampleRate: number,
  loHz: number,
  hiHz: number,
): number {
  if (prev.length !== freq.length) return 0
  const hzPerBin = sampleRate / 2 / freq.length
  const desde = Math.max(loHz, hzPerBin)
  const hasta = Math.min(hiHz, sampleRate / 2)
  if (hasta <= desde) return 0

  const primero = Math.max(1, Math.floor(desde / hzPerBin))
  const ultimo = Math.min(freq.length - 1, Math.floor(hasta / hzPerBin))

  let sum = 0
  let weight = 0
  for (let i = primero; i <= ultimo; i++) {
    const bajo = Math.max(desde, i * hzPerBin)
    const alto = Math.min(hasta, (i + 1) * hzPerBin)
    if (alto <= bajo) continue
    const w = Math.log(alto / bajo)
    const subida = freq[i] - prev[i]
    if (subida > 0) sum += subida * w
    weight += w
  }
  return weight ? sum / weight / 255 : 0
}
