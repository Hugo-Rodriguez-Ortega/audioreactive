import { describe, expect, it } from 'vitest'
import { colocar, contarCapas, psdANodos, type CapaLeida } from './psdImport'

/** Una capa de PSD de mentira: lo que importa es su caja, no sus píxeles. */
const capa = (p: Partial<CapaLeida> & { left: number; top: number; right: number; bottom: number }): CapaLeida => ({
  name: 'capa',
  canvas: {} as HTMLCanvasElement,
  ...p,
})

describe('colocar una capa del PSD en el proyecto', () => {
  const doc = { ancho: 1000, alto: 1000 }
  const formato = { width: 1000, height: 1000 }

  it('una capa que ocupa todo el documento se queda como está', () => {
    const r = colocar({ left: 0, top: 0, ancho: 1000, alto: 1000 }, doc, formato)
    expect(r).toEqual({ x: 0, y: 0, escala: 1 })
  })

  it('una capa centrada y pequeña se encoge y no se mueve', () => {
    const r = colocar({ left: 250, top: 250, ancho: 500, alto: 500 }, doc, formato)
    expect(r.x).toBe(0)
    expect(r.y).toBe(0)
    // Ocupa la mitad del documento: en el proyecto tiene que verse a la mitad.
    expect(r.escala).toBeCloseTo(0.5)
  })

  it('una capa en la esquina se va a su esquina', () => {
    const r = colocar({ left: 0, top: 0, ancho: 500, alto: 500 }, doc, formato)
    // Su centro está a un cuarto del ancho por encima y a la izquierda.
    expect(r.x).toBeCloseTo(-25)
    expect(r.y).toBeCloseTo(-25)
  })

  it('con el formato más ancho que el PSD, manda el lado que limita', () => {
    // Documento cuadrado en una mesa 16:9: cabe por el alto.
    const r = colocar({ left: 0, top: 0, ancho: 1000, alto: 1000 }, doc, { width: 1920, height: 1080 })
    expect(r.escala).toBeCloseTo(1)
    expect(r.x).toBe(0)
    // Media capa a la derecha del centro del documento, medida en % del ancho.
    const media = colocar({ left: 500, top: 0, ancho: 500, alto: 1000 }, doc, { width: 1920, height: 1080 })
    expect(media.x).toBeCloseTo(((250 * (1080 / 1000)) / 1920) * 100, 1)
  })
})

describe('el árbol del PSD a nodos del proyecto', () => {
  const formato = { width: 1000, height: 1000 }

  it('da la vuelta al orden: en Photoshop la última capa va encima', () => {
    const psd = {
      width: 1000,
      height: 1000,
      children: [
        capa({ name: 'fondo', left: 0, top: 0, right: 1000, bottom: 1000 }),
        capa({ name: 'encima', left: 0, top: 0, right: 1000, bottom: 1000 }),
      ],
    }
    const { nodos } = psdANodos(psd, formato)
    expect(nodos.map((n) => n.nombre)).toEqual(['encima', 'fondo'])
  })

  it('conserva grupos, opacidad, fusión y visibilidad', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [
        {
          name: 'grupo',
          opacity: 0.5,
          children: [
            capa({ name: 'hija', left: 0, top: 0, right: 100, bottom: 100, blendMode: 'multiply', hidden: true }),
          ],
        },
      ],
    }
    const { nodos } = psdANodos(psd, formato)
    expect(nodos).toHaveLength(1)
    expect(nodos[0].nombre).toBe('grupo')
    expect(nodos[0].opacidad).toBe(50)
    const hija = nodos[0].hijos![0]
    expect(hija.blend).toBe('multiply')
    expect(hija.visible).toBe(false)
  })

  it('los modos de fusión que no existen aquí entran como normal', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [capa({ left: 0, top: 0, right: 100, bottom: 100, blendMode: 'soft light' })],
    }
    expect(psdANodos(psd, formato).nodos[0].blend).toBe('normal')
  })

  it('«linear dodge» es el aditivo de aquí', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [capa({ left: 0, top: 0, right: 100, bottom: 100, blendMode: 'linear dodge (add)' })],
    }
    expect(psdANodos(psd, formato).nodos[0].blend).toBe('add')
  })

  it('las capas sin píxeles y los grupos vacíos se caen', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [
        { name: 'vacío', children: [] },
        { name: 'sin caja', canvas: {} as HTMLCanvasElement, left: 0, top: 0, right: 0, bottom: 0 },
        capa({ name: 'buena', left: 0, top: 0, right: 100, bottom: 100 }),
      ],
    }
    const { nodos } = psdANodos(psd, formato)
    expect(nodos.map((n) => n.nombre)).toEqual(['buena'])
  })

  it('cuenta las capas con imagen, grupos incluidos', () => {
    const capas: CapaLeida[] = [
      capa({ left: 0, top: 0, right: 10, bottom: 10 }),
      { name: 'g', children: [capa({ left: 0, top: 0, right: 10, bottom: 10 })] },
    ]
    expect(contarCapas(capas)).toBe(2)
  })

  it('pasado el tope, las de más se cuentan como descartadas', () => {
    const muchas = Array.from({ length: 70 }, (_, i) =>
      capa({ name: `c${i}`, left: 0, top: 0, right: 10, bottom: 10 }),
    )
    const { nodos, descartadas } = psdANodos({ width: 100, height: 100, children: muchas }, formato)
    expect(nodos).toHaveLength(60)
    expect(descartadas).toBe(10)
  })
})

