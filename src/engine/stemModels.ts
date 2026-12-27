import { t } from '../i18n'
import { stft, istft, tramasDe } from './stft'

/**
 * Separating the track into stems: the model's shape, and the arithmetic around
 * it (2026-09-20).
 *
 * The model is MDX-Net Track A (KUIELab, MDX Challenge of ISMIR 2021), four
 * ONNX files whose weights are CC BY 4.0 — see `docs/SPIKE-STEMS.md` for why
 * this one and not Demucs. Everything in here is pure: taking the audio apart
 * into what the model eats and putting the answer back together. The ONNX
 * itself is run by the worker.
 *
 * The numbers are NOT invented and none of them can be rounded off: they come
 * from `configs.py` in `kuielab/mdx-net-submission`, and they are what the
 * weights were trained with. Feeding a window of another size gives a plausible
 * and completely wrong result.
 */

export const STEMS = ['drums', 'bass', 'vocals', 'other'] as const
export type Stem = (typeof STEMS)[number]

/** What each one is called in the interface. */
export const STEM_LABEL: Record<Stem, string> = {
  drums: t('Batería'),
  bass: t('Bajo'),
  vocals: t('Voz'),
  other: t('Resto'),
}

/**
 * The rate the weights were trained at.
 *
 * It matters more than it looks: `decodeAudioData` resamples whatever it is
 * given to the `AudioContext`'s rate, so on a machine whose output runs at
 * 48 kHz a 44.1 kHz file comes back as a 48 kHz buffer — see the note on
 * `frozenRate` in `audio.ts`. Feeding that to the model stretches every window
 * by 8.8 %, and the result still sounds like separated instruments: the worst
 * kind of bug to find late. The audio is brought back to 44,100 before it goes
 * in, and the tracks that come out are declared at that rate — the spectrogram
 * is computed from hertz and seconds, so there is nothing to undo afterwards.
 */
export const RATE_MODELO = 44100

/** The key a stem's track is known by, next to the mix's own. */
export const claveStem = (key: string, stem: Stem) => `${key}#${stem}`

/**
 * How much of the whole separation is done, from one stem's progress.
 *
 * The worker reports per stem because that is what it knows; a progress bar
 * needs one number. The four weigh the same even though their chunk counts
 * differ slightly — the error stays under a percent, and the alternative is
 * working out the chunks of all four before starting.
 */
export function fraccionHecha(stem: Stem, hecho: number, total: number): number {
  const i = STEMS.indexOf(stem)
  if (i < 0 || total <= 0) return 0
  return (i + Math.max(0, Math.min(hecho, total)) / total) / STEMS.length
}

/** Frequency bins the model works with, and frames per chunk. */
const DIM_F = 2048
const DIM_T = 256
const HOP = 1024

/**
 * How many times DIM_F the window is, per instrument.
 *
 * This is the interesting part of the design: each stem is analysed at the
 * resolution its instrument needs. The bass gets a window eight times as long —
 * very fine in frequency, very coarse in time, which is what tells two low
 * notes apart — and the drums get the shortest one, because what matters in a
 * hit is exactly WHEN it happens. As `DIM_F` bins are kept in every case, each
 * model also ends up covering a different range: the bass up to 5.5 kHz, the
 * drums up to the whole audible band.
 */
const ESCALA_FFT: Record<Stem, number> = { bass: 8, drums: 2, other: 4, vocals: 3 }

export interface ModeloStem {
  stem: Stem
  nFft: number
  hop: number
  dimF: number
  /** Frames the model takes: `dimT * 2`. */
  tramas: number
  /** Samples per chunk fed to the model. */
  chunk: number
  /** Half a window at each end, thrown away: it is where the edge lives. */
  trim: number
  /** Useful samples each chunk contributes. */
  util: number
  /** Bins of the full spectrum, of which only `dimF` are kept. */
  bins: number
}

const modeloDe = (stem: Stem): ModeloStem => {
  const nFft = DIM_F * ESCALA_FFT[stem]
  const chunk = HOP * (DIM_T * 2 - 1)
  const trim = nFft >> 1
  return {
    stem,
    nFft,
    hop: HOP,
    dimF: DIM_F,
    tramas: DIM_T * 2,
    chunk,
    trim,
    util: chunk - 2 * trim,
    bins: nFft / 2 + 1,
  }
}

export const MODELOS: Record<Stem, ModeloStem> = {
  drums: modeloDe('drums'),
  bass: modeloDe('bass'),
  vocals: modeloDe('vocals'),
  other: modeloDe('other'),
}

