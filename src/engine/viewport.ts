/**
 * Las cuentas de la VISTA del lienzo: cuánto zoom y cuánto desplazamiento.
 *
 * Es estado de la pantalla, no del proyecto: no se guarda, no entra en el
 * historial y no cambia nada de lo que se exporta. Vive aparte del motor para
 * poder comprobar sin navegador las dos cosas que se notan al instante si
 * fallan: que el zoom acerque el punto que hay bajo el cursor (y no el centro)
 * y que desplazarse nunca deje la mesa perdida fuera del hueco.
 *
 * Unidades: el desplazamiento va en píxeles de PANTALLA, medido desde el centro
 * del hueco hasta el centro del lienzo. El zoom multiplica al ajuste que hace
 * caber la mesa en el hueco (1 = cabe justa).
 */

export const ZOOM_MIN = 0.15
export const ZOOM_MAX = 10

/**
 * Lo mínimo que se queda a la vista del lienzo, en píxeles de pantalla.
 *
 * Sin un tope, un arrastre largo (o un deslizamiento de trackpad con inercia)
 * se lleva la mesa fuera del hueco y no hay nada que agarrar para traerla de
 * vuelta: parece que el lienzo ha desaparecido.
 */
export const PAN_MARGIN = 64

export interface ViewState {
  zoom: number
  panX: number
  panY: number
}

/** Lo que hace falta saber del hueco y de la mesa para acotar la vista. */
export interface ViewSizes {
  /** Escala que hace caber la mesa en el hueco. */
  fit: number
  formatW: number
  formatH: number
  hostW: number
  hostH: number
}

export const clampZoom = (zoom: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom))

const acotar = (v: number, limite: number) => Math.max(-limite, Math.min(limite, v))

/**
 * Deja el desplazamiento dentro de lo permitido: siempre queda a la vista, en
 * cada eje, al menos `PAN_MARGIN` píxeles del lienzo (o el lienzo entero si es
 * más pequeño que eso).
 */
export function clampPan(view: ViewState, sizes: ViewSizes): ViewState {
  const escala = sizes.fit * view.zoom
  const ancho = sizes.formatW * escala
  const alto = sizes.formatH * escala
  // Con el centro del lienzo en `pan`, su borde más cercano al hueco queda a
  // `pan ∓ tamaño/2`; el hueco llega hasta `±lado/2`.
  const limX = Math.max(0, (sizes.hostW + ancho) / 2 - Math.min(PAN_MARGIN, ancho))
  const limY = Math.max(0, (sizes.hostH + alto) / 2 - Math.min(PAN_MARGIN, alto))
  return { zoom: view.zoom, panX: acotar(view.panX, limX), panY: acotar(view.panY, limY) }
}

/**
 * Zoom con un punto fijo: lo que hay bajo `point` sigue bajo `point`.
 *
 * `point` va en píxeles de pantalla desde el CENTRO del hueco. Un punto del
 * lienzo está en `(point − pan) / escala`; para que siga en el mismo sitio con
 * la escala nueva, el desplazamiento se multiplica por la misma razón que el
 * zoom alrededor de ese punto. La razón sale del zoom YA acotado, así que en
 * los topes el punto tampoco se mueve: simplemente no se acerca más.
 */
export function zoomAt(view: ViewState, factor: number, point: { x: number; y: number }): ViewState {
  const zoom = clampZoom(view.zoom * factor)
  const k = zoom / view.zoom
  return {
    zoom,
    panX: point.x - (point.x - view.panX) * k,
    panY: point.y - (point.y - view.panY) * k,
  }
}
