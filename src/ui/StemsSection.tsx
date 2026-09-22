import { useEffect, useState } from 'react'
import { STEMS, STEM_LABEL, type Stem } from '../engine/stemModels'
import { escuchar, onAudicion, pararAudicion } from '../engine/stemAudition'
import { stemsClient } from '../engine/stemsClient'

/**
 * Separating the loaded song into its four instruments, and listening to each.
 *
 * For now this is a test bench, not the feature: it is what lets Hugo judge the
 * separation with his own music before any effect is modulated by a stem (step
 * 3 in `docs/SPIKE-STEMS.md`). Listening only, by his choice — no files to
 * save.
 *
 * The component is keyed by the song in the panel, so changing track starts it
 * from scratch instead of showing the previous song's state.
 */
export function StemsSection() {
  const [fase, setFase] = useState<'nada' | 'separando' | 'lista' | 'error'>(() =>
    stemsClient.separadas ? 'lista' : 'nada',
  )
  const [progreso, setProgreso] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [sonando, setSonando] = useState<Stem | null>(null)

  useEffect(() => onAudicion(setSonando), [])
  // Leaving the panel mid-listen should not leave a stem playing with no
  // button to stop it.
  useEffect(() => pararAudicion, [])

  const separar = async () => {
    setFase('separando')
    setProgreso(0)
    setError(null)
    try {
      const pistas = await stemsClient.separar(setProgreso)
      setFase(pistas ? 'lista' : 'nada')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido separar el tema.')
      setFase('error')
    }
  }

  const alternar = (stem: Stem) => {
    if (sonando === stem) return pararAudicion()
    const pista = stemsClient.pistaDe(stem)
    if (pista) void escuchar(stem, pista)
  }

  return (
    <div className="effect-param">
      <div className="slider-row">
        <span>Separar en pistas</span>
      </div>

      {fase === 'separando' ? (
        <>
          <div className="export-bar">
            <div className="export-bar-fill" style={{ width: `${progreso * 100}%` }} />
          </div>
          <p className="hint no-margin">
            Separando… {Math.round(progreso * 100)} %. Un tema de 3 min tarda en torno a minuto y
            medio, y la primera vez se cargan los cuatro modelos.
          </p>
        </>
      ) : fase === 'lista' ? (
        <>
          <div className="stem-grid">
            {STEMS.map((stem) => (
              <button
                key={stem}
                className="add-effect-btn"
                aria-pressed={sonando === stem}
                onClick={() => alternar(stem)}
              >
                {sonando === stem ? `Parar ${STEM_LABEL[stem]}` : STEM_LABEL[stem]}
              </button>
            ))}
          </div>
          <p className="hint no-margin">
            Suena sola desde donde esté el cabezal, con el tema en pausa. Dale al play para volver
            a la mezcla.
          </p>
        </>
      ) : (
        <>
          <button className="add-effect-btn" onClick={() => void separar()}>
            Separar batería, bajo, voz y resto
          </button>
          {error ? (
            <p className="hint no-margin warn-hint">{error}</p>
          ) : (
            <p className="hint no-margin">
              Para escuchar cada instrumento por separado. Se hace en tu equipo, sin subir nada.
            </p>
          )}
        </>
      )}
    </div>
  )
}
