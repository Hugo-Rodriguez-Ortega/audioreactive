/**
 * Ajustes del MAPA de profundidad de una capa (punto 10 del plan: «depth map
 * con ajustes»).
 *
 * El modelo devuelve una profundidad relativa y normalizada por imagen, y eso
 * casi nunca coincide con lo que interesa de una foto concreta: en un retrato
 * todo lo importante vive en la última cuarta parte del mapa, y en un paisaje
 * al revés. Estos tres ajustes estiran esa parte —como los niveles de una
 * imagen— antes de que la lean los efectos, así que valen para todos a la vez.
 *
 * `far` y `near` son los dos extremos: lo que esté en `far` o más allá pasa a
 * ser 0 (fondo del todo) y lo que esté en `near` o más acá, 1. Invertidos
 * (`far` > `near`) dan la vuelta al mapa igual que `invert`, y se deja hacer:
 * es una forma legítima de escribirlo y el reparto sigue siendo continuo.
 */

export interface DepthAdjust {
  far: number
  near: number
  invert: boolean
  /**
   * Cuánto se pegan los bordes del mapa a los de la imagen (0 = el mapa tal
   * como sale del modelo).
   *
   * El modelo trabaja siempre a 518 px de lado largo y el mapa se estira
   * después, así que en el pelo, las ramas o una silueta contra el cielo los
   * bordes del mapa van medio píxel por detrás de los de la foto. Esto lo
   * arregla mezclando cada punto del mapa con los vecinos QUE SE LE PARECEN EN
   * COLOR: donde la imagen cambia de golpe, el mapa cambia con ella. Cuesta
   * ocho lecturas más por píxel, y por eso se paga solo cuando se sube.
   */
  edge: number
}

export const DEFAULT_DEPTH_ADJUST: DepthAdjust = { far: 0, near: 1, invert: false, edge: 0 }

/** Si es el ajuste de siempre, no hace falta guardarlo en el documento. */
export function isDefaultDepthAdjust(a: DepthAdjust): boolean {
  return a.far === 0 && a.near === 1 && !a.invert && !a.edge
}

/** Completa un ajuste venga como venga (documento de otra máquina, o viejo). */
export function normalizeDepthAdjust(raw: unknown): DepthAdjust | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Partial<DepthAdjust>
  const num = (v: unknown, si: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v as number)) : si)
  const ajuste: DepthAdjust = {
    far: num(o.far, 0),
    near: num(o.near, 1),
    invert: o.invert === true,
    edge: num(o.edge, 0),
  }
  return isDefaultDepthAdjust(ajuste) ? null : ajuste
}

/**
 * Aplica el ajuste a una profundidad de 0 a 1.
 *
 * Es la misma cuenta que hace el shader (`prof()` en `effects/defs/depth.ts`):
 * vive aquí para poder probarla sin GPU y para que se lea una sola vez.
 */
export function remapDepth(d: number, a: DepthAdjust | null): number {
  if (!a) return d
  const rango = a.near - a.far
  // Con los dos extremos pegados no hay reparto posible: se corta en seco.
  const t = Math.abs(rango) < 1e-4 ? (d >= a.far ? 1 : 0) : (d - a.far) / rango
  const k = Math.max(0, Math.min(1, t))
  return a.invert ? 1 - k : k
}
