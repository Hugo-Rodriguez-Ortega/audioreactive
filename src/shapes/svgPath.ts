/**
 * De la `d` de un `<path>` de SVG a POLILÍNEAS (2026-09-19).
 *
 * Las capas de trazado de aquí guardan una lista de puntos por los que pasa la
 * línea, no tiradores de Bézier (ver `shapes/path.ts`): importar un SVG es, por
 * tanto, muestrear sus curvas y quedarse con los puntos justos. «Los justos» lo
 * decide una simplificación por distancia (Douglas-Peucker): en una recta larga
 * sobran todos los intermedios y en una curva cerrada hacen falta varios.
 *
 * Todo puro y en las unidades del propio SVG; quien llama se encarga de
 * colocarlo en la mesa. Así se puede probar sin navegador.
 */

export interface Punto {
  x: number
  y: number
}

export interface SubTrazado {
  points: Punto[]
  closed: boolean
}

/** Cuántos trozos por curva antes de simplificar. */
const MUESTRAS = 24

/** Los números de la `d`, admitiendo «1-2», «.5.5» y notación científica. */
function numeros(texto: string): number[] {
  const out: number[] = []
  const re = /-?\d*\.?\d+(?:[eE][-+]?\d+)?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(texto))) out.push(parseFloat(m[0]))
  return out
}

function cubica(p0: Punto, p1: Punto, p2: Punto, p3: Punto, t: number): Punto {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  }
}

/**
 * Un arco elíptico (`A`) pasado a curvas cúbicas.
 *
 * Es la conversión estándar de la especificación de SVG: de los extremos y los
 * radios se saca el centro y los ángulos, y cada tramo de 90° o menos se
 * aproxima con una cúbica. Sin esto, cualquier logo con esquinas redondeadas
 * entraría con las esquinas cortadas en recto.
 */
function arcoACubicas(desde: Punto, rx: number, ry: number, giro: number, grande: boolean, barrido: boolean, hasta: Punto): Punto[][] {
  if (rx === 0 || ry === 0) return [[desde, desde, hasta, hasta]]
  const rad = (giro * Math.PI) / 180
  const cos = Math.cos(rad)
  const sen = Math.sin(rad)
  const dx = (desde.x - hasta.x) / 2
  const dy = (desde.y - hasta.y) / 2
  const x1 = cos * dx + sen * dy
  const y1 = -sen * dx + cos * dy
  let ax = Math.abs(rx)
  let ay = Math.abs(ry)
  // Radios demasiado pequeños para llegar: se agrandan lo justo (lo dice la
  // especificación, y si no la raíz de abajo sale negativa).
  const sobra = (x1 * x1) / (ax * ax) + (y1 * y1) / (ay * ay)
  if (sobra > 1) {
    const k = Math.sqrt(sobra)
    ax *= k
    ay *= k
  }
  const den = ax * ax * y1 * y1 + ay * ay * x1 * x1
  const num = ax * ax * ay * ay - den
  const coef = (grande === barrido ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cx1 = (coef * ax * y1) / ay
  const cy1 = (-coef * ay * x1) / ax
  const cx = cos * cx1 - sen * cy1 + (desde.x + hasta.x) / 2
  const cy = sen * cx1 + cos * cy1 + (desde.y + hasta.y) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const punto = ux * vx + uy * vy
    const modulos = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    const signo = ux * vy - uy * vx < 0 ? -1 : 1
    return signo * Math.acos(Math.max(-1, Math.min(1, punto / modulos)))
  }
  const theta = ang(1, 0, (x1 - cx1) / ax, (y1 - cy1) / ay)
  let delta = ang((x1 - cx1) / ax, (y1 - cy1) / ay, (-x1 - cx1) / ax, (-y1 - cy1) / ay)
  if (!barrido && delta > 0) delta -= 2 * Math.PI
  if (barrido && delta < 0) delta += 2 * Math.PI

  const tramos = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)))
  const paso = delta / tramos
  const k = (4 / 3) * Math.tan(paso / 4)
  const punto = (a: number): Punto => ({
    x: cx + cos * ax * Math.cos(a) - sen * ay * Math.sin(a),
    y: cy + sen * ax * Math.cos(a) + cos * ay * Math.sin(a),
  })
  const derivada = (a: number): Punto => ({
    x: -cos * ax * Math.sin(a) - sen * ay * Math.cos(a),
    y: -sen * ax * Math.sin(a) + cos * ay * Math.cos(a),
  })
  const out: Punto[][] = []
  for (let i = 0; i < tramos; i++) {
    const a0 = theta + i * paso
    const a1 = a0 + paso
    const p0 = punto(a0)
    const p3 = punto(a1)
    const d0 = derivada(a0)
    const d3 = derivada(a1)
    out.push([
      p0,
      { x: p0.x + k * d0.x, y: p0.y + k * d0.y },
      { x: p3.x - k * d3.x, y: p3.y - k * d3.y },
      p3,
    ])
  }
  return out
}

