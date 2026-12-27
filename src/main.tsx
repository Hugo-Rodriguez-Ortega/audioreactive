import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { lang } from './i18n'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { useStore } from './store/useStore'
import { useProjects } from './store/useProjects'
import { audioEngine } from './engine/audio'
import { engineRef, notifyEngineChanged } from './engine/VisualEngine'
import { BINS, FFT_SIZE, spectrogramOfMono, toMono } from './engine/fft'
import { stemsClient } from './engine/stemsClient'
import { spectrogramClient } from './engine/spectrogramClient'
import { tickCount } from './ui/clock'
import { effectLevels } from './engine/levels'
import {
  exportPngSequence,
  exportVideoOffline,
  supportedCodecs,
  supportsAlphaVideo,
} from './engine/exporter'
import { cameraPool, getCameraStatus } from './engine/cameras'
import { setPlayheadSource } from './store/keyframes'
import { depthStatus, setDepthMap, setDepthStub } from './engine/depth'

// Development only: the stores, the engine and the audio by hand in the console
// (and for the Playwright tests). It does not go into the production build.
// «Now» when editing an animated control is the playhead: the store knows
// nothing about the audio engine, so it is told where to read it from (see
// keyframes).
setPlayheadSource(() => audioEngine.currentTime)

// The device latency lives in the store (saved in the browser) and is applied
// by the audio engine: at startup and every time it changes.
audioEngine.setDeviceLatency(useStore.getState().deviceLatencyMs)
useStore.subscribe((s, antes) => {
  if (s.deviceLatencyMs !== antes.deviceLatencyMs) audioEngine.setDeviceLatency(s.deviceLatencyMs)
})

if (import.meta.env.DEV) {
  const w = window as unknown as Record<string, unknown>
  w.__store = useStore
  w.__projects = useProjects
  w.__audio = audioEngine
  // The offline FFT's resolution, so the tests can check that the live analyser
  // ended up on the SAME one (the browser silently adjusts `fftSize` if it does
  // not like the value) and so none of them has to hardcode the bin count.
  w.__fft = { FFT_SIZE, BINS, spectrogramOfMono, toMono }
  w.__spectrogram = spectrogramClient
  // The separated tracks, so the stems test can check them without going
  // through the speakers.
  w.__stems = stemsClient
  // So it can be checked that the interface REACTS to the engine changing, and
  // not just that it happens to show the right number today.
  w.__engineChanged = notifyEngineChanged
  // How many meters draw from the central clock (its test checks this).
  w.__tickCount = tickCount
  // Each control's already-shaped levels, so it can be checked when beat mode
  // fires without deducing it from the pixels.
  w.__niveles = effectLevels
  // The sequence exporter, so it can be checked against a fake folder without
  // opening the system dialog (which a test cannot answer).
  w.__exportar = {
    secuencia: exportPngSequence,
    video: exportVideoOffline,
    codecs: supportedCodecs,
    alfa: supportsAlphaVideo,
  }
  // The open cameras and each camera layer's state, to check that a deleted
  // camera really switches off (a test cannot see the light).
  w.__cameras = { pool: cameraPool, status: getCameraStatus }
  // Depth maps by hand: the tests cannot download the model on every run
  // (~50 MB), so they inject a synthetic one.
  w.__depth = { set: setDepthMap, status: depthStatus, stub: setDepthStub }
  // The engine does not exist until `PixiCanvas` mounts it: it is exposed
  // through a getter so whoever asks later gets the real one and not a stale
  // `null`.
  Object.defineProperty(w, '__engine', { get: () => engineRef.current })
}

document.documentElement.lang = lang

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
