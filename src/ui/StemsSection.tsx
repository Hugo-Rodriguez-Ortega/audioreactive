import { t } from '../i18n'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { STEMS, STEM_LABEL, type Stem } from '../engine/stemModels'
import { escuchar, onAudicion, pararAudicion } from '../engine/stemAudition'
import { stemsClient } from '../engine/stemsClient'

/** The separation's state, shared: the button and the first control hooked to an instrument start the same one. */
const useEstadoStems = () =>
  useSyncExternalStore(stemsClient.suscribir, () => stemsClient.estado)

/**
 * Separating the loaded song into its four instruments, and listening to each.
 *
 * It began as a test bench so Hugo could judge the separation with his own
 * music; since 2026-09-26 any control can listen to one instrument («Lo mueve»
 * → «Un instrumento»), and this is where the separation shows its progress,
 * whoever started it. Listening only, by his choice — no files to save.
 */
export function StemsSection() {
  const { fase, progreso, error } = useEstadoStems()
  const [sonando, setSonando] = useState<Stem | null>(null)

  useEffect(() => onAudicion(setSonando), [])
  // Leaving the panel mid-listen should not leave a stem playing with no
  // button to stop it.
  useEffect(() => pararAudicion, [])

  // The error is published by the client; here it only has to not escape.
  const separar = () => void stemsClient.separar().catch(() => {})

  const alternar = (stem: Stem) => {
    if (sonando === stem) return pararAudicion()
    const pista = stemsClient.pistaDe(stem)
    if (pista) void escuchar(stem, pista)
  }

  return (
    <div className="effect-param">
      <div className="slider-row">
        <span>{t('Separar en pistas')}</span>
      </div>

      {fase === 'separando' ? (
        <>
          <div className="export-bar">
            <div className="export-bar-fill" style={{ width: `${progreso * 100}%` }} />
          </div>
          <p className="hint no-margin">
            {t('Separando…')} {Math.round(progreso * 100)} {t('%. Un tema de 3 min tarda en torno a minuto y medio, y la primera vez se cargan los cuatro modelos.')}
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
                {sonando === stem ? t('Parar {0}', STEM_LABEL[stem]) : STEM_LABEL[stem]}
              </button>
            ))}
          </div>
          <p className="hint no-margin">
            {t('Suena sola desde donde esté el cabezal, con el tema en pausa. Dale al play para volver a la mezcla.')}
          </p>
        </>
      ) : (
        <>
          <button className="add-effect-btn" onClick={separar}>
            {t('Separar batería, bajo, voz y resto')}
          </button>
          {error ? (
            <p className="hint no-margin warn-hint">{error}</p>
          ) : (
            <p className="hint no-margin">
              {t('Para escuchar cada instrumento por separado o para que un mando reaccione solo a uno («Lo mueve» → «Un instrumento»). Se hace en tu equipo, sin subir nada.')}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Under a control hooked to one instrument: whether it can hear it yet.
 *
 * The first control that asks starts the separation, and until it finishes the
 * control is still — without this line that stillness would read as broken.
 */
export function StemHint({ stem }: { stem: Stem }) {
  const { fase, progreso, error } = useEstadoStems()
  if (fase === 'lista') {
    return (
      <p className="hint no-margin">
        {t('Escucha solo')} {STEM_LABEL[stem].toLowerCase()}{t('. La banda de abajo filtra dentro de ese instrumento.')}
      </p>
    )
  }
  if (fase === 'error') return <p className="hint no-margin warn-hint">{error}</p>
  if (fase === 'separando') {
    return (
      <p className="hint no-margin">
        {t('Separando la canción…')} {Math.round(progreso * 100)} {t('%. Mientras tanto este mando está quieto.')}
      </p>
    )
  }
  return (
    <p className="hint no-margin">
      {t('Hace falta separar la canción en instrumentos: empieza sola en cuanto suena o se exporta, o desde «Separar en pistas» en el panel de audio.')}
    </p>
  )
}