/**
 * Los subtrazados de una `d`, ya muestreados.
 *
 * Admite los comandos de verdad (`M L H V C S Q T A Z`, en mayúscula absoluta y
 * minúscula relativa) con repetición implícita de parámetros, que es como los
 * escriben Illustrator y Figma.
 */
export function parsePathD(d: string): SubTrazado[] {
  const trozos = d.match(/[MmLlHhVvCcSsQqTtAaZz][^MmLlHhVvCcSsQqTtAaZz]*/g) ?? []
  const out: SubTrazado[] = []
  let actual: Punto[] = []
  let cerrado = false
  let pos: Punto = { x: 0, y: 0 }
  let inicio: Punto = { x: 0, y: 0 }
  // El último control, para las versiones «suaves» (`S` y `T`), que lo reflejan.
  let ctrlC: Punto | null = null
  let ctrlQ: Punto | null = null
  const espejoDe = (c: Punto | null): Punto => (c ? { x: 2 * pos.x - c.x, y: 2 * pos.y - c.y } : { ...pos })

  const cerrar = () => {
    if (actual.length >= 2) out.push({ points: actual, closed: cerrado })
    actual = []
    cerrado = false
  }
  const meter = (p: Punto) => {
    const ultimo = actual[actual.length - 1]
    if (!ultimo || Math.abs(ultimo.x - p.x) > 1e-9 || Math.abs(ultimo.y - p.y) > 1e-9) actual.push(p)
  }
  const curva = (p1: Punto, p2: Punto, p3: Punto) => {
    for (let i = 1; i <= MUESTRAS; i++) meter(cubica(pos, p1, p2, p3, i / MUESTRAS))
    ctrlC = p2
    ctrlQ = null
    pos = p3
  }

  for (const trozo of trozos) {
    const cmd = trozo[0]
    const rel = cmd === cmd.toLowerCase()
    const n = numeros(trozo.slice(1))
    const px = (v: number) => (rel ? pos.x + v : v)
    const py = (v: number) => (rel ? pos.y + v : v)

    switch (cmd.toUpperCase()) {
      case 'M': {
        for (let i = 0; i + 1 < n.length; i += 2) {
          const p = { x: px(n[i]), y: py(n[i + 1]) }
          if (i === 0) {
            cerrar()
            inicio = p
            actual = [p]
          } else {
            meter(p)
          }
          pos = p
        }
        ctrlC = ctrlQ = null
        break
      }
      case 'L': {
        for (let i = 0; i + 1 < n.length; i += 2) {
          pos = { x: px(n[i]), y: py(n[i + 1]) }
          meter(pos)
        }
        ctrlC = ctrlQ = null
        break
      }
      case 'H': {
        for (const v of n) {
          pos = { x: rel ? pos.x + v : v, y: pos.y }
          meter(pos)
        }
        ctrlC = ctrlQ = null
        break
      }
      case 'V': {
        for (const v of n) {
          pos = { x: pos.x, y: rel ? pos.y + v : v }
          meter(pos)
        }
        ctrlC = ctrlQ = null
        break
      }
      case 'C': {
        for (let i = 0; i + 5 < n.length; i += 6) {
          curva(
            { x: px(n[i]), y: py(n[i + 1]) },
            { x: px(n[i + 2]), y: py(n[i + 3]) },
            { x: px(n[i + 4]), y: py(n[i + 5]) },
          )
        }
        break
      }
      case 'S': {
        for (let i = 0; i + 3 < n.length; i += 4) {
          const espejo = espejoDe(ctrlC)
          curva(espejo, { x: px(n[i]), y: py(n[i + 1]) }, { x: px(n[i + 2]), y: py(n[i + 3]) })
        }
        break
      }
      case 'Q': {
        for (let i = 0; i + 3 < n.length; i += 4) {
          const q = { x: px(n[i]), y: py(n[i + 1]) }
          const fin = { x: px(n[i + 2]), y: py(n[i + 3]) }
          // Una cuadrática es una cúbica con los controles a dos tercios.
          const c1 = { x: pos.x + (2 / 3) * (q.x - pos.x), y: pos.y + (2 / 3) * (q.y - pos.y) }
          const c2 = { x: fin.x + (2 / 3) * (q.x - fin.x), y: fin.y + (2 / 3) * (q.y - fin.y) }
          curva(c1, c2, fin)
          ctrlQ = q
        }
        break
      }
      case 'T': {
        for (let i = 0; i + 1 < n.length; i += 2) {
          const q: Punto = espejoDe(ctrlQ)
          const fin = { x: px(n[i]), y: py(n[i + 1]) }
          const c1 = { x: pos.x + (2 / 3) * (q.x - pos.x), y: pos.y + (2 / 3) * (q.y - pos.y) }
          const c2 = { x: fin.x + (2 / 3) * (q.x - fin.x), y: fin.y + (2 / 3) * (q.y - fin.y) }
          curva(c1, c2, fin)
          ctrlQ = q
        }
        break
      }
      case 'A': {
        for (let i = 0; i + 6 < n.length; i += 7) {
          const fin = { x: px(n[i + 5]), y: py(n[i + 6]) }
          for (const [p0, p1, p2, p3] of arcoACubicas(pos, n[i], n[i + 1], n[i + 2], n[i + 3] !== 0, n[i + 4] !== 0, fin)) {
            for (let k = 1; k <= MUESTRAS; k++) meter(cubica(p0, p1, p2, p3, k / MUESTRAS))
          }
          pos = fin
        }
        ctrlC = ctrlQ = null
        break
      }
      case 'Z': {
        cerrado = true
        pos = { ...inicio }
        cerrar()
        // Tras cerrar, un trazado nuevo empieza donde acabó el anterior.
        actual = [{ ...inicio }]
        ctrlC = ctrlQ = null
        break
      }
    }
  }
  cerrar()
  // El punto suelto que deja un `Z` al final no es un trazado.
  return out.filter((s) => s.points.length >= 2)
}

