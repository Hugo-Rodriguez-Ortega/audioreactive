import { t } from '../i18n'
import { parsePathD, simplificar, type Punto, type SubTrazado } from './svgPath'

/**
 * Importing an SVG as PATH layers (Hugo's note, 2026-09-19).
 *
 * A logo, an Illustrator drawing or any vector becomes paths in the project,
 * and from there it behaves like one drawn with the pen: the «Inicio / Fin /
 * Desplazamiento» trimming draws it in time with the music, the stroke width
 * pulses with the kick and the effects apply to it just the same.
 *
 * Each SVG subpath is one layer (a path here is ONE list of points), and the
 * caller groups them. What comes out is in document units — hundredths of the
 * stage's short side, with the layer's centre at the origin — so a square SVG of
 * any size comes in the same size.
 */

/** What can be asked of an SVG before it becomes unmanageable. */
export const MAX_TRAZADOS = 40
/** Points per path: more than this cannot be edited by hand and is not needed. */
export const MAX_PUNTOS = 160
/** How much room the imported SVG takes, in document units (the long side). */
const TAMANO = 70

type Matriz = [number, number, number, number, number, number]

const IDENTIDAD: Matriz = [1, 0, 0, 1, 0, 0]

function multiplicar(m: Matriz, n: Matriz): Matriz {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

const aplicar = (m: Matriz, p: Punto): Punto => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
})

/** The `transform` attribute, with the operations in the order they are written. */
export function parseTransform(texto: string | null): Matriz {
  if (!texto) return IDENTIDAD
  let out = IDENTIDAD
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(texto))) {
    const n = (m[2].match(/-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) ?? []).map(Number)
    let paso: Matriz = IDENTIDAD
    switch (m[1]) {
      case 'matrix':
        if (n.length >= 6) paso = [n[0], n[1], n[2], n[3], n[4], n[5]]
        break
      case 'translate':
        paso = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
        break
      case 'scale':
        paso = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
        break
      case 'rotate': {
        const rad = ((n[0] ?? 0) * Math.PI) / 180
        const giro: Matriz = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0]
        // With a centre: move to the origin, rotate, move back.
        paso =
          n.length >= 3
            ? multiplicar(multiplicar([1, 0, 0, 1, n[1], n[2]], giro), [1, 0, 0, 1, -n[1], -n[2]])
            : giro
        break
      }
      case 'skewX':
        paso = [1, 0, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 1, 0, 0]
        break
      case 'skewY':
        paso = [1, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]
        break
    }
    out = multiplicar(out, paso)
  }
  return out
}

/** The equivalent `d` for the shapes that are not `<path>`. */
export function primitivaAD(tag: string, attr: (n: string) => string | null): string | null {
  const num = (n: string, si = 0) => {
    const v = parseFloat(attr(n) ?? '')
    return Number.isFinite(v) ? v : si
  }
  switch (tag) {
    case 'rect': {
      const x = num('x')
      const y = num('y')
      const w = num('width')
      const h = num('height')
      if (w <= 0 || h <= 0) return null
      const rx = Math.min(num('rx', num('ry')), w / 2)
      const ry = Math.min(num('ry', num('rx')), h / 2)
      if (rx <= 0 || ry <= 0) return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`
      return [
        `M ${x + rx} ${y}`,
        `H ${x + w - rx}`,
        `A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry}`,
        `V ${y + h - ry}`,
        `A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}`,
        `H ${x + rx}`,
        `A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry}`,
        `V ${y + ry}`,
        `A ${rx} ${ry} 0 0 1 ${x + rx} ${y}`,
        'Z',
      ].join(' ')
    }
    case 'circle':
    case 'ellipse': {
      const cx = num('cx')
      const cy = num('cy')
      const rx = tag === 'circle' ? num('r') : num('rx')
      const ry = tag === 'circle' ? num('r') : num('ry')
      if (rx <= 0 || ry <= 0) return null
      // Two half turns: a 360° arc cannot be written in one go.
      return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`
    }
    case 'line':
      return `M ${num('x1')} ${num('y1')} L ${num('x2')} ${num('y2')}`
    case 'polyline':
    case 'polygon': {
      const pts = (attr('points') ?? '').trim()
      if (!pts) return null
      const n = pts.match(/-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) ?? []
      if (n.length < 4) return null
      const d = [`M ${n[0]} ${n[1]}`]
      for (let i = 2; i + 1 < n.length; i += 2) d.push(`L ${n[i]} ${n[i + 1]}`)
      if (tag === 'polygon') d.push('Z')
      return d.join(' ')
    }
    default:
      return null
  }
}

