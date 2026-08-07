import { useSyncExternalStore } from 'react'
import { engineRef, subscribeEngine } from '../engine/VisualEngine'

/** Tope de reserva mientras el motor no existe todavía. */
const RESERVA = 4096

/**
 * Píxeles máximos por lado que admite la tarjeta gráfica.
 *
 * Leerlo directamente de `engineRef.current` en el cuerpo de un componente no
 * funciona, y esa era la trampa: el motor se crea de forma asíncrona bastante
 * después del primer render, así que en ese primer render vale `null`, se coge
 * el valor de reserva… y nada vuelve a provocar un render, de modo que el aviso
 * se quedaba enseñando 4096 para siempre. En una tarjeta de 16384 el usuario
 * veía un límite cuatro veces más bajo que el real; en una de 2048, uno más alto
 * que el real, que es el caso peligroso.
 *
 * Con `useSyncExternalStore` la interfaz se entera en cuanto el motor se
 * publica.
 */
export function useMaxTextureSize(): number {
  return useSyncExternalStore(
    subscribeEngine,
    () => engineRef.current?.maxTextureSize ?? RESERVA,
    () => RESERVA,
  )
}
