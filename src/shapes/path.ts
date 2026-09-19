import type { PathPoint } from '../store/tree'

/**
 * La geometría de un TRAZADO (capa de forma `path`, 2026-09-19): de los puntos
 * que se han marcado con la pluma a la línea que se dibuja.
 *
 * Todo es puro y en las unidades del documento (% del lado corto de la mesa,
 * con el centro de la capa en el origen): se prueba sin PixiJS.
 */

/** Tramos por segmento al suavizar: de sobra para que no se vean las rectas. */
const PASOS = 16

/** Un punto de Catmull-Rom entre `b` y `c`, con `a` y `d` como vecinos. */
function catmull(a: PathPoint, b: PathPoint, c: PathPoint, d: PathPoint, u: number): PathPoint {
  const u2 = u * u
  const u3 = u2 * u
  const f = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  return { x: f(a.x, b.x, c.x, d.x), y: f(a.y, b.y, c.y, d.y) }
}

/**
 * La línea muestreada. Con `suavizado` 0 son las rectas entre los puntos; con 1,
 * una curva de Catmull-Rom que pasa POR los puntos (lo que se marca es por
 * donde va la línea, que es lo que se espera sin tener que manejar tiradores).
 * En medio, una mezcla de las dos.
 */
export function samplePath(puntos: readonly PathPoint[], cerrado: boolean, suavizado: number): PathPoint[] {
  const n = puntos.length
  if (n < 2) return puntos.map((p) => ({ ...p }))
  const s = Math.max(0, Math.min(1, suavizado))
  const at = (i: number) =>
    cerrado ? puntos[((i % n) + n) % n] : puntos[Math.max(0, Math.min(n - 1, i))]
  const segmentos = cerrado ? n : n - 1
  const out: PathPoint[] = []
  for (let i = 0; i < segmentos; i++) {
    const b = at(i)
    const c = at(i + 1)
    const pasos = s > 0 ? PASOS : 1
    for (let k = 0; k < pasos; k++) {
      const u = k / pasos
      const recto = { x: b.x + (c.x - b.x) * u, y: b.y + (c.y - b.y) * u }
      if (s === 0) {
        out.push(recto)
        continue
      }
      const curvo = catmull(at(i - 1), b, c, at(i + 2), u)
      out.push({ x: recto.x + (curvo.x - recto.x) * s, y: recto.y + (curvo.y - recto.y) * s })
    }
  }
  // El final: el último punto, o el primero otra vez si está cerrado.
  out.push({ ...at(cerrado ? n : n - 1) })
  return out
}

/** Longitudes acumuladas a lo largo de una línea muestreada. */
function acumuladas(linea: readonly PathPoint[]): number[] {
  const l = [0]
  for (let i = 1; i < linea.length; i++) {
    l.push(l[i - 1] + Math.hypot(linea[i].x - linea[i - 1].x, linea[i].y - linea[i - 1].y))
  }
  return l
}

/** El trozo de la línea entre las fracciones `a` y `b` (0..1) de su longitud. */
function tramo(linea: readonly PathPoint[], largos: number[], a: number, b: number): PathPoint[] {
  const total = largos[largos.length - 1]
  const la = a * total
  const lb = b * total
  const punto = (l: number): PathPoint => {
    let i = 1
    while (i < largos.length - 1 && largos[i] < l) i++
    const tramoLargo = largos[i] - largos[i - 1]
    const u = tramoLargo > 0 ? (l - largos[i - 1]) / tramoLargo : 0
    return {
      x: linea[i - 1].x + (linea[i].x - linea[i - 1].x) * u,
      y: linea[i - 1].y + (linea[i].y - linea[i - 1].y) * u,
    }
  }
  const out = [punto(la)]
  for (let i = 0; i < linea.length; i++) if (largos[i] > la && largos[i] < lb) out.push(linea[i])
  out.push(punto(lb))
  return out
}

/**
 * Lo que se ve del CONTORNO con el recorte y el desplazamiento aplicados (el
 * «trim paths» de After Effects). Devuelve una o dos polilíneas: en un trazado
 * cerrado, la ventana puede dar la vuelta por el punto de partida.
 *
 * `inicio`, `fin` y `desplazamiento` van en % (0..100). Con el desplazamiento
 * modulado por el sonido, la línea corre por el trazado al ritmo.
 */
export function trimPath(
  linea: readonly PathPoint[],
  cerrado: boolean,
  inicio: number,
  fin: number,
  desplazamiento: number,
): PathPoint[][] {
  if (linea.length < 2) return []
  const largos = acumuladas(linea)
  if (!(largos[largos.length - 1] > 0)) return []
  let a = Math.min(inicio, fin) / 100
  let b = Math.max(inicio, fin) / 100
  if (b - a <= 0) return []
  const d = desplazamiento / 100
  if (!cerrado) {
    // Abierto: la ventana se mueve pero no da la vuelta; lo que se sale, no se ve.
    a = Math.max(0, Math.min(1, a + d))
    b = Math.max(0, Math.min(1, b + d))
    return b - a > 1e-6 ? [tramo(linea, largos, a, b)] : []
  }
  if (b - a >= 1) return [linea.map((p) => ({ ...p }))]
  a = (((a + d) % 1) + 1) % 1
  b = a + (Math.max(inicio, fin) - Math.min(inicio, fin)) / 100
  if (b <= 1) return [tramo(linea, largos, a, b)]
  return [tramo(linea, largos, a, 1), tramo(linea, largos, 0, b - 1)]
}
