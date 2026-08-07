import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Red de seguridad de la interfaz.
 *
 * Sin esto, cualquier excepción durante el render deja la página EN BLANCO, sin
 * ningún mensaje: el usuario no sabe si se ha colgado, si ha perdido el trabajo
 * ni qué hacer. Y es justo lo que pasa al abrir un proyecto guardado con datos
 * que esta versión no entiende.
 *
 * Lo importante que cuenta esta pantalla: **el proyecto sigue guardado**. Todo
 * vive en IndexedDB, no en la memoria de la página, así que recargar recupera
 * el montaje. Sin ese dato, el instinto es cerrar y dar el trabajo por perdido.
 *
 * Tiene que ser un componente de clase: React solo ofrece captura de errores
 * por `componentDidCatch` / `getDerivedStateFromError`, que no existen en los
 * componentes de función.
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
    // A la consola con la pila de componentes: es lo que hace falta para
    // reproducirlo, y el mensaje de pantalla se queda legible para el usuario.
    console.error('Fallo en la interfaz:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="crash">
        <h1>Algo se ha roto en la interfaz</h1>
        <p>
          Tu proyecto <strong>sigue guardado</strong>: el montaje, las imágenes y
          el audio viven en el almacenamiento del navegador, no en esta página.
          Al recargar deberías encontrarlo como estaba.
        </p>
        <pre className="crash-detail">{error.message}</pre>
        <div className="crash-actions">
          <button className="play-btn" onClick={() => location.reload()}>
            Recargar
          </button>
          <button className="load-btn" onClick={() => this.setState({ error: null })}>
            Intentar seguir
          </button>
        </div>
        <p className="hint">
          Si al recargar vuelve a fallar, el proyecto que se abre solo es el
          último que tocaste: abre otro desde la lista de proyectos para seguir
          trabajando.
        </p>
      </div>
    )
  }
}
