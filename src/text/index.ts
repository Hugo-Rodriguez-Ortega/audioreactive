import type { TextStyleOptions } from 'pixi.js'
import {
  colorParam,
  optionParam,
  param,
  textParam,
  type ParamDef,
  type ParamValues,
} from '../effects/types'

/**
 * Los mandos de una capa de TEXTO y cómo se traducen al estilo del motor.
 *
 * Es el hermano del registro de formas (`src/shapes/`) y comparte su idea: una
 * capa dibujada declara sus mandos como `ParamDef`, así que el panel los pinta
 * con los controles de siempre y heredan gratis sensibilidad, banda, respuesta,
 * LFO y compás. Un titular que engorda con el bombo no cuesta nada específico.
 *
 * Vive aparte de las formas —y no como una quinta primitiva— porque un texto
 * no se dibuja con `Graphics`: lo rasteriza el navegador con una tipografía, y
 * eso trae detrás las fuentes, sus licencias, su carga asíncrona y su coste de
 * re-rasterizado. Meterlo en `ShapeDef` obligaría a que las cuatro primitivas
 * supieran de todo eso.
 */

/** Lo que el texto necesita saber de la mesa para dimensionarse. */
export interface TextContext {
  width: number
  height: number
}

/**
 * Los tamaños van en % del LADO CORTO de la mesa, igual que en las formas.
 *
 * Mismo motivo: el recorrido del mando significa lo mismo en 16:9 que en 9:16,
 * cambiar de formato no infla ni encoge el montaje, y exportar a 4K no adelgaza
 * el contorno. Un tamaño en píxeles del lienzo tendría las tres pegas.
 */
const unidad = (ctx: TextContext) => Math.min(ctx.width, ctx.height) / 100

export const TEXT_ALIGNS = ['Izquierda', 'Centro', 'Derecha'] as const
const ALIGN_CSS = ['left', 'center', 'right'] as const

export const TEXT_PARAMS: ParamDef[] = [
  textParam('content', 'Texto', 'TEXTO', true),
  param('size', 'Tamaño', { min: 1, max: 120, step: 0.5, default: 14, amount: 40 }),
  /*
    El grosor es el mando que justifica que cuatro de las cinco fuentes de
    fábrica sean VARIABLES. Con un eje continuo, engordar un titular con el
    bombo es un deslizador más; con ficheros de peso fijo habría que saltar
    entre dos, que no es modular, es parpadear.

    Ojo con lo que se puede prometer: una fuente del sistema SIN eje de peso
    ignora este mando por completo (ver `EXTERNAL_WEIGHT` en `fonts/local.ts`).
    No es un fallo, es que esa tipografía solo tiene un grosor.
  */
  param('weight', 'Grosor', { min: 1, max: 1000, step: 1, default: 400, amount: 30 }),
  // Interletraje en % del tamaño de la letra, no en píxeles: así abrir el
  // espaciado de un titular grande y de uno pequeño se siente igual, y modular
  // el tamaño no descuadra el interletraje.
  param('tracking', 'Interletraje', { min: -20, max: 100, step: 0.5, default: 0, amount: 30 }),
  param('lineHeight', 'Interlineado', { min: 0.5, max: 3, step: 0.01, default: 1.15, amount: 25 }),
  /*
    Ancho máximo antes de partir la línea, en % del ancho de la mesa. A 0 no se
    parte nunca y mandan los saltos de línea escritos a mano, que es lo que se
    espera al teclear un titular. Con ajuste, el texto se recompone —y como es
    un mando normal, se puede modular: un párrafo que se estrecha con la música
    se reordena solo.
  */
  param('wrap', 'Ancho de caja', { min: 0, max: 100, step: 0.5, default: 0, amount: 0 }),
  optionParam('align', 'Alineación', [...TEXT_ALIGNS], 1),
  colorParam('fill', 'Color', 0xffffff),
  param('fillAlpha', 'Opacidad del color', { min: 0, max: 1, step: 0.01, default: 1, amount: 40 }),
  param('stroke', 'Grosor del contorno', { min: 0, max: 20, step: 0.1, default: 0, amount: 50 }),
  colorParam('strokeColor', 'Color del contorno', 0x000000),
]

