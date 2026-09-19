import type { BlendMode } from './tree'

/**
 * Importar un `.psd` con sus CAPAS separadas (nota de Hugo, 2026-09-19).
 *
 * La idea que traía la nota: montar o probar algo en Photoshop y traerlo aquí
 * para aplicarle lo que este programa sabe hacer. Por eso no se importa la
 * imagen aplanada —para eso basta exportar un PNG— sino una capa del proyecto
 * por cada capa del PSD, con su sitio, su opacidad, su fusión y sus grupos.
 *
 * Esta parte es PURA salvo por los lienzos: recibe lo que ha leído `ag-psd` y
 * devuelve la lista de capas ya colocadas en las unidades del documento, así
 * que la colocación se puede probar sin abrir un PSD de verdad.
 */

/** Como mucho, para no montar un proyecto imposible de manejar. */
export const MAX_CAPAS_PSD = 60
/** Lado máximo de cada capa: por encima, la GPU no la admitiría como textura. */
export const MAX_LADO_PSD = 4096

/** Lo que `ag-psd` devuelve de cada capa, reducido a lo que se usa aquí. */
export interface CapaLeida {
  name?: string
  left?: number
  top?: number
  right?: number
  bottom?: number
  opacity?: number
  hidden?: boolean
  blendMode?: string
  clipping?: boolean
  canvas?: HTMLCanvasElement
  children?: CapaLeida[]
  /** Máscara de capa: su caja es del DOCUMENTO, no de la capa. */
  mask?: {
    left?: number
    top?: number
    right?: number
    bottom?: number
    defaultColor?: number
    disabled?: boolean
    canvas?: HTMLCanvasElement
  }
  /** Estilos de capa (sombra, resplandor, trazo…): vienen como DATOS. */
  effects?: Record<string, unknown>
  /** Capa de ajuste (curvas, niveles, tono…): no tiene píxeles propios. */
  adjustment?: unknown
}

export interface NodoImportado {
  nombre: string
  visible: boolean
  /** 0-100, como el canal de colocación del proyecto. */
  opacidad: number
  blend: BlendMode
  /** Solo las capas con imagen; un grupo trae `hijos`. */
  lienzo?: HTMLCanvasElement
  /** Colocación en el proyecto: x/y en % del formato, escala relativa. */
  x?: number
  y?: number
  escala?: number
  hijos?: NodoImportado[]
  /** La máscara de la capa, ya en coordenadas de SU lienzo. */
  mascara?: { lienzo: HTMLCanvasElement; x: number; y: number; fuera: number }
}

export interface PsdImportado {
  nodos: NodoImportado[]
  ancho: number
  alto: number
  descartadas: number
  /**
   * Lo que Photoshop hace y aquí no se puede reproducir, por nombre de capa.
   *
   * Los estilos de capa (sombra, resplandor, trazo) y las capas de ajuste
   * (curvas, niveles, tono) viven en el PSD como PARÁMETROS, no como píxeles:
   * reproducirlos sería reimplementar Photoshop. En vez de importarlos a medias
   * y que el montaje salga distinto sin explicación, se dicen por su nombre.
   */
  sinSoporte: { estilos: string[]; ajustes: string[]; recortadas: string[] }
}

/**
 * Los modos de fusión de Photoshop que este programa tiene.
 *
 * Los que no están (luz suave, diferencia, tono…) entran como «normal»: es
 * mejor que la capa se vea bien colocada aunque se mezcle distinto, y así
 * queda claro qué falta si algún día se amplían los modos del proyecto.
 */
const FUSION: Record<string, BlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'linear dodge': 'add',
  'linear dodge (add)': 'add',
  lighten: 'screen',
  add: 'add',
}

/** ¿Tiene esta capa píxeles que enseñar? */
function tienePixeles(capa: CapaLeida): boolean {
  const w = (capa.right ?? 0) - (capa.left ?? 0)
  const h = (capa.bottom ?? 0) - (capa.top ?? 0)
  return !!capa.canvas && w > 0 && h > 0
}

/** Cuenta capas con imagen, para saber si hay que recortar la lista. */
export function contarCapas(capas: CapaLeida[]): number {
  let n = 0
  for (const capa of capas) {
    if (capa.children?.length) n += contarCapas(capa.children)
    else if (tienePixeles(capa)) n++
  }
  return n
}

/**
 * Coloca una capa del PSD en el proyecto.
 *
 * Las capas del proyecto se ajustan solas al formato («caben enteras»), así que
 * para que una capa recortada caiga donde estaba hay que deshacer ese ajuste:
 * la escala es la del documento entero respecto a la suya, y la posición, la
 * distancia de su centro al centro del documento, en % del formato.
 */
export function colocar(
  capa: { left: number; top: number; ancho: number; alto: number },
  doc: { ancho: number; alto: number },
  formato: { width: number; height: number },
): { x: number; y: number; escala: number } {
  const ajusteDoc = Math.min(formato.width / doc.ancho, formato.height / doc.alto)
  const ajusteCapa = Math.min(formato.width / capa.ancho, formato.height / capa.alto)
  const cx = capa.left + capa.ancho / 2 - doc.ancho / 2
  const cy = capa.top + capa.alto / 2 - doc.alto / 2
  return {
    x: +(((cx * ajusteDoc) / formato.width) * 100).toFixed(2),
    y: +(((cy * ajusteDoc) / formato.height) * 100).toFixed(2),
    escala: +(ajusteDoc / ajusteCapa).toFixed(4),
  }
}

