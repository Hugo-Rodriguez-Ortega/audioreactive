import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore, DEFAULT_CLIP, type Layer, type VideoClip } from '../store/useStore'
import { engineRef } from '../engine/VisualEngine'
import { stepDivision } from '../engine/lfo'
import { barSeconds } from '../engine/videoTime'

/** The brackets' grab margin, in pixels. */
const HANDLE_HIT = 10
/** The minimum stretch, so it cannot be dragged down to nothing. */
const MIN_LEN = 0.05

/**
 * Bar divisions for the stretch, from slow to fast.
 *
 * A DISCRETE, binary list on purpose: a free number of bars lets you set 1.37
 * bars, which fits nothing and shows up immediately in a video loop. Each step
 * is half the previous one, so «twice as short» is one position down.
 */
const DIVISIONES: { value: number; label: string }[] = [
  { value: 8, label: t('8 compases') },
  { value: 4, label: t('4 compases') },
  { value: 2, label: t('2 compases') },
  { value: 1, label: t('1 compás') },
  { value: 0.5, label: t('1/2 compás') },
  { value: 0.25, label: t('1/4 de compás') },
  { value: 0.125, label: t('1/8 de compás') },
]

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const fmt = (t: number) => `${t.toFixed(2)} s`

/**
 * A layer's video stretch: a loop INSIDE the audio's loop.
 *
 * It only appears on video layers. It goes here, with the layer's properties,
 * and not in the effect chain: it transforms nothing, it says WHICH slice of the
 * material is being used — it is of the same family as the image it has loaded.
 *
 * Two ways of saying how long the stretch lasts, because they are two different
 * intents:
 *
 *  - **In bars**, tied to the BPM: the length is recomputed if the tempo is
 *    corrected, so the loop keeps fitting the music. It is what you want almost
 *    always, and that is why it is what comes set.
 *  - **In seconds**, choosing the slice by eye on the bar. For material that is
 *    not on a tempo, or when what matters is a specific gesture in the video.
 */