export const TEXT_PARAM_MAP: Record<string, ParamDef | undefined> = Object.fromEntries(
  TEXT_PARAMS.map((p) => [p.key, p]),
)

/**
 * De los valores YA modulados de este fotograma al estilo que quiere PixiJS.
 *
 * Función pura y sin PixiJS dentro (solo su tipo), para poder comprobar las
 * conversiones —% del lado corto a píxeles, interletraje relativo al tamaño,
 * interlineado como multiplicador— sin arrancar WebGL.
 */
export function buildTextStyle(
  values: ParamValues,
  family: string,
  ctx: TextContext,
): TextStyleOptions {
  const u = unidad(ctx)
  const fontSize = Math.max(1, values.size * u)
  const wrapWidth = values.wrap * (ctx.width / 100)
  const style: TextStyleOptions = {
    fontFamily: family,
    fontSize,
    // Se pasa el número EXACTO, no redondeado a centenas: con una fuente
    // variable el navegador interpola el eje, así que el grosor sube de forma
    // continua en vez de a saltos de peso en peso.
    fontWeight: String(Math.round(values.weight)) as TextStyleOptions['fontWeight'],
    fill: { color: values.fill, alpha: Math.max(0, Math.min(1, values.fillAlpha)) },
    letterSpacing: (values.tracking / 100) * fontSize,
    // PixiJS quiere el interlineado en PÍXELES; el mando es un multiplicador
    // del tamaño, que es como se piensa («línea y media»).
    lineHeight: values.lineHeight * fontSize,
    align: ALIGN_CSS[Math.round(values.align)] ?? 'center',
    // A 0 no hay caja: el texto ocupa lo que ocupe y solo lo parten los saltos
    // de línea escritos.
    wordWrap: wrapWidth > 0,
    wordWrapWidth: Math.max(1, wrapWidth),
    // Sin esto, una palabra más larga que la caja se sale en vez de partirse.
    breakWords: true,
  }
  if (values.stroke > 0) {
    style.stroke = { color: values.strokeColor, width: values.stroke * u, join: 'round' }
  }
  return style
}

/**
 * Firma del texto dibujado: si no cambia, no hay que volver a rasterizar.
 *
 * Esto NO es una optimización opcional. Rasterizar un texto es dibujarlo en un
 * lienzo 2D y subirlo a la GPU como textura; hacerlo en cada fotograma «por si
 * acaso» costaría milisegundos por capa, y los mandos de una capa de texto
 * nacen estáticos, así que casi siempre no habría cambiado nada.
 *
 * Tres cosas entran en la firma y conviene saber por qué:
 *
 * - **El formato**, porque los tamaños son relativos al lado corto de la mesa.
 * - **La generación de fuentes**: una fuente que termina de cargar DESPUÉS del
 *   primer dibujo dejaría el texto con la letra de repuesto para siempre, y no
 *   se vería ningún error por ninguna parte.
 * - **Los valores redondeados**: se cuantizan a propósito (el tamaño a media
 *   décima, el grosor a entero) para que el temblor de un mando modulado no
 *   dispare un re-rasterizado por cada fotograma sin que se note en pantalla.
 */
export function textSignature(
  content: string,
  values: ParamValues,
  family: string,
  ctx: TextContext,
  fontGeneration: number,
): string {
  const redondeado = TEXT_PARAMS.filter((p) => p.control !== 'text')
    .map((p) => (values[p.key] ?? 0).toFixed(p.key === 'lineHeight' ? 3 : 1))
    .join(',')
  return `${family}|${fontGeneration}|${ctx.width}x${ctx.height}|${redondeado}|${content}`
}
