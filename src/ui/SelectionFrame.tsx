import { useEffect, useRef, useState } from 'react'
import { engineRef } from '../engine/VisualEngine'
import { seleccionMovible } from '../engine/canvasDrag'
import { useStore } from '../store/useStore'
import { findNode } from '../store/tree'
import { TRANSFORM_PARAM_MAP } from '../store/transform'
import type { LayerTransform } from '../store/tree'

/**
 * El marco de lo seleccionado, dibujado ENCIMA del lienzo.
 *
 * Va en SVG sobre el canvas y no dentro de PixiJS a propósito. Metido en el
 * árbol del motor tendría que excluirse a mano de cada export —y de las estelas,
 * y de las máscaras, y de las texturas de recorte—, y bastaría con olvidarse en
 * un sitio para que el marco acabara grabado dentro de un vídeo. Fuera del
 * render no puede pasar: el motor ni se entera de que existe.
 *
 * Sigue lo que se VE, no lo que dice el documento: la caja se mide sobre la
 * matriz con la que se pintó el último fotograma, así que un nodo cuya escala
 * cuelga del bombo tiene un marco que late con él. Las asas, en cambio,
 * escriben la BASE del canal, igual que el arrastre y que los deslizadores.
 */

type Quad = { id: string; points: { x: number; y: number }[] }

/** Qué está haciendo el asa que se está arrastrando. */
type Gesto = {
  canal: keyof LayerTransform
  /** Centro del nodo en pantalla, congelado al agarrar: es el pivote. */
  cx: number
  cy: number
  /** Valor del canal cuando empezó el gesto. */
  base: number
  /** Distancia (o proyección) inicial, contra la que se mide el factor. */
  ref: number
  /** Dirección del lado, para las asas que estiran por un eje. */
  dirX: number
  dirY: number
  /** Ángulo inicial del ratón alrededor del centro (solo al girar). */
  ang0: number
}

const centroDe = (p: { x: number; y: number }[]) => ({
  x: (p[0].x + p[1].x + p[2].x + p[3].x) / 4,
  y: (p[0].y + p[1].y + p[2].y + p[3].y) / 4,
})

const medio = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
})

const acotar = (v: number, canal: keyof LayerTransform) => {
  const def = TRANSFORM_PARAM_MAP[canal]
  return Math.max(def.min, Math.min(def.max, v))
}

/** Firma redondeada: solo se vuelve a pintar si la caja se ha movido de verdad. */
const firma = (quads: Quad[]) =>
  quads
    .map((q) => `${q.id}:${q.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}`)
    .join('|')

