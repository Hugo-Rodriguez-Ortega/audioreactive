import type { Graphics } from 'pixi.js'
import { colorParam, optionParam, param, type ParamDef, type ParamValues } from '../effects/types'
import type { PathPoint, ShapeKind } from '../store/tree'
import { samplePath, trimPath } from './path'

/**
 * El registro de FORMAS: las capas que se dibujan en vez de cargarse.
 *
 * Es el hermano del registro de efectos y sigue su misma idea — cada forma es un
 * objeto autocontenido que declara sus mandos y qué hace con ellos, y el motor
 * no conoce el nombre de ninguna—, pero vive aparte a propósito: un efecto
 * TRANSFORMA píxeles que ya existen y una forma los CREA. Confundirlos era el
 * error que había que evitar; meter esto en `EffectDef` obligaría a que todo el
 * motor de filtros supiera de un caso que no es un filtro.
 *
 * Los mandos son `ParamDef` (los mismos que usan los efectos y la colocación),
 * así que el panel los pinta con los controles de siempre y heredan gratis la
 * sensibilidad al audio, la banda, la respuesta y los LFOs.
 */

/** Lo que la forma necesita saber de la mesa para dibujarse. */
export interface ShapeContext {
  width: number
  height: number
  /** Los puntos del trazado (solo la forma `path` los usa). */
  points?: readonly PathPoint[]
}

export interface ShapeDef {
  kind: ShapeKind
  label: string
  params: ParamDef[]
  /**
   * Dibuja la forma con los valores YA modulados de este fotograma.
   *
   * Se dibuja centrada en el origen: quien la coloca es el bloque «Colocación»
   * del nodo, igual que con una imagen. Si la forma se dibujara en la esquina,
   * girarla o escalarla lo haría alrededor de un punto que no es su centro y
   * habría que compensarlo desde fuera.
   */
  draw(g: Graphics, values: ParamValues, ctx: ShapeContext): void
}

/**
 * Los tamaños van en % del LADO CORTO de la mesa.
 *
 * Es la misma decisión que ya se tomó con el desplazamiento del eje en
 * «Simetría»: contra el lado corto, el recorrido del mando significa lo mismo en
 * 16:9 que en 9:16, y un círculo al 50 % es igual de grande en los dos. Contra
 * el ancho, cambiar de formato encogería o inflaría todas las formas del
 * proyecto.
 */
const unidad = (ctx: ShapeContext) => Math.min(ctx.width, ctx.height) / 100

/** Mandos que tienen todas las formas: relleno y contorno. */
const PINTURA: ParamDef[] = [
  colorParam('fill', 'Relleno', 0xff2d55),
  // 0 = sin relleno, solo contorno. Es lo que permite las formas «de línea» sin
  // un interruptor aparte, y además se puede modular.
  param('fillAlpha', 'Opacidad del relleno', {
    min: 0,
    max: 1,
    step: 0.01,
    default: 1,
    amount: 40,
  }),
  param('stroke', 'Grosor del contorno', { min: 0, max: 40, step: 0.5, default: 0, amount: 50 }),
  colorParam('strokeColor', 'Color del contorno', 0xffffff),
  /*
    Dónde se pinta el contorno respecto del borde de la figura. No es un
    capricho: cambia el TAMAÑO efectivo de la forma. Con el contorno fuera, un
    círculo de 60 con un borde de 10 mide 70; con el contorno dentro sigue
    midiendo 60 y lo que se come es el relleno. Al alinear formas o encajarlas
    dentro de una máscara, esa diferencia es justo la que descuadra el montaje.

    Por defecto CENTRO, que es lo que hacía antes de existir este mando (el
    valor de fábrica de PixiJS) y lo que mantiene igual cualquier proyecto ya
    guardado.
  */
  optionParam('strokeAlign', 'Posición del contorno', ['Interior', 'Centro', 'Exterior'], 1),
]

/**
 * De la opción elegida al número que quiere PixiJS.
 *
 * Va del revés a propósito: en PixiJS `alignment` 1 es DENTRO y 0 es FUERA, que
 * es al contrario de como se lee la lista. Traducirlo aquí, en un sitio, evita
 * tener que recordarlo en cada forma.
 */
const ALINEACION = [1, 0.5, 0]

/** Aplica relleno y contorno. Lo comparten las cuatro formas. */
function pintar(g: Graphics, v: ParamValues, ctx: ShapeContext) {
  if (v.fillAlpha > 0) g.fill({ color: v.fill, alpha: v.fillAlpha })
  // El grosor va también en % del lado corto: si fuera en píxeles del lienzo, el
  // mismo proyecto exportado a 4K tendría el contorno cuatro veces más fino.
  if (v.stroke > 0) {
    g.stroke({
      color: v.strokeColor,
      width: v.stroke * unidad(ctx),
      // El índice puede llegar fuera de rango si un proyecto guardado trae un
      // valor de una versión con más opciones: se cae al centro, que es el
      // comportamiento de siempre.
      alignment: ALINEACION[Math.round(v.strokeAlign)] ?? 0.5,
    })
  }
}

