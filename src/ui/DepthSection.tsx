import { useStore, type Layer } from '../store/useStore'
import { DEFAULT_DEPTH_ADJUST } from '../store/depthAdjust'
import { depthStatus, videoDepthStatus } from '../engine/depth'
import { NumberValue } from './NumberValue'

/**
 * Ajustes del MAPA de profundidad de la capa (punto 10 del plan: «depth map con
 * ajustes»).
 *
 * Solo aparece si algún efecto de la capa usa el mapa: sin eso no habría nada
 * que ajustar. Los tres mandos son del mapa, así que los comparten todos sus
 * efectos de profundidad — subir «Fondo» aleja a la vez la niebla, el recorte y
 * la luz, que es justo lo que se quiere al calibrar una foto.
 *
 * No son modulables a propósito: esto es calibrar el material, no tocar en
 * directo. Lo que baila con la música son los mandos de cada efecto.
 */
export function DepthSection({ node }: { node: Layer }) {
  const setDepthAdjust = useStore((s) => s.setDepthAdjust)
  const a = node.depth ?? DEFAULT_DEPTH_ADJUST
  const puesto = node.depth !== null
  const estado =
    node.mediaType === 'image' && node.imageUrl
      ? depthStatus(node.imageUrl)
      : node.mediaType === 'video'
        ? videoDepthStatus(node.id)
        : null

  return (
    <section className="group">
      <h2>Profundidad</h2>

      <p className="hint no-margin">
        Estira el trozo del mapa que interesa, como los niveles de una foto, y «Pegar a la imagen»
        afina sus bordes con los de la foto (el pelo o una silueta contra el cielo). Lo ven todos
        los efectos de profundidad de esta capa. Para verlo mientras lo ajustas, añade el efecto
        «Ver la profundidad».
      </p>

      <div className="slider-row span-row">
        <span>Fondo</span>
        <NumberValue
          value={a.far}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => setDepthAdjust(node.id, { far: v })}
        />
      </div>

      <div className="slider-row span-row">
        <span>Primer plano</span>
        <NumberValue
          value={a.near}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => setDepthAdjust(node.id, { near: v })}
        />
      </div>

      <div className="slider-row span-row">
        <span>Pegar a la imagen</span>
        <NumberValue
          value={a.edge}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => setDepthAdjust(node.id, { edge: v })}
        />
      </div>

      <label className="check-row">
        <input
          type="checkbox"
          checked={a.invert}
          onChange={(e) => setDepthAdjust(node.id, { invert: e.target.checked })}
        />
        <span>Invertir (lo cercano pasa a ser el fondo)</span>
      </label>

      {puesto && (
        <button className="mini-btn" onClick={() => setDepthAdjust(node.id, null)}>
          Dejar el mapa como sale
        </button>
      )}

      {estado === 'error' && (
        <p className="hint no-margin warn-hint">No se pudo calcular el mapa de esta capa.</p>
      )}
    </section>
  )
}