export function SelectionFrame() {
  const activo = useStore((s) => s.selectedLayerId)
  // Con la pluma en marcha, los puntos del trazado son lo que se toca: el marco
  // y sus asas solo estorbarían.
  const conPluma = useStore((s) => s.pathEditing !== null)
  const [quads, setQuads] = useState<Quad[]>([])
  const gesto = useRef<Gesto | null>(null)

  /*
    Se remide en cada fotograma y se compara la firma antes de tocar el estado.
    Sin esa comparación, React volvería a pintar el marco 60 veces por segundo
    aunque no se moviera nada; con ella, un montaje quieto no cuesta un render.
  */
  useEffect(() => {
    let vivo = true
    let anterior = ''
    const tick = () => {
      if (!vivo) return
      requestAnimationFrame(tick)
      const engine = engineRef.current
      if (!engine) return
      const nuevos = engine.selectionQuads(seleccionMovible())
      const f = firma(nuevos)
      if (f === anterior) return
      anterior = f
      setQuads(nuevos)
    }
    requestAnimationFrame(tick)
    return () => {
      vivo = false
    }
  }, [])

  const empezar = (
    e: React.PointerEvent<SVGElement>,
    canal: keyof LayerTransform,
    punto: { x: number; y: number },
    centro: { x: number; y: number },
  ) => {
    // Sin esto, el gesto llegaría también al lienzo y el asa MOVERÍA la capa
    // además de escalarla.
    e.stopPropagation()
    e.preventDefault()
    const nodo = activo ? findNode(useStore.getState().layers, activo) : null
    if (!nodo) return

    // El asa se agarra en coordenadas del hueco del lienzo, pero el ratón se
    // lee en coordenadas de la ventana: se guarda el desfase para poder
    // comparar manzanas con manzanas durante todo el gesto.
    const caja = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
    const cx = centro.x + caja.left
    const cy = centro.y + caja.top
    const px = punto.x + caja.left
    const py = punto.y + caja.top

    const dx = px - cx
    const dy = py - cy
    const largo = Math.hypot(dx, dy) || 1
    gesto.current = {
      canal,
      cx,
      cy,
      base: nodo.transform[canal].base,
      ref: largo,
      dirX: dx / largo,
      dirY: dy / largo,
      ang0: Math.atan2(dy, dx),
    }
    ;(e.currentTarget as SVGElement).setPointerCapture(e.pointerId)
  }

  const mover = (e: React.PointerEvent<SVGElement>) => {
    const g = gesto.current
    if (!g) return
    const dx = e.clientX - g.cx
    const dy = e.clientY - g.cy
    const set = useStore.getState().setTransformBase

    if (g.canal === 'rotation') {
      const grados = ((Math.atan2(dy, dx) - g.ang0) * 180) / Math.PI
      const bruto = g.base + grados
      // ⇧ engancha a pasos de 15°: los ángulos redondos a mano no salen.
      set('rotation', acotar(e.shiftKey ? Math.round(bruto / 15) * 15 : bruto, 'rotation'))
      return
    }

    /*
      Escalar mide la DISTANCIA al centro; estirar mide solo lo que avanza en la
      dirección de su lado. Es la diferencia entre tirar de una esquina —que
      agranda entero— y tirar de un lado, que solo ensancha por ahí.
    */
    const avance =
      g.canal === 'scale' ? Math.hypot(dx, dy) : dx * g.dirX + dy * g.dirY
    const factor = avance / g.ref
    // Cruzar el centro daría un factor negativo y la capa saldría del revés sin
    // que se pueda volver: el canal se planta en su mínimo.
    set(g.canal, acotar(g.base * Math.max(factor, 0), g.canal))
  }

  const soltar = (e: React.PointerEvent<SVGElement>) => {
    if (!gesto.current) return
    gesto.current = null
    const el = e.currentTarget as SVGElement
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  }

  if (quads.length === 0 || conPluma) return null
  const principal = quads.find((q) => q.id === activo)

  return (
    <svg className="selection-frame">
      {quads.map((q) => (
        <polygon
          key={q.id}
          className={`marco${q.id === activo ? ' activo' : ''}`}
          points={q.points.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      ))}

      {principal && <Asas quad={principal} empezar={empezar} mover={mover} soltar={soltar} />}
    </svg>
  )
}

/**
 * Las asas del nodo activo.
 *
 * Las esquinas escalan (uniforme) y los lados estiran por su eje, que es
 * exactamente el reparto que ya tienen los canales de Colocación: `scale`,
 * `stretchX` y `stretchY`. Girar no lleva asa propia — se hace por FUERA de las
 * esquinas, en una zona invisible que se dibuja ANTES para que, donde se solapan,
 * gane el asa de escalar.
 */
function Asas({
  quad,
  empezar,
  mover,
  soltar,
}: {
  quad: Quad
  empezar: (
    e: React.PointerEvent<SVGElement>,
    canal: keyof LayerTransform,
    punto: { x: number; y: number },
    centro: { x: number; y: number },
  ) => void
  mover: (e: React.PointerEvent<SVGElement>) => void
  soltar: (e: React.PointerEvent<SVGElement>) => void
}) {
  const [tl, tr, br, bl] = quad.points
  const centro = centroDe(quad.points)

  // Los lados, en semántica LOCAL del nodo: arriba y abajo estiran en Y,
  // izquierda y derecha en X. Así el reparto no depende de cómo esté girado.
  const lados: { p: { x: number; y: number }; canal: keyof LayerTransform }[] = [
    { p: medio(tl, tr), canal: 'stretchY' },
    { p: medio(tr, br), canal: 'stretchX' },
    { p: medio(br, bl), canal: 'stretchY' },
    { p: medio(bl, tl), canal: 'stretchX' },
  ]

  /** El punto de girar: la esquina, empujada 16 px hacia fuera del centro. */
  const fuera = (p: { x: number; y: number }) => {
    const dx = p.x - centro.x
    const dy = p.y - centro.y
    const d = Math.hypot(dx, dy) || 1
    return { x: p.x + (dx / d) * 16, y: p.y + (dy / d) * 16 }
  }

  /*
    La clave es el SITIO del asa (esquina 0, lado 2…), nunca sus coordenadas.
    Con una clave que dependa de la posición, mover el asa la destruye y la
    vuelve a crear — y con ella se va la captura del puntero, así que el gesto
    se cortaría en el primer píxel de arrastre.
  */
  const asa = (
    clave: string,
    p: { x: number; y: number },
    canal: keyof LayerTransform,
    clase: string,
    r: number,
  ) => (
    <circle
      key={clave}
      className={clase}
      cx={p.x}
      cy={p.y}
      r={r}
      onPointerDown={(e) => empezar(e, canal, p, centro)}
      onPointerMove={mover}
      onPointerUp={soltar}
      onPointerCancel={soltar}
    />
  )

  return (
    <>
      {[tl, tr, br, bl].map((p, i) => asa(`girar-${i}`, fuera(p), 'rotation', 'asa-girar', 11))}
      {lados.map(({ p, canal }, i) => asa(`lado-${i}`, p, canal, 'asa asa-lado', 5))}
      {[tl, tr, br, bl].map((p, i) => asa(`esquina-${i}`, p, 'scale', 'asa asa-esquina', 5))}
    </>
  )
}
