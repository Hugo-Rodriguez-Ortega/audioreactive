import { describe, expect, it } from 'vitest'
import { PAN_MARGIN, ZOOM_MAX, ZOOM_MIN, clampPan, clampZoom, zoomAt, type ViewSizes } from './viewport'

/**
 * La vista del lienzo, sin navegador.
 *
 * Las dos promesas que se comprueban son las que se notan en el primer segundo
 * de uso si se rompen: el zoom acerca lo que hay bajo el cursor, y desplazarse
 * no puede dejar la mesa perdida fuera del hueco.
 */

const sizes: ViewSizes = { fit: 0.5, formatW: 1920, formatH: 1080, hostW: 1000, hostH: 700 }

/** Dónde cae un punto de pantalla (desde el centro del hueco) dentro del lienzo, en px de mesa. */
const enLaMesa = (view: { zoom: number; panX: number; panY: number }, p: { x: number; y: number }) => ({
  x: (p.x - view.panX) / (sizes.fit * view.zoom),
  y: (p.y - view.panY) / (sizes.fit * view.zoom),
})

describe('zoomAt', () => {
  it('lo que hay bajo el cursor se queda bajo el cursor', () => {
    const antes = { zoom: 1.3, panX: 40, panY: -25 }
    const cursor = { x: 210, y: -130 }
    const despues = zoomAt(antes, 1.8, cursor)
    expect(despues.zoom).toBeCloseTo(2.34)
    expect(enLaMesa(despues, cursor).x).toBeCloseTo(enLaMesa(antes, cursor).x)
    expect(enLaMesa(despues, cursor).y).toBeCloseTo(enLaMesa(antes, cursor).y)
  })

  it('en el centro del hueco y sin desplazamiento, se queda centrado', () => {
    expect(zoomAt({ zoom: 1, panX: 0, panY: 0 }, 2, { x: 0, y: 0 })).toEqual({ zoom: 2, panX: 0, panY: 0 })
  })

  it('en los topes no se acerca más, pero el punto tampoco se mueve', () => {
    const antes = { zoom: ZOOM_MAX / 1.1, panX: 10, panY: 10 }
    const cursor = { x: 100, y: 50 }
    const despues = zoomAt(antes, 5, cursor)
    expect(despues.zoom).toBe(ZOOM_MAX)
    expect(enLaMesa(despues, cursor).x).toBeCloseTo(enLaMesa(antes, cursor).x)
  })
})

describe('clampZoom', () => {
  it('acota a los topes', () => {
    expect(clampZoom(0.01)).toBe(ZOOM_MIN)
    expect(clampZoom(99)).toBe(ZOOM_MAX)
    expect(clampZoom(2)).toBe(2)
  })
})

describe('clampPan', () => {
  it('un desplazamiento enorme deja a la vista el margen, ni más ni menos', () => {
    const v = clampPan({ zoom: 1, panX: 1e6, panY: -1e6 }, sizes)
    const ancho = sizes.formatW * sizes.fit
    const alto = sizes.formatH * sizes.fit
    // Borde izquierdo del lienzo = pan − ancho/2; borde derecho del hueco = hostW/2.
    expect(sizes.hostW / 2 - (v.panX - ancho / 2)).toBeCloseTo(PAN_MARGIN)
    expect(v.panY + alto / 2 - -sizes.hostH / 2).toBeCloseTo(PAN_MARGIN)
  })

  it('no toca un desplazamiento que ya está dentro', () => {
    expect(clampPan({ zoom: 2, panX: 120, panY: -80 }, sizes)).toEqual({ zoom: 2, panX: 120, panY: -80 })
  })

  it('un lienzo más pequeño que el margen no puede desaparecer', () => {
    const diminuto: ViewSizes = { ...sizes, formatW: 40, formatH: 40, fit: 1 }
    const v = clampPan({ zoom: 1, panX: 1e6, panY: 0 }, diminuto)
    // Entero a la vista: su borde izquierdo no pasa del borde derecho del hueco menos su ancho.
    expect(v.panX - 20).toBeCloseTo(diminuto.hostW / 2 - 40)
  })
})
