import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { useStore } from './store/useStore'
import { useProjects } from './store/useProjects'
import { audioEngine } from './engine/audio'
import { engineRef, notifyEngineChanged } from './engine/VisualEngine'
import { BINS, FFT_SIZE, spectrogramOfMono, toMono } from './engine/fft'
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

// Solo en desarrollo: los stores, el motor y el audio a mano en la consola (y
// para los tests de Playwright). No entra en el build de producción.
// «Ahora» al editar un mando animado es la cabeza de reproducción: el store no
// conoce el motor de audio, así que se le dice de dónde leerla (ver keyframes).
setPlayheadSource(() => audioEngine.currentTime)

// La latencia del equipo vive en el store (se guarda en el navegador) y la
// aplica el motor de audio: al arrancar y cada vez que cambia.
audioEngine.setDeviceLatency(useStore.getState().deviceLatencyMs)
useStore.subscribe((s, antes) => {
  if (s.deviceLatencyMs !== antes.deviceLatencyMs) audioEngine.setDeviceLatency(s.deviceLatencyMs)
})

if (import.meta.env.DEV) {
  const w = window as unknown as Record<string, unknown>
  w.__store = useStore
  w.__projects = useProjects
  w.__audio = audioEngine
  // La resolución de la FFT offline, para que los tests puedan comprobar que el
  // analizador en vivo se quedó en la MISMA (el navegador ajusta `fftSize` en
  // silencio si el valor no le vale) y para que ninguno tenga que cablear el
  // número de bins.
  w.__fft = { FFT_SIZE, BINS, spectrogramOfMono, toMono }
  w.__spectrogram = spectrogramClient
  // Para poder comprobar que la interfaz REACCIONA a que el motor cambie, y no
  // solo que hoy enseña el número correcto por casualidad.
  w.__engineChanged = notifyEngineChanged
  // Cuántos medidores dibujan desde el reloj central (lo comprueba su test).
  w.__tickCount = tickCount
  // Los niveles ya moldeados de cada mando, para poder comprobar cuándo dispara
  // el modo golpe sin tener que deducirlo de los píxeles.
  w.__niveles = effectLevels
  // El exportador de secuencia, para poder comprobarlo contra una carpeta de
  // mentira sin abrir el diálogo del sistema (que un test no puede contestar).
  w.__exportar = {
    secuencia: exportPngSequence,
    video: exportVideoOffline,
    codecs: supportedCodecs,
    alfa: supportsAlphaVideo,
  }
  // Las cámaras abiertas y el estado de cada capa de cámara, para comprobar que
  // una cámara borrada se apaga de verdad (la luz no la ve un test).
  w.__cameras = { pool: cameraPool, status: getCameraStatus }
  // Mapas de profundidad a mano: los tests no pueden descargar el modelo en
  // cada pasada (~50 MB), así que inyectan uno sintético.
  w.__depth = { set: setDepthMap, status: depthStatus, stub: setDepthStub }
  // El motor no existe hasta que `PixiCanvas` lo monta: se expone por getter
  // para que quien lo pida más tarde reciba el de verdad y no un `null` viejo.
  Object.defineProperty(w, '__engine', { get: () => engineRef.current })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