export function ClipSection({ node }: { node: Layer }) {
  const setClip = useStore((s) => s.setClip)
  const setPingPong = useStore((s) => s.setPingPong)
  const tempo = useStore((s) => s.tempo)
  const clip = node.clip

  // The video's duration is not in the document: the element knows it once the
  // browser reads its metadata. It is polled until it shows up.
  const [duracion, setDuracion] = useState(0)
  useEffect(() => {
    // Only a video has a duration to poll. Without this exit, with any other
    // layer selected this asked every 300 ms forever: the `return null` below
    // cannot come before the hooks.
    if (node.mediaType !== 'video') return
    let vivo = true
    const mirar = () => {
      if (!vivo) return
      const d = engineRef.current?.videoDuration(node.id) ?? 0
      if (d > 0) setDuracion(d)
      else setTimeout(mirar, 300)
    }
    mirar()
    return () => {
      vivo = false
    }
  }, [node.id, node.imageUrl, node.mediaType])

  if (node.mediaType !== 'video') return null

  const activo = clip !== null
  const compas = barSeconds(tempo)

  return (
    <section className="group">
      <h2>{t('Tramo del vídeo')}</h2>

      <label className="check-row">
        <input
          type="checkbox"
          checked={activo}
          onChange={(e) => setClip(node.id, e.target.checked ? DEFAULT_CLIP() : null)}
        />
        <span>{t('Repetir solo un trozo')}</span>
      </label>

      {/* Ida y vuelta: vale para el vídeo entero y para el trozo, así que va
          fuera del bloque del tramo. */}
      <label className="check-row">
        <input
          type="checkbox"
          checked={node.pingPong}
          onChange={(e) => setPingPong(node.id, e.target.checked)}
        />
        <span>{t('Ida y vuelta (A→B→A)')}</span>
      </label>

      {!activo && (
        <p className="hint no-margin">
          {node.pingPong
            ? t('Ahora el vídeo entero va y vuelve, sin el corte al volver a empezar.')
            : t('Ahora se repite el vídeo entero, encajado en el bucle del audio.')}
        </p>
      )}

      {activo && clip && (
        <>
          <div className="mode-selector">
            {(
              [
                ['bars', t('Compases'), t('La longitud va al BPM: el bucle cuadra con la música')],
                ['seconds', t('Segundos'), t('Longitud fija, elegida a ojo sobre la barra')],
              ] as const
            ).map(([unit, label, help]) => (
              <button
                key={unit}
                className={`mode-btn ${clip.unit === unit ? 'active' : ''}`}
                title={help}
                onClick={() => {
                  if (unit === clip.unit) return
                  // The length is CONVERTED instead of leaving the number as
                  // it is: going from «2» bars to «2» seconds would change the
                  // stretch with nobody having asked.
                  const length =
                    unit === 'seconds'
                      ? Math.max(MIN_LEN, Math.round(clip.length * compas * 100) / 100)
                      : cercana(clip.length / compas)
                  setClip(node.id, { ...clip, unit, length })
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {clip.unit === 'bars' ? (
            <div className="tempo-row">
              <select
                className="source-select wide"
                value={clip.length}
                onChange={(e) => setClip(node.id, { ...clip, length: Number(e.target.value) })}
              >
                {DIVISIONES.map((d) => (
                  <option key={d.label} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
              <button
                className="mini-btn"
                title={t('El doble de largo')}
                onClick={() =>
                  setClip(node.id, { ...clip, length: stepDivision(clip.length, false) })
                }
              >
                ×2
              </button>
              <button
                className="mini-btn"
                title={t('La mitad de largo')}
                onClick={() =>
                  setClip(node.id, { ...clip, length: stepDivision(clip.length, true) })
                }
              >
                ÷2
              </button>
            </div>
          ) : null}

          <ClipTrack
            clip={clip}
            compas={compas}
            duracion={duracion}
            onChange={(next) => setClip(node.id, next)}
          />

          <p className="hint no-margin">
            {clip.unit === 'bars'
              ? t('Arrastra para elegir DÓNDE empieza; la longitud la pone el compás ({0} s a {1} BPM). Si corriges el tempo, el tramo se ajusta solo.', (
                  clip.length * compas
                ).toFixed(2), tempo.bpm)
              : t('Arrastra los corchetes para elegir el trozo, o el bloque de en medio para moverlo entero.')}
          </p>
          <p className="hint no-margin">
            {t('El tramo cuelga del arranque del bucle del audio, así que cuando el bucle padre vuelve al principio, el tramo también.')}
          </p>
        </>
      )}
    </section>
  )
}

/** The list's division closest to any given number of bars. */
function cercana(compases: number): number {
  let mejor = DIVISIONES[3].value
  for (const d of DIVISIONES) {
    if (Math.abs(Math.log2(d.value) - Math.log2(Math.max(0.01, compases))) <
        Math.abs(Math.log2(mejor) - Math.log2(Math.max(0.01, compases)))) {
      mejor = d.value
    }
  }
  return mejor
}

/**
 * The video's bar: the whole rectangle is the clip at 100 %, and the block
 * marked by brackets is what repeats.
 *
 * In BARS the brackets do not change the length — the division rules it — so
 * dragging either one moves the whole stretch. Letting the right bracket stretch
 * the block would contradict the division picker, and then one of the two
 * controls would be lying.
 */
function ClipTrack({
  clip,
  compas,
  duracion,
  onChange,
}: {
  clip: VideoClip
  /** One bar's duration in seconds, already resolved with the BPM. */
  compas: number
  duracion: number
  onChange: (clip: VideoClip) => void
}) {
  const pista = useRef<HTMLDivElement>(null)
  const arrastre = useRef<'in' | 'out' | 'move' | null>(null)
  // The distance from the grabbed point to the stretch's start, so moving the
  // block does not snap it centred under the cursor.
  const agarre = useRef(0)

  if (duracion <= 0) {
    return <p className="hint no-margin">{t('Leyendo la duración del vídeo…')}</p>
  }

  // The REQUESTED length in seconds, and the stretch already clamped against
  // the video's end. It is clamped exactly as in the engine (`clipRange`),
  // because what is drawn has to be what will be seen: a block running off the
  // bar would be promising a stretch the engine is not going to play.
  const largo = clip.unit === 'bars' ? clip.length * compas : clip.length
  const inicio = clamp(clip.start, 0, Math.max(0, duracion - MIN_LEN))
  const fin = Math.min(duracion, inicio + Math.max(MIN_LEN, largo))

  const pct = (t: number) => clamp(t / duracion, 0, 1) * 100

  const tiempoEn = (clientX: number) => {
    const r = pista.current!.getBoundingClientRect()
    return clamp((clientX - r.left) / r.width, 0, 1) * duracion
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const r = pista.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const xIn = (inicio / duracion) * r.width
    const xOut = (fin / duracion) * r.width

    // In bars the length is not touched: any grab moves the stretch.
    if (clip.unit === 'bars') {
      arrastre.current = 'move'
      agarre.current = clamp(tiempoEn(e.clientX) - inicio, 0, largo)
    } else if (Math.abs(x - xIn) <= HANDLE_HIT) {
      arrastre.current = 'in'
    } else if (Math.abs(x - xOut) <= HANDLE_HIT) {
      arrastre.current = 'out'
    } else if (x > xIn && x < xOut) {
      arrastre.current = 'move'
      agarre.current = tiempoEn(e.clientX) - inicio
    } else {
      // A click outside the block: the start is placed there.
      arrastre.current = 'move'
      agarre.current = 0
    }

    pista.current!.setPointerCapture(e.pointerId)
    aplicar(e.clientX)
  }

  function aplicar(clientX: number) {
    const t = tiempoEn(clientX)
    if (arrastre.current === 'in') {
      const start = clamp(t, 0, fin - MIN_LEN)
      onChange({ ...clip, start, length: fin - start })
    } else if (arrastre.current === 'out') {
      onChange({ ...clip, length: clamp(t, inicio + MIN_LEN, duracion) - inicio })
    } else if (arrastre.current === 'move') {
      onChange({ ...clip, start: clamp(t - agarre.current, 0, Math.max(0, duracion - largo)) })
    }
  }

  return (
    <>
      <div
        className="clip-track"
        ref={pista}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (arrastre.current) aplicar(e.clientX)
        }}
        onPointerUp={(e) => {
          arrastre.current = null
          pista.current?.releasePointerCapture(e.pointerId)
        }}
      >
        <div className="clip-rail" />
        <div
          className={`clip-region ${clip.unit === 'bars' ? 'fixed' : ''}`}
          style={{ left: `${pct(inicio)}%`, width: `${pct(fin) - pct(inicio)}%` }}
        />
        <div
          className="clip-bracket in"
          style={{ left: `${pct(inicio)}%` }}
          title={t('Empieza en {0}', fmt(inicio))}
        >
          <span>[</span>
        </div>
        <div
          className="clip-bracket out"
          style={{ left: `${pct(fin)}%` }}
          title={t('Acaba en {0}', fmt(fin))}
        >
          <span>]</span>
        </div>
      </div>
      <div className="clip-legend">
        <span>{fmt(inicio)}</span>
        <span className="clip-len">
          {fmt(fin - inicio)}
          {fin - inicio < largo - 0.01 ? t(' · recortado al final del vídeo') : ''}
        </span>
        <span>{fmt(duracion)}</span>
      </div>
    </>
  )
}