/** How many chunks a track of `largo` samples needs, and how much silence is added at the end. */
export function troceado(largo: number, m: ModeloStem): { trozos: number; relleno: number } {
  const relleno = m.util - (largo % m.util)
  return { trozos: Math.ceil((largo + relleno) / m.util), relleno }
}

/**
 * One chunk of stereo audio, as the tensor the model expects:
 * `[1, 4, dimF, tramas]`, with the four planes being the real and imaginary
 * parts of each channel, in that order.
 *
 * `indice` counts chunks: each one starts `util` samples after the previous,
 * and reaches back `trim` samples so the two overlap by exactly what is going
 * to be thrown away.
 */
export function entradaDelTrozo(
  izq: Float32Array,
  der: Float32Array,
  m: ModeloStem,
  indice: number,
): Float32Array {
  const out = new Float32Array(4 * m.dimF * m.tramas)
  const inicio = indice * m.util - m.trim
  const trozo = new Float32Array(m.chunk)

  for (let canal = 0; canal < 2; canal++) {
    const fuente = canal === 0 ? izq : der
    for (let i = 0; i < m.chunk; i++) {
      const j = inicio + i
      trozo[i] = j >= 0 && j < fuente.length ? fuente[j] : 0
    }
    const { re, im } = stft(trozo, m.nFft, m.hop, m.tramas)
    // Only the lower `dimF` bins: above them the model was never trained and
    // its own code drops them too.
    for (let f = 0; f < m.dimF; f++) {
      for (let t = 0; t < m.tramas; t++) {
        out[(canal * 2 + 0) * m.dimF * m.tramas + f * m.tramas + t] = re[f * m.tramas + t]
        out[(canal * 2 + 1) * m.dimF * m.tramas + f * m.tramas + t] = im[f * m.tramas + t]
      }
    }
  }
  return out
}

/**
 * The model's answer back to audio: the useful samples of this chunk, already
 * in mono.
 *
 * Mono because that is all the engine ever asks for — every analysis starts by
 * mixing down — and keeping two channels would double what travels between the
 * worker and the main thread for nothing.
 */
export function salidaDelTrozo(salida: Float32Array, m: ModeloStem): Float32Array {
  const re = new Float32Array(m.bins * m.tramas)
  const im = new Float32Array(m.bins * m.tramas)
  const canales: Float32Array[] = []

  for (let canal = 0; canal < 2; canal++) {
    re.fill(0)
    im.fill(0)
    for (let f = 0; f < m.dimF; f++) {
      for (let t = 0; t < m.tramas; t++) {
        re[f * m.tramas + t] = salida[(canal * 2 + 0) * m.dimF * m.tramas + f * m.tramas + t]
        im[f * m.tramas + t] = salida[(canal * 2 + 1) * m.dimF * m.tramas + f * m.tramas + t]
      }
    }
    canales.push(istft(re, im, m.nFft, m.hop, m.tramas, m.chunk))
  }

  const util = new Float32Array(m.util)
  for (let i = 0; i < m.util; i++) util[i] = (canales[0][m.trim + i] + canales[1][m.trim + i]) / 2
  return util
}

/** The frames a chunk has, for anyone who needs to size buffers. */
export const tramasDelTrozo = (m: ModeloStem) => tramasDe(m.chunk, m.hop)

/**
 * Rows per second of the stems' spectrum tables (`stemFrames.ts`). 60 is the
 * display's rate, and costs ~7 MB per stem and minute.
 */
export const STEM_FPS = 60

/** The row covering `time`, clamped to the table: before 0 is the first, past the end the last. */
export function filaEn(filas: Uint8Array[], time: number): Uint8Array | null {
  if (filas.length === 0) return null
  const i = Math.round(time * STEM_FPS)
  return filas[Math.max(0, Math.min(filas.length - 1, i))]
}

/**
 * Every stem some sound modulation of the document listens to.
 *
 * It walks the whole tree as plain data instead of knowing where controls live
 * (effects, placement, shapes, text, gradients…): a control added next month
 * is found without touching this.
 */
export function stemsUsados(raiz: unknown): Set<Stem> {
  const vistos = new Set<Stem>()
  const pila: unknown[] = [raiz]
  while (pila.length) {
    const v = pila.pop()
    if (!v || typeof v !== 'object') continue
    if (Array.isArray(v)) {
      for (const x of v) pila.push(x)
      continue
    }
    const o = v as Record<string, unknown>
    if (o.kind === 'audio' && typeof o.stem === 'string' && o.amount !== 0) {
      vistos.add(o.stem as Stem)
    }
    for (const x of Object.values(o)) if (x && typeof x === 'object') pila.push(x)
  }
  return vistos
}
