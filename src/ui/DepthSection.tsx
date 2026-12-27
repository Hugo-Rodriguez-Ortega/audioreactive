import { t } from '../i18n'
import { useStore, type Layer } from '../store/useStore'
import { DEFAULT_DEPTH_ADJUST } from '../store/depthAdjust'
import { depthStatus, videoDepthStatus } from '../engine/depth'
import { NumberValue } from './NumberValue'

/**
 * Adjustments to the layer's depth MAP (item 10 of the plan: «depth map with
 * adjustments»).
 *
 * It only shows up if some effect on the layer uses the map: without that there
 * would be nothing to adjust. The three controls belong to the map, so all of
 * its depth effects share them — raising «Fondo» pushes back the fog, the
 * cutoff and the light at once, which is exactly what you want when calibrating
 * a photo.
 *
 * They are not modulatable on purpose: this is calibrating the material, not
 * performing live. What dances with the music are each effect's own controls.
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
      <h2>{t('Profundidad')}</h2>

      <p className="hint no-margin">
        {t('Estira el trozo del mapa que interesa, como los niveles de una foto, y «Pegar a la imagen» afina sus bordes con los de la foto (el pelo o una silueta contra el cielo). Lo ven todos los efectos de profundidad de esta capa. Para verlo mientras lo ajustas, añade el efecto «Ver la profundidad».')}
      </p>

      <div className="slider-row span-row">
        <span>{t('Fondo')}</span>
        <NumberValue
          value={a.far}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => setDepthAdjust(node.id, { far: v })}
        />
      </div>

      <div className="slider-row span-row">
        <span>{t('Primer plano')}</span>
        <NumberValue
          value={a.near}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => setDepthAdjust(node.id, { near: v })}
        />
      </div>

      <div className="slider-row span-row">
        <span>{t('Pegar a la imagen')}</span>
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
        <span>{t('Invertir (lo cercano pasa a ser el fondo)')}</span>
      </label>

      {puesto && (
        <button className="mini-btn" onClick={() => setDepthAdjust(node.id, null)}>
          {t('Dejar el mapa como sale')}
        </button>
      )}

      {estado === 'error' && (
        <p className="hint no-margin warn-hint">{t('No se pudo calcular el mapa de esta capa.')}</p>
      )}
    </section>
  )
}
