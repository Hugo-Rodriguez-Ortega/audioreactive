/**
 * Nivel ya moldeado (0..1) de cada MANDO, publicado por el motor en cada
 * fotograma y leído por el medidor y el osciloscopio de su tarjeta.
 *
 * Va por fuera del store a propósito: son 60 escrituras por segundo y por
 * mando, y meterlas en el estado de React repintaría el panel entero sin parar.
 * La UI lo lee con su propio rAF y toca el DOM directamente.
 *
 * La clave es el par efecto+parámetro: desde que cada mando tiene su propia
 * banda del ecualizador y su propia respuesta, cada uno tiene también su propia
 * envolvente y su propio medidor.
 */
export const effectLevels = new Map<string, number>()

/** Señal CRUDA (tras ganancia, antes de moldear): el osciloscopio compara las dos. */
export const effectRaw = new Map<string, number>()

/** Clave con la que se indexan las señales de un mando concreto. */
export const signalKey = (effectId: string, paramKey: string) => `${effectId}:${paramKey}`

/**
 * Dueños que no son un efecto.
 *
 * Las señales se indexan por «quién es el dueño del mando», y hay cuatro
 * clases: un efecto (su propio id), la COLOCACIÓN de un nodo, la FORMA de un
 * nodo y su TEXTO. Los tres últimos llevan prefijo para que no puedan chocar
 * con el id de un efecto ni entre ellos — un nodo tiene colocación siempre, y
 * además forma o texto.
 */
export const transformOwner = (nodeId: string) => `tr:${nodeId}`
export const shapeOwner = (nodeId: string) => `sh:${nodeId}`
export const textOwner = (nodeId: string) => `tx:${nodeId}`
