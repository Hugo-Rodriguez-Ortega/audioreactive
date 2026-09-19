import { parsePathD, simplificar, type Punto, type SubTrazado } from './svgPath'

/**
 * Importar un SVG como capas de TRAZADO (nota de Hugo, 2026-09-19).
 *
 * Un logo, un dibujo de Illustrator o cualquier vector se convierte en trazados
 * del proyecto, y desde ahí se comporta como uno dibujado con la pluma: el
 * recorte «Inicio / Fin / Desplazamiento» lo dibuja al ritmo de la música, el
 * grosor late con el bombo y los efectos se le aplican igual.
 *
 * Cada subtrazado del SVG es una capa (aquí un trazado es UNA lista de puntos),
 * y quien llama los agrupa. Lo que sale está en las unidades del documento —
 * centésimas del lado corto de la mesa, con el centro de la capa en el origen—,
 * así que un SVG cuadrado de cualquier tamaño entra igual de grande.
 */

/** Lo que se le puede pedir a un SVG antes de que sea inmanejable. */
export const MAX_TRAZADOS = 40
/** Puntos por trazado: más que esto no se puede editar a mano ni hace falta. */
export const MAX_PUNTOS = 160
/** Cuánto ocupa el SVG importado, en unidades del documento (el lado largo). */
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

/** El atributo `transform`, con las operaciones en el orden en que se escriben. */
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
        // Con centro: se lleva al origen, se gira y se devuelve.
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

/** La `d` equivalente de las formas que no son `<path>`. */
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
      // Dos medias vueltas: un arco de 360° no se puede escribir de una vez.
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
  /** Un trazado por capa, ya en unidades del documento y centrados en el conjunto. */
  paths: SubTrazado[]
  /** Cuántos se han dejado fuera por pasar de `MAX_TRAZADOS`. */
  descartados: number
}

/**
 * De un SVG a trazados del documento.
 *
 * Hace falta un `DOMParser`, así que esto solo corre en el navegador; las
 * piezas que se pueden probar sin él (`parsePathD`, `simplificar`,
 * `parseTransform`, `primitivaAD`) están aparte y sí tienen tests.
 */
export function svgATrazados(texto: string): SvgImportado {
  const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new Error('El SVG no se entiende')
  const raiz = doc.documentElement
  if (!raiz || raiz.tagName.toLowerCase() !== 'svg') throw new Error('El fichero no es un SVG')

  const crudos: SubTrazado[] = []
  const recorrer = (el: Element, heredada: Matriz) => {
    if (crudos.length >= MAX_TRAZADOS * 4) return
    const tag = el.tagName.toLowerCase()
    // Nada que dibujar: definiciones, máscaras, degradados, texto (sin fuentes
    // no se puede convertir a curvas) y lo que esté oculto.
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

  if (crudos.length === 0) throw new Error('El SVG no tiene trazados que importar')

  // Lo más largo primero: si hay que recortar, se quedan las formas grandes y
  // se caen los detalles, que es lo que menos se echa en falta.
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

  // Encuadre común: el conjunto entero se escala y se centra a la vez, para que
  // las piezas no pierdan su sitio unas respecto a otras.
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
  // La tolerancia de simplificar, en unidades del SVG: media unidad del
  // documento, o sea medio por ciento del lado corto de la mesa.
  const tolerancia = 0.5 / escala

  const paths = elegidos.map((s) => {
    let puntos = simplificar(s.points, tolerancia)
    // Si aun así se pasa, se quitan los intermedios con tolerancia mayor hasta
    // que quepa: más vale una forma algo más basta que una capa inmanejable.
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