export const SHAPES: ShapeDef[] = [
  {
    kind: 'rect',
    label: 'Rectángulo',
    params: [
      param('width', 'Ancho', { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      param('height', 'Alto', { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      // El redondeo va en % del lado MÁS CORTO del propio rectángulo, no de la
      // mesa: al 100 % una barra alargada queda con los extremos en semicírculo
      // —una pastilla— en vez de deformarse.
      param('radius', 'Esquinas', { min: 0, max: 100, step: 1, default: 0, amount: 60 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      const w = v.width * u
      const h = v.height * u
      const r = (Math.min(w, h) / 2) * (v.radius / 100)
      if (r > 0) g.roundRect(-w / 2, -h / 2, w, h, r)
      else g.rect(-w / 2, -h / 2, w, h)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'ellipse',
    label: 'Elipse',
    params: [
      param('width', 'Ancho', { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      param('height', 'Alto', { min: 0, max: 200, step: 0.5, default: 60, amount: 40 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      g.ellipse(0, 0, (v.width * u) / 2, (v.height * u) / 2)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'polygon',
    label: 'Polígono',
    params: [
      // Los lados se redondean al dibujar: modularlos con el audio hace que la
      // figura cambie de forma a saltos con la música, que es justo la gracia.
      param('sides', 'Lados', { min: 3, max: 16, step: 1, default: 6, amount: 50 }),
      param('radius', 'Tamaño', { min: 0, max: 120, step: 0.5, default: 35, amount: 45 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      // `regularPoly` arranca el primer vértice a la derecha; se gira un cuarto
      // de vuelta para que apunte ARRIBA, que es como se dibuja un polígono en
      // cualquier editor.
      g.regularPoly(0, 0, v.radius * unidad(ctx), Math.round(v.sides), -Math.PI / 2)
      pintar(g, v, ctx)
    },
  },
  {
    kind: 'star',
    label: 'Estrella',
    params: [
      param('sides', 'Puntas', { min: 3, max: 16, step: 1, default: 5, amount: 50 }),
      param('radius', 'Tamaño', { min: 0, max: 120, step: 0.5, default: 35, amount: 45 }),
      // Cuánto se hunden los valles respecto de las puntas. Cerca de 1 la
      // estrella se vuelve un polígono; cerca de 0, una ráfaga de agujas.
      param('inner', 'Hundido', { min: 0.05, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      ...PINTURA,
    ],
    draw: (g, v, ctx) => {
      const r = v.radius * unidad(ctx)
      g.star(0, 0, Math.round(v.sides), r, r * v.inner, -Math.PI / 2)
      pintar(g, v, ctx)
    },
  },
  {
    /**
     * Trazado: una línea por los puntos marcados con la pluma (2026-09-19).
     *
     * Lo que lo hace audio-reactivo es el RECORTE: «Inicio», «Fin» y
     * «Desplazamiento» dicen qué trozo de la línea se ve, así que con el sonido
     * la línea se dibuja sola, se borra o corre por el trazado. Es el «trim
     * paths» de After Effects, y el suavizado evita tener que manejar
     * tiradores: la curva pasa por los puntos.
     */
    kind: 'path',
    label: 'Trazado',
    params: [
      param('smooth', 'Suavizado', { min: 0, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      optionParam('closed', 'Forma', ['Abierto', 'Cerrado'], 0),
      param('trimStart', 'Inicio', { min: 0, max: 100, step: 0.5, default: 0, amount: 50 }),
      param('trimEnd', 'Fin', { min: 0, max: 100, step: 0.5, default: 100, amount: 50 }),
      param('trimOffset', 'Desplazamiento', { min: -100, max: 100, step: 0.5, default: 0, amount: 50 }),
      colorParam('fill', 'Relleno', 0xff2d55),
      param('fillAlpha', 'Opacidad del relleno', { min: 0, max: 1, step: 0.01, default: 0, amount: 40 }),
      param('stroke', 'Grosor', { min: 0, max: 40, step: 0.5, default: 2, amount: 50 }),
      colorParam('strokeColor', 'Color de la línea', 0xffffff),
    ],
    draw: (g, v, ctx) => {
      const u = unidad(ctx)
      const puntos = (ctx.points ?? []).map((p) => ({ x: p.x * u, y: p.y * u }))
      if (puntos.length < 2) return
      const cerrado = Math.round(v.closed) === 1
      const linea = samplePath(puntos, cerrado, v.smooth)
      // El relleno es de la figura ENTERA (el recorte es de la línea): solo si
      // está cerrada, que abierta no encierra nada.
      if (cerrado && v.fillAlpha > 0 && puntos.length >= 3) {
        g.poly(linea.flatMap((p) => [p.x, p.y]))
        g.fill({ color: v.fill, alpha: v.fillAlpha })
      }
      if (v.stroke > 0) {
        for (const trozo of trimPath(linea, cerrado, v.trimStart, v.trimEnd, v.trimOffset)) {
          g.moveTo(trozo[0].x, trozo[0].y)
          for (let i = 1; i < trozo.length; i++) g.lineTo(trozo[i].x, trozo[i].y)
          g.stroke({ color: v.strokeColor, width: v.stroke * u, cap: 'round', join: 'round' })
        }
      }
    },
  },
]

export const SHAPE_MAP: Record<string, ShapeDef | undefined> = Object.fromEntries(
  SHAPES.map((s) => [s.kind, s]),
)
