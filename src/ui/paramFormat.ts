import {
  type Band,type ModSource
} from '../store/useStore'
import { isAudioStem,type Modulation } from '../store/tree'

const fmtHz = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${Math.round(n)}`
export const fmtBand = (b: Band) => `${fmtHz(b.low)}–${fmtHz(b.high)} Hz`

/**
 * A colour control is stored as a number (`0xRRGGBB`) but `<input
 * type="color">` speaks `#rrggbb`. It is translated here, and only here: the
 * rest of the application never finds out that number is a colour.
 */
export const packedToHex = (packed: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(packed))).toString(16).padStart(6, '0')}`
export const hexToPacked = (hex: string) => parseInt(hex.slice(1), 16) || 0

/**
 * The source selectors' values: `audio`, `audio:<stem>` or `lfo:<id>`. Written
 * once so the card's selector and the «all the controls» one cannot disagree.
 */
export const valorDeFuente = (mod: Modulation): string =>
  mod.kind === 'lfo' ? `lfo:${mod.lfoId}` : mod.stem ? `audio:${mod.stem}` : 'audio'

export function fuenteDeValor(v: string): ModSource {
  if (v.startsWith('lfo:')) return { kind: 'lfo', lfoId: v.slice(4) }
  const stem = v.slice(6)
  return isAudioStem(stem) ? { kind: 'audio', stem } : { kind: 'audio' }
}
