import { ImageSource } from 'pixi.js'
import type { RampStop } from '../store/tree'

/**
 * Cuántos escalones tiene la tabla. 256 es un byte de brillo: más no aporta
 * nada porque el propio color de entrada no distingue más, y menos se ve como
 * bandas en un degradado suave.
 */
const PASOS = 256

/**
 * Una rampa de colores, convertida en la textura que muestrea el shader.
 *
 * **Por qué una tabla y no las paradas como uniformes.** Con uniformes, el
 * shader tendría que recorrer la lista por cada píxel buscando entre qué dos
 * paradas cae, con un bucle de tope fijo — o sea un máximo de paradas metido en
 * el shader— y una comparación por parada y por píxel. Con la tabla es UNA
 * lectura de textura, el número de paradas deja de importar, y la interpolación
 * entre escalones la hace el hardware.
 *
 * La tabla se redibuja SOLO cuando cambian las paradas. Se compara por una
 * firma de texto en vez de por identidad de objeto porque el store entrega un
 * array nuevo en cada edición: comparando referencias se rehará la textura en
 * cada fotograma, que es exactamente lo que hay que evitar.
 *
 * Y se reutiliza el MISMO lienzo y la MISMA textura en vez de crear otras: una
 * textura nueva por cambio deja la anterior huérfana en la GPU, y arrastrar una
 * parada son sesenta cambios por segundo.
 */
export class RampLut {
  readonly source: ImageSource
  private readonly ctx: CanvasRenderingContext2D
  private firma = ''

  constructor() {
    const lienzo = document.createElement('canvas')
    lienzo.width = PASOS
    lienzo.height = 1
    const ctx = lienzo.getContext('2d')
    if (!ctx) throw new Error('sin contexto 2D para la rampa')
    this.ctx = ctx
    this.source = new ImageSource({
      resource: lienzo,
      // Sin repetición: un brillo de 0 o de 1 tiene que dar el color del
      // extremo, no envolver al otro lado de la rampa.
      addressMode: 'clamp-to-edge',
      // Lineal para que los 256 escalones no se vean como escalones.
      scaleMode: 'linear',
    })
  }

  /** Redibuja la tabla si las paradas han cambiado. Devuelve la textura. */
  sync(stops: readonly RampStop[]): ImageSource {
    const firma = stops.map((s) => `${s.at.toFixed(4)}:${s.color}`).join('|')
    if (firma === this.firma) return this.source
    this.firma = firma

    const grad = this.ctx.createLinearGradient(0, 0, PASOS, 0)
    for (const s of stops) grad.addColorStop(Math.max(0, Math.min(1, s.at)), hex(s.color))
    this.ctx.fillStyle = grad
    this.ctx.fillRect(0, 0, PASOS, 1)
    // Sin esto la textura de la GPU se queda con el dibujo anterior: el lienzo
    // cambia, pero nadie ha dicho que haya que volver a subirlo.
    this.source.update()
    return this.source
  }
}

const hex = (packed: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(packed))).toString(16).padStart(6, '0')}`
