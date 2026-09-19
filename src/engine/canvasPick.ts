import { ancestorsOf, isGroup, type LayerNode } from '../store/tree'

/**
 * Qué capa hay bajo el cursor: seleccionar haciendo clic en el lienzo.
 *
 * Funciona como Figma (decidido por Hugo el 2026-09-18): un clic coge el nodo
 * del NIVEL en el que se está trabajando, y un grupo se coge entero; para
 * llegar a lo que tiene dentro hay que entrar con doble clic. Una vez dentro,
 * los clics cogen a sus hermanos directamente, y un clic fuera del grupo vuelve
 * a subir de nivel.
 *
 * Todo esto son cuentas sobre el árbol y sobre cuadriláteros de pantalla, sin
 * motor ni DOM: el motor solo presta la función que mide las cajas.
 */

export type Punto = { x: number; y: number }
export type Quad = { id: string; points: Punto[] }
/** Las cajas en pantalla de unos nodos (las mide el motor). */
export type Medir = (ids: string[]) => Quad[]

/**
 * ¿Cae el punto dentro del polígono?
 *
 * Por paridad de cruces y no por el signo de los lados, porque la caja de una
 * capa girada, estirada y dentro de un grupo girado sigue siendo un
 * paralelogramo, pero con escalas negativas puede venir recorrido al revés.
 */
export function dentro(p: Punto, poligono: readonly Punto[]): boolean {
  let dentro = false
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const a = poligono[i]
    const b = poligono[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      dentro = !dentro
    }
  }
  return dentro
}

/**
 * Lo que un clic puede coger.
 *
 * Una máscara no se dibuja —recorta a la de debajo—, así que no puede quedarse
 * los clics dirigidos a lo que se ve; y lo oculto no se ve.
 */
const elegible = (n: LayerNode) => n.visible && n.maskMode === null

/**
 * Lo que el motor tiene oculto por su cuenta aunque el documento diga que se
 * ve: hoy, lo que está fuera de su tramo en la canción.
 */
export type Oculto = (id: string) => boolean
const nadaOculto: Oculto = () => false

/** El primero (el de más arriba) de la lista cuya caja contiene el punto. */
function primeroEn(
  nodos: readonly LayerNode[],
  medir: Medir,
  p: Punto,
  oculto: Oculto,
): string | null {
  const ids = nodos.filter((n) => elegible(n) && !oculto(n.id)).map((n) => n.id)
  if (ids.length === 0) return null
  const cajas = new Map(medir(ids).map((q) => [q.id, q.points]))
  // El índice 0 del documento se dibuja arriba: es el primero que se toca.
  for (const id of ids) {
    const caja = cajas.get(id)
    if (caja && dentro(p, caja)) return id
  }
  return null
}

/**
 * El nodo que coge un clic simple.
 *
 * Se prueba primero entre los hermanos del nodo activo (el nivel en el que se
 * está) y, si ahí no hay nada, se sube un nivel cada vez hasta la raíz. Un
 * grupo oculto corta la subida por debajo: lo que tiene dentro no se ve.
 */
export function elegirEn(
  layers: readonly LayerNode[],
  activo: string | null,
  medir: Medir,
  p: Punto,
  oculto: Oculto = nadaOculto,
): string | null {
  const padres = activo ? ancestorsOf(layers as LayerNode[], activo) : []
  // Del nivel más hondo a la raíz.
  const niveles: (readonly LayerNode[])[] = [layers]
  for (const g of padres) {
    if (!g.visible || oculto(g.id)) break
    niveles.push(g.children)
  }
  for (let i = niveles.length - 1; i >= 0; i--) {
    const id = primeroEn(niveles[i], medir, p, oculto)
    if (id) return id
  }
  return null
}

/**
 * El nodo que coge un doble clic: entrar en el grupo activo.
 *
 * Solo si el activo es un grupo y el doble clic cae dentro de su caja; entonces
 * se coge el hijo que haya debajo. Devuelve `null` si no hay dónde entrar, y
 * quien llama decide qué hace el doble clic entonces.
 */
export function entrarEn(
  grupo: LayerNode | null,
  medir: Medir,
  p: Punto,
  oculto: Oculto = nadaOculto,
): string | null {
  if (!grupo || !isGroup(grupo) || !grupo.visible || oculto(grupo.id)) return null
  const caja = medir([grupo.id])[0]
  if (!caja || !dentro(p, caja.points)) return null
  return primeroEn(grupo.children, medir, p, oculto)
}
