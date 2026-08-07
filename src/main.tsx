import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { useStore } from './store/useStore'
import { useProjects } from './store/useProjects'
import { audioEngine } from './engine/audio'
import { engineRef } from './engine/VisualEngine'

// Solo en desarrollo: los stores, el motor y el audio a mano en la consola (y
// para los tests de Playwright). No entra en el build de producción.
if (import.meta.env.DEV) {
  const w = window as unknown as Record<string, unknown>
  w.__store = useStore
  w.__projects = useProjects
  w.__audio = audioEngine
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
