import { t } from '../i18n'
import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * The interface's safety net.
 *
 * Without this, any exception during render leaves the page BLANK, with no
 * message at all: the user cannot tell whether it has crashed, whether they
 * have lost their work, or what to do. And that is exactly what happens when
 * opening a saved project holding data this version does not understand.
 *
 * The important thing this screen says: **the project is still saved**. It all
 * lives in IndexedDB, not in the page's memory, so reloading brings the montage
 * back. Without that, the instinct is to close it and write the work off.
 *
 * It has to be a class component: React only offers error capture through
 * `componentDidCatch` / `getDerivedStateFromError`, which do not exist in
 * function components.
 */
interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // To the console with the component stack: that is what is needed to
    // reproduce it, and the on-screen message stays readable for the user.
    console.error('Fallo en la interfaz:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="crash">
        <h1>{t('Algo se ha roto en la interfaz')}</h1>
        <p>
          {t('Tu proyecto')} <strong>{t('sigue guardado')}</strong>{t(': el montaje, las imágenes y el audio viven en el almacenamiento del navegador, no en esta página. Al recargar deberías encontrarlo como estaba.')}
        </p>
        <pre className="crash-detail">{error.message}</pre>
        <div className="crash-actions">
          <button className="play-btn" onClick={() => location.reload()}>
            {t('Recargar')}
          </button>
          <button className="load-btn" onClick={() => this.setState({ error: null })}>
            {t('Intentar seguir')}
          </button>
        </div>
        <p className="hint">
          {t('Si al recargar vuelve a fallar, el proyecto que se abre solo es el último que tocaste: abre otro desde la lista de proyectos para seguir trabajando.')}
        </p>
      </div>
    )
  }
}