describe('lo que Photoshop hace y aquí no', () => {
  const formato = { width: 1000, height: 1000 }

  it('anota por su nombre las capas con estilos, ajustes o recorte', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [
        capa({ name: 'con sombra', left: 0, top: 0, right: 100, bottom: 100, effects: { dropShadow: [{}] } }),
        { name: 'curvas', adjustment: { type: 'curves' } },
        capa({ name: 'recortada', left: 0, top: 0, right: 100, bottom: 100, clipping: true }),
        capa({ name: 'normal', left: 0, top: 0, right: 100, bottom: 100 }),
      ],
    }
    const { sinSoporte } = psdANodos(psd, formato)
    expect(sinSoporte.estilos).toEqual(['con sombra'])
    expect(sinSoporte.ajustes).toEqual(['curvas'])
    expect(sinSoporte.recortadas).toEqual(['recortada'])
  })

  it('un `effects` apagado o solo con la escala no cuenta como estilo', () => {
    const psd = {
      width: 100,
      height: 100,
      children: [capa({ name: 'limpia', left: 0, top: 0, right: 100, bottom: 100, effects: { disabled: true, scale: 1 } })],
    }
    expect(psdANodos(psd, formato).sinSoporte.estilos).toEqual([])
  })

  it('la máscara llega en coordenadas del lienzo de la capa', () => {
    const psd = {
      width: 200,
      height: 200,
      children: [
        capa({
          name: 'con máscara',
          left: 50,
          top: 60,
          right: 150,
          bottom: 160,
          mask: { left: 70, top: 90, right: 150, bottom: 160, canvas: {} as HTMLCanvasElement, defaultColor: 0 },
        }),
      ],
    }
    const nodo = psdANodos(psd, formato).nodos[0]
    // La máscara empieza 20 px a la derecha y 30 px por debajo de la capa.
    expect(nodo.mascara).toEqual({ lienzo: {}, x: 20, y: 30, fuera: 0 })
  })

  it('una máscara desactivada no se aplica', () => {
    const psd = {
      width: 200,
      height: 200,
      children: [
        capa({
          left: 0,
          top: 0,
          right: 100,
          bottom: 100,
          mask: { left: 0, top: 0, right: 100, bottom: 100, canvas: {} as HTMLCanvasElement, disabled: true },
        }),
      ],
    }
    expect(psdANodos(psd, formato).nodos[0].mascara).toBeUndefined()
  })
})
