import { t } from '../i18n'
/** Formats, limits and the settings remembered per machine. */
import { type LiveKind } from '../ui/liveAudioState'

/**
 * Stage formats.
 * The resolution is the render/export one; on screen it is scaled to fit.
 */
export interface Format {
  id: string
  label: string
  width: number
  height: number
}

/**
 * Limits on the stage's size.
 *
 * The real maximum is set by the GPU (`MAX_TEXTURE_SIZE`, typically 4096–16384)
 * and the engine asks for it; this is only the hard cap in case it cannot be
 * asked. And width and height are ALWAYS even: H.264 does not take odd
 * dimensions and the video export would fail when configuring the encoder.
 */
export const MIN_CANVAS = 64
export const MAX_CANVAS = 8192

/**
 * How many steps back the history keeps.
 *
 * Each entry is a COMPLETE snapshot of the document (the layer tree with its
 * effects), so the cost grows with the size of the montage: with no cap, an
 * afternoon's work leaves hundreds of copies of the tree alive in memory.
 */
export const MAX_HISTORY = 80

/**
 * The preview's quality. It is NOT part of the project: it is a preference of
 * this machine and this screen, like the zoom.
 */
export const PREVIEW_QUALITIES = [
  { value: 1, label: t('Nativa') },
  { value: 0.5, label: t('Media (rápida)') },
  { value: 0.25, label: t('Baja (muy rápida)') },
]
export const QUALITY_KEY = 'audioreactive:previewQuality:v1'
/** The output equipment's latency: the machine's, not the project's. */
export const DEVICE_LATENCY_KEY = 'audioreactive:deviceLatency:v1'
export const loadDeviceLatency = (): number => {
  try {
    const n = Number(localStorage.getItem(DEVICE_LATENCY_KEY))
    return Number.isFinite(n) ? Math.max(0, Math.min(800, n)) : 0
  } catch {
    return 0
  }
}

/**
 * Which live input was last used ON THIS MACHINE.
 *
 * In `localStorage` and not in the project, for three reasons: the `deviceId`
 * belongs to each browser and changes when site data is cleared; the same
 * project is opened on two computers with different interfaces; and a shared tab
 * cannot be remembered in any way at all. The project describes the piece; this
 * describes the studio.
 *
 * On reload it does NOT reopen by itself: it stays preselected and Activate has
 * to be pressed (Hugo's decision, 2026-09-12). Switching on a microphone without
 * warning startles people, and a tab needs a click anyway.
 */
const AUDIO_INPUT_KEY = 'audioreactive:audioInput:v1'

interface AudioInputPrefs {
  source: 'file' | 'live'
  kind: LiveKind
  deviceId: string | null
  label: string | null
  trimDb: number
}

const loadAudioInputPrefs = (): AudioInputPrefs => {
  const porDefecto: AudioInputPrefs = { source: 'file', kind: 'display', deviceId: null, label: null, trimDb: 0 }
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIO_INPUT_KEY) ?? 'null') as Partial<AudioInputPrefs> | null
    if (!raw || typeof raw !== 'object') return porDefecto
    return {
      source: raw.source === 'live' ? 'live' : 'file',
      kind: raw.kind === 'device' ? 'device' : 'display',
      deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : null,
      label: typeof raw.label === 'string' ? raw.label : null,
      trimDb: typeof raw.trimDb === 'number' && Number.isFinite(raw.trimDb) ? raw.trimDb : 0,
    }
  } catch {
    return porDefecto
  }
}

export const saveAudioInputPrefs = (prefs: AudioInputPrefs) => {
  try {
    localStorage.setItem(AUDIO_INPUT_KEY, JSON.stringify(prefs))
  } catch {
    // With no localStorage the preference is lost, not the session.
  }
}

export const audioInputPrefs = loadAudioInputPrefs()

export const loadPreviewQuality = (): number => {
  try {
    const raw = Number(localStorage.getItem(QUALITY_KEY))
    return PREVIEW_QUALITIES.some((q) => q.value === raw) ? raw : 1
  } catch {
    return 1
  }
}

export const FORMATS: Format[] = [
  { id: '16:9', label: t('16:9 · Horizontal'), width: 1920, height: 1080 },
  { id: '9:16', label: t('9:16 · Reel / Story'), width: 1080, height: 1920 },
  { id: '1:1', label: t('1:1 · Cuadrado'), width: 1080, height: 1080 },
  { id: '4:5', label: t('4:5 · Post vertical'), width: 1080, height: 1350 },
  // 4K (2026-09-19, item 13 of the plan). By hand any size could already be
  // typed; what was missing was offering it. H.264, VP9 and AV1 encode it
  // (mediabunny picks the H.264 level by size), and the export writes to disk as
  // it goes.
  { id: '16:9-4k', label: '16:9 · 4K', width: 3840, height: 2160 },
  { id: '9:16-4k', label: '9:16 · 4K', width: 2160, height: 3840 },
]
