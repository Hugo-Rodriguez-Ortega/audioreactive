/**
 * Nivel ya moldeado (0..1) de cada efecto, publicado por el motor en cada
 * fotograma y leído por el medidor de su tarjeta.
 *
 * Va por fuera del store a propósito: son 60 escrituras por segundo y por
 * efecto, y meterlas en el estado de React repintaría el panel entero sin parar.
 * El medidor lo lee con su propio rAF y toca el DOM directamente.
 */
export const effectLevels = new Map<string, number>()

/** Señal CRUDA (tras ganancia, antes de moldear): el osciloscopio compara las dos. */
export const effectRaw = new Map<string, number>()