/**
 * Quita los puntos que no cambian la forma (Douglas-Peucker).
 *
 * Muestrear una curva da 24 puntos por tramo, y con eso un logo entraría con
 * miles: imposible de editar a mano y caro de dibujar. Con una tolerancia en
 * las unidades del SVG, una recta larga se queda en sus dos extremos y una
 * curva conserva los que de verdad la describen.
 */
export function simplificar(puntos: readonly Punto[], tolerancia: number): Punto[] {
  if (puntos.length < 3 || tolerancia <= 0) return puntos.map((p) => ({ ...p }))
  const mantener = new Array(puntos.length).fill(false)
  mantener[0] = true
  mantener[puntos.length - 1] = true
  const pila: [number, number][] = [[0, puntos.length - 1]]
  while (pila.length) {
    const [a, b] = pila.pop()!
    if (b - a < 2) continue
    const p = puntos[a]
    const q = puntos[b]
    const dx = q.x - p.x
    const dy = q.y - p.y
    const largo = Math.hypot(dx, dy)
    let peor = -1
    let peorDist = 0
    for (let i = a + 1; i < b; i++) {
      const r = puntos[i]
      const dist =
        largo < 1e-9
          ? Math.hypot(r.x - p.x, r.y - p.y)
          : Math.abs(dy * r.x - dx * r.y + q.x * p.y - q.y * p.x) / largo
      if (dist > peorDist) {
        peorDist = dist
        peor = i
      }
    }
    if (peorDist > tolerancia && peor > 0) {
      mantener[peor] = true
      pila.push([a, peor], [peor, b])
    }
  }
  return puntos.filter((_, i) => mantener[i]).map((p) => ({ ...p }))
}