/**
 * Convierte el árbol de `ag-psd` en nodos listos para el store.
 *
 * Se conserva el orden de Photoshop —abajo del todo primero— dándole la vuelta:
 * aquí el índice 0 es la capa de ARRIBA.
 */
export function psdANodos(
  psd: { width: number; height: number; children?: CapaLeida[] },
  formato: { width: number; height: number },
): PsdImportado {
  const doc = { ancho: psd.width, alto: psd.height }
  let quedan = MAX_CAPAS_PSD
  let descartadas = 0
  const sinSoporte = { estilos: [] as string[], ajustes: [] as string[], recortadas: [] as string[] }

  const convertir = (capas: CapaLeida[]): NodoImportado[] => {
    const out: NodoImportado[] = []
    // De arriba abajo: en el PSD el último hijo es el que se dibuja encima.
    for (const capa of capas.slice().reverse()) {
      const comun = {
        nombre: capa.name?.trim() || 'Capa',
        visible: !capa.hidden,
        opacidad: Math.round(Math.max(0, Math.min(1, capa.opacity ?? 1)) * 100),
        blend: FUSION[(capa.blendMode ?? 'normal').toLowerCase()] ?? 'normal',
      }
      // Lo que Photoshop resuelve y aquí no: se anota para decirlo, no se
      // ignora en silencio.
      if (capa.effects && Object.keys(capa.effects).some((k) => k !== 'disabled' && k !== 'scale')) {
        sinSoporte.estilos.push(comun.nombre)
      }
      if (capa.adjustment) sinSoporte.ajustes.push(comun.nombre)
      if (capa.clipping) sinSoporte.recortadas.push(comun.nombre)

      if (capa.children?.length) {
        const hijos = convertir(capa.children)
        // Un grupo vacío (o cuyos hijos se han descartado) no aporta nada.
        if (hijos.length) out.push({ ...comun, hijos })
        continue
      }
      if (!tienePixeles(capa)) continue
      if (quedan <= 0) {
        descartadas++
        continue
      }
      quedan--
      const left = capa.left ?? 0
      const top = capa.top ?? 0
      const ancho = (capa.right ?? 0) - left
      const alto = (capa.bottom ?? 0) - top
      // La máscara de capa se guarda con su caja del documento; aquí se pasa a
      // coordenadas del lienzo de la capa, que es donde hay que aplicarla.
      const m = capa.mask
      const mascara =
        m?.canvas && !m.disabled
          ? {
              lienzo: m.canvas,
              x: (m.left ?? 0) - left,
              y: (m.top ?? 0) - top,
              // Qué pasa FUERA de la caja de la máscara: 0 oculta, 255 enseña.
              fuera: m.defaultColor ?? 0,
            }
          : undefined
      out.push({
        ...comun,
        lienzo: capa.canvas,
        ...colocar({ left, top, ancho, alto }, doc, formato),
        ...(mascara ? { mascara } : {}),
      })
    }
    return out
  }

  const nodos = convertir(psd.children ?? [])
  return { nodos, ancho: psd.width, alto: psd.height, descartadas, sinSoporte }
}

/**
 * El lienzo de una capa con su MÁSCARA ya aplicada.
 *
 * En Photoshop la máscara es un canal aparte que no se ve en los píxeles de la
 * capa: sin aplicarla, una capa enmascarada entra entera y el montaje no se
 * parece a lo que se veía. El gris de la máscara pasa a ser el alfa de la capa,
 * multiplicándose con el que ya tuviera.
 */
export function conMascara(nodo: NodoImportado): HTMLCanvasElement | undefined {
  const base = nodo.lienzo
  if (!base) return undefined
  if (!nodo.mascara) return base
  const { lienzo: mascara, x, y, fuera } = nodo.mascara
  const salida = document.createElement('canvas')
  salida.width = base.width
  salida.height = base.height
  const ctx = salida.getContext('2d')!
  ctx.drawImage(base, 0, 0)
  const pix = ctx.getImageData(0, 0, salida.width, salida.height)

  // La máscara, recolocada sobre el mismo lienzo: lo que quede fuera de su caja
  // toma el color de relleno que diga el PSD (casi siempre negro = oculto).
  const cajaM = document.createElement('canvas')
  cajaM.width = salida.width
  cajaM.height = salida.height
  const mc = cajaM.getContext('2d')!
  mc.fillStyle = `rgb(${fuera},${fuera},${fuera})`
  mc.fillRect(0, 0, cajaM.width, cajaM.height)
  mc.drawImage(mascara, x, y)
  const datosM = mc.getImageData(0, 0, cajaM.width, cajaM.height)

  for (let i = 0; i < pix.data.length; i += 4) {
    pix.data[i + 3] = Math.round((pix.data[i + 3] * datosM.data[i]) / 255)
  }
  ctx.putImageData(pix, 0, 0)
  return salida
}