export interface SvgImportado {
  /** One path per layer, already in document units and centred on the whole. */
  paths: SubTrazado[]
  /** How many were left out for going over `MAX_TRAZADOS`. */
  descartados: number
}

/**
 * From an SVG to document paths.
 *
 * It needs a `DOMParser`, so this only runs in the browser; the pieces that can
 * be tested without one (`parsePathD`, `simplificar`, `parseTransform`,
 * `primitivaAD`) live apart and do have tests.
 */
export function svgATrazados(texto: string): SvgImportado {
  const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new Error(t('El SVG no se entiende'))
  const raiz = doc.documentElement
  if (!raiz || raiz.tagName.toLowerCase() !== 'svg') throw new Error(t('El fichero no es un SVG'))

  const crudos: SubTrazado[] = []
  const recorrer = (el: Element, heredada: Matriz) => {
    if (crudos.length >= MAX_TRAZADOS * 4) return
    const tag = el.tagName.toLowerCase()
    // Nothing to draw: definitions, masks, gradients, text (with no fonts it
    // cannot be converted to curves) and anything hidden.
    if (['defs', 'clippath', 'mask', 'symbol', 'marker', 'text', 'style'].includes(tag)) return
    if (el.getAttribute('display') === 'none') return
    const m = multiplicar(heredada, parseTransform(el.getAttribute('transform')))
    const d = tag === 'path' ? el.getAttribute('d') : primitivaAD(tag, (n) => el.getAttribute(n))
    if (d) {
      for (const sub of parsePathD(d)) {
        crudos.push({ points: sub.points.map((p) => aplicar(m, p)), closed: sub.closed })
      }
    }
    for (const hijo of Array.from(el.children)) recorrer(hijo, m)
  }
  recorrer(raiz, IDENTIDAD)

  if (crudos.length === 0) throw new Error(t('El SVG no tiene trazados que importar'))

  // The longest first: if something has to be cut, the big shapes stay and the
  // details fall away, which is what is missed least.
  const largo = (s: SubTrazado) => {
    let l = 0
    for (let i = 1; i < s.points.length; i++) {
      l += Math.hypot(s.points[i].x - s.points[i - 1].x, s.points[i].y - s.points[i - 1].y)
    }
    return l
  }
  const ordenados = crudos.slice().sort((a, b) => largo(b) - largo(a))
  const elegidos = ordenados.slice(0, MAX_TRAZADOS)
  const descartados = ordenados.length - elegidos.length

  // A shared framing: the whole set is scaled and centred together, so the
  // pieces do not lose their positions relative to each other.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const s of elegidos) {
    for (const p of s.points) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
  }
  const escala = TAMANO / Math.max(1e-6, Math.max(maxX - minX, maxY - minY))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  // The simplification tolerance, in SVG units: half a document unit, that is,
  // half a percent of the stage's short side.
  const tolerancia = 0.5 / escala

  const paths = elegidos.map((s) => {
    let puntos = simplificar(s.points, tolerancia)
    // If it still goes over, the intermediate points are dropped with a larger
    // tolerance until it fits: better a slightly coarser shape than an
    // unmanageable layer.
    let t = tolerancia
    while (puntos.length > MAX_PUNTOS) {
      t *= 2
      puntos = simplificar(s.points, t)
    }
    return {
      points: puntos.map((p) => ({
        x: +((p.x - cx) * escala).toFixed(3),
        y: +((p.y - cy) * escala).toFixed(3),
      })),
      closed: s.closed,
    }
  })
  return { paths, descartados }
}
