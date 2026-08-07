import { useEffect, useRef } from 'react'

/**
 * UN solo `requestAnimationFrame` para toda la interfaz.
 *
 * Los medidores de la aplicación se dibujan fuera de React a propósito —son 60
 * escrituras por segundo y por mando, y meterlas en el estado repintaría el
 * panel entero sin parar—, pero cada componente abría su PROPIO bucle. Con diez
 * tarjetas de efecto abiertas eran más de veinte bucles compitiendo, cada uno
 * con su propia llamada al navegador y su propio momento dentro del fotograma.
 *
 * Con un reloj central hay una sola llamada y todos los medidores dibujan el
 * MISMO instante, que además arregla un defecto sutil: con bucles sueltos, el
 * espectro y el osciloscopio de una misma tarjeta podían quedar desfasados un
 * fotograma entre sí y enseñar dos momentos distintos de la misma señal.
 *
 * El bucle solo corre mientras haya alguien mirando: sin suscriptores se para,
 * y no se queda despertando a la pestaña de fondo para no dibujar nada.
 */
type Tick = (ahora: number) => void

const suscriptores = new Set<Tick>()
let raf = 0

function latido(ahora: number) {
  // Se recorre una COPIA: un suscriptor puede darse de baja desde dentro de su
  // propio tic (un componente que se desmonta al dibujar), y modificar el `Set`
  // mientras se recorre se saltaría al siguiente sin avisar.
  for (const cb of [...suscriptores]) cb(ahora)
  raf = suscriptores.size ? requestAnimationFrame(latido) : 0
}

/** Da de alta un dibujante. Devuelve la baja. */
export function subscribeTick(cb: Tick): () => void {
  suscriptores.add(cb)
  if (!raf) raf = requestAnimationFrame(latido)
  return () => {
    suscriptores.delete(cb)
    if (!suscriptores.size && raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
}

/** Cuántos dibujantes hay ahora mismo (lo usa el test del reloj). */
export function tickCount(): number {
  return suscriptores.size
}

/**
 * El reloj central desde un componente.
 *
 * La función se guarda en una ref y la suscripción se hace UNA vez: pasarla
 * como dependencia daría de alta y de baja en cada render, que es justo el
 * churn que este reloj viene a quitar.
 */
export function useTick(cb: Tick) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => subscribeTick((ahora) => ref.current(ahora)), [])
}
