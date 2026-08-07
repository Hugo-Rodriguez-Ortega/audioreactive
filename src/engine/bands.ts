/**
 * De un espectro a UN número: la energía de una banda de frecuencias.
 *
 * Es la señal que mueve toda la aplicación — el usuario arrastra un rango sobre
 * el espectro y esto es lo que sale por el otro lado.
 *
 * Va en su propio módulo, sin nada de Web Audio, por el mismo motivo que
 * `shaping.ts`: `audio.ts` crea un `AudioContext` al importarse, así que nada de
 * lo que viva allí se puede comprobar sin un navegador. Aquí la cuenta se
 * verifica con Vitest, que es donde se detectan los errores de este tipo.
 */


/**
 * Energía media (0..1) de un rango [loHz, hiHz] dentro de un espectro ya
 * calculado (magnitudes 0..255 por bin, como `getByteFrequencyData`).
 *
 * **La media va ponderada por 1/f, no bin a bin.** Los bins del analizador están
 * repartidos por igual en HERCIOS, pero el oído —y la música— reparten su
 * contenido por igual en OCTAVAS. De 20 Hz a 20 kHz hay diez octavas: la última
 * (10–20 kHz) se lleva ella sola la mitad de los bins, y en un tema normal está
 * prácticamente vacía. Con una media plana, esa mitad muerta arrastraba el
 * resultado hacia abajo y una banda ancha apenas se movía por mucho que sonara
 * el bombo: el mando parecía roto y había que compensarlo subiendo la ganancia.
 *
 * Cada bin pesa lo que ocupa EN OCTAVAS, es decir `ln(borde alto / borde bajo)`
 * del trozo que de verdad cae dentro de la banda pedida. Así cada octava aporta
 * lo mismo, que es lo que el usuario espera al abrir una banda "de graves a
 * agudos".
 *
 * Pesar por 1/f (el bin entero, por su centro) parece equivalente y no lo es:
 * los bordes quedan en manos del redondeo a bins enteros, y como los pesos
 * bajos son los que mandan, el resultado se movía mucho según dónde cayera el
 * primer bin. La misma banda medida con dos resoluciones distintas daba números
 * distintos. Recortando el trozo real de cada bin, los bordes son los que pidió
 * el usuario y no los que impuso la rejilla.
 *
 * En una banda estrecha no cambia nada apreciable respecto de la media plana
 * (dentro de ella la frecuencia es casi constante y todos los pesos salen
 * parecidos). El efecto está donde estaba el problema: en las bandas anchas.
 *
 * Lo usan LOS DOS caminos —el analizador en vivo y el espectrograma del render
 * offline—, y ahí está la gracia de que sea una sola función: dos cuentas
 * separadas eran dos sitios donde tocar, y el día que se tocara solo uno la
 * vista previa y el vídeo exportado dejarían de coincidir sin avisar.
 */
export function energyOf(freq: Uint8Array, sampleRate: number, loHz: number, hiHz: number): number {
  const hzPerBin = sampleRate / 2 / freq.length
  // El bin 0 es la componente continua (0 Hz): no es sonido, y en escala
  // logarítmica su borde inferior ni siquiera existe. La banda empieza, como
  // pronto, en el primer bin de verdad.
  const desde = Math.max(loHz, hzPerBin)
  const hasta = Math.min(hiHz, sampleRate / 2)
  if (hasta <= desde) return 0

  const primero = Math.max(1, Math.floor(desde / hzPerBin))
  const ultimo = Math.min(freq.length - 1, Math.floor(hasta / hzPerBin))

  let sum = 0
  let weight = 0
  for (let i = primero; i <= ultimo; i++) {
    const bajo = Math.max(desde, i * hzPerBin)
    const alto = Math.min(hasta, (i + 1) * hzPerBin)
    if (alto <= bajo) continue
    const w = Math.log(alto / bajo)
    sum += freq[i] * w
    weight += w
  }
  return weight ? sum / weight / 255 : 0
}

/**
 * FLUJO ESPECTRAL de una banda: cuánta energía SUBE respecto al instante
 * anterior, sumando solo las subidas.
 *
 * Es lo que distingue un golpe de un pasaje fuerte. La heurística de antes
 * —«la energía está muy por encima de su media reciente»— confunde las dos
 * cosas: un sintetizador que entra y se sostiene dispara igual que una caja, y
 * dentro de un pasaje ya fuerte la media sube y los golpes dejan de destacar.
 * Un golpe, en cambio, es energía APARECIENDO de golpe en muchos bins a la vez,
 * y eso es exactamente lo que mide esto.
 *
 * Solo cuentan las subidas: al apagarse una nota baja mucha energía de golpe, y
 * sumar también las bajadas convertiría cada final de nota en un golpe.
 *
 * Los valores del analizador ya vienen en decibelios, así que la resta se hace
 * directamente sobre ellos. El detector offline (`tempo.ts`) comprime con
 * `log1p` porque allí trabaja con magnitudes lineales: es el mismo criterio
 * expresado en la escala de cada sitio.
 *
 * La ponderación por octavas es la de `energyOf`, para que el flujo de una banda
 * ancha no lo dominen los agudos.
 */
export function fluxOf(
  freq: Uint8Array,
  prev: Uint8Array,
  sampleRate: number,
  loHz: number,
  hiHz: number,
): number {
  if (prev.length !== freq.length) return 0
  const hzPerBin = sampleRate / 2 / freq.length
  const desde = Math.max(loHz, hzPerBin)
  const hasta = Math.min(hiHz, sampleRate / 2)
  if (hasta <= desde) return 0

  const primero = Math.max(1, Math.floor(desde / hzPerBin))
  const ultimo = Math.min(freq.length - 1, Math.floor(hasta / hzPerBin))

  let sum = 0
  let weight = 0
  for (let i = primero; i <= ultimo; i++) {
    const bajo = Math.max(desde, i * hzPerBin)
    const alto = Math.min(hasta, (i + 1) * hzPerBin)
    if (alto <= bajo) continue
    const w = Math.log(alto / bajo)
    const subida = freq[i] - prev[i]
    if (subida > 0) sum += subida * w
    weight += w
  }
  return weight ? sum / weight / 255 : 0
}
