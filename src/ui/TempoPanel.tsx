import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore, type Lfo, type LfoWave, LFO_WAVES } from '../store/useStore'
import { audioEngine } from '../engine/audio'
import { analyzeTempo } from '../engine/tempo'
import { DIVISIONS, sampleWave, stepDivision } from '../engine/lfo'
import { WAVE_HELP, WAVE_LABELS } from './lfoLabels'
import { LfoCurveEditor } from './LfoCurveEditor'
import { NumberValue } from './NumberValue'

/**
 * Tempo: the song's beat and the oscillators that run with it.
 *
 * This is the panel that provides the SECOND source of modulation. Until here a
 * control could only move if the sound moved it: with no music loaded, or with
 * a weak track, the stage stood still. An LFO moves on its own, in time, and
 * because its signal can go to either side of the base value it allows swings
 * and sways that the sound's signal — which always pushes the same way —
 * cannot express.
 */
export function TempoPanel() {
  const tempo = useStore((s) => s.tempo)
  const setTempo = useStore((s) => s.setTempo)
  const lfos = useStore((s) => s.lfos)
  const addLfo = useStore((s) => s.addLfo)
  const audioName = useStore((s) => s.audioName)
  const enDirecto = useStore((s) => s.audioSource === 'live')

  const [analizando, setAnalizando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  /**
   * It analyses the song and PROPOSES the beat.
   *
   * "Proposes" is not a euphemism: the result goes into a field that can be
   * rewritten. No detector is always right — with ambient or rubato there is
   * nothing to be right about — and on top of that there is the octave error,
   * which gives half or twice the real tempo. When confidence is low it says so,
   * instead of leaving a number that looks like the truth.
   */
  async function detectar() {
    setAnalizando(true)
    setAviso(null)
    try {
      const buffer = await audioEngine.decode()
      const { bpm, offset, confidence } = await analyzeTempo(buffer)
      if (confidence < 0.25) {
        setAviso(
          t('Este tema no tiene un pulso claro (o no lo encuentro). Te dejo lo que ') +
            t('he medido, pero fíate poco: escríbelo a mano si lo sabes.'),
        )
      }
      setTempo({ bpm, offset, detected: true })
    } catch {
      setAviso(t('No he podido analizar el audio.'))
    } finally {
      setAnalizando(false)
    }
  }

  return (
    <section className="group">
      <h2>{t('Ritmo')}</h2>

      {enDirecto ? (
        <p className="hint no-margin">
          {t('En directo no hay canción entera que analizar: marca el pulso con «Marcar» mientras suena. El último toque fija también dónde cae el tiempo, para que los LFOs vayan a golpe.')}
        </p>
      ) : (
        !audioName && (
          <p className="hint no-margin">
            {t('Sin audio cargado no hay pulso que detectar: escribe el tempo a mano o márcalo. Los LFOs se mueven al reproducir una pista o con la entrada en directo.')}
          </p>
        )
      )}

      <div className="tempo-row">
        <label className="size-field">
          <span>{t('Tempo')}</span>
          <NumberValue
            value={tempo.bpm}
            min={20}
            max={400}
            step={0.1}
            unit=" BPM"
            onChange={(bpm) => setTempo({ bpm, detected: false })}
          />
        </label>
        <button
          className="mini-btn"
          onClick={() => setTempo({ bpm: tempo.bpm / 2, detected: false })}
          title={t('A la mitad de velocidad')}
        >
          ÷2
        </button>
        <button
          className="mini-btn"
          onClick={() => setTempo({ bpm: tempo.bpm * 2, detected: false })}
          title={t('Al doble de velocidad')}
        >
          ×2
        </button>
      </div>

      <div className="tempo-row">
        <button
          className="load-btn small"
          onClick={detectar}
          disabled={enDirecto || !audioName || analizando}
          title={enDirecto ? t('En directo no hay canción entera que analizar: usa Marcar') : undefined}
        >
          {analizando ? t('Analizando…') : t('⌁ Detectar')}
        </button>
        <TapTempo
          onTempo={(bpm) => {
            /*
              Live, the tap also says WHERE the beat falls: it is called at
              the very instant of the last tap, so the live clock at that moment,
              modulo the period, is the beat's phase. Without this the LFOs would
              run at the right tempo but out of place against the kick.
            */
            if (enDirecto && audioEngine.liveActive) {
              setTempo({ bpm, offset: audioEngine.liveElapsed % (60 / bpm), detected: false })
            } else {
              setTempo({ bpm, detected: false })
            }
          }}
        />
      </div>

      {aviso && <p className="hint no-margin warn-hint">{aviso}</p>}
      {tempo.detected && !aviso && (
        <p className="hint no-margin">
          {t('Detectado. Si no cuadra, lo más probable es que sea el doble o la mitad: prueba ×2 o ÷2 antes de tocar nada más.')}
        </p>
      )}

      <div className="tempo-row">
        <label className="size-field">
          <span>{t('El «1» cae en')}</span>
          <NumberValue
            value={tempo.offset}
            min={0}
            max={60}
            step={0.01}
            unit=" s"
            onChange={(offset) => setTempo({ offset, detected: false })}
          />
        </label>
        <label className="size-field">
          <span>{t('Compás')}</span>
          <NumberValue
            value={tempo.beatsPerBar}
            min={1}
            max={16}
            step={1}
            unit="/4"
            onChange={(beatsPerBar) => setTempo({ beatsPerBar, detected: false })}
          />
        </label>
      </div>

      <label className="field-label">{t('Osciladores')}</label>
      {lfos.map((lfo) => (
        <LfoCard key={lfo.id} lfo={lfo} borrable={lfos.length > 1} />
      ))}
      <button className="add-effect-btn" onClick={() => addLfo()}>
        {t('+ Añadir LFO')}
      </button>
      <p className="hint no-margin">
        {t('Un LFO mueve los mandos que se enganchen a él, al compás y sin que suene nada. Se engancha desde cada mando, en «Lo mueve».')}
      </p>
    </section>
  )
}

/**
 * Tap tempo: the beat is tapped with the mouse and the BPM comes out.
 *
 * It is the fastest route when the detector fails and you do not know the
 * number: eight taps along with the track is easier than guessing whether it is
 * 128 or 132. The recent intervals are averaged and the outliers dropped, which
 * are the off-beat taps at the beginning.
 */
function TapTempo({ onTempo }: { onTempo: (bpm: number) => void }) {
  const golpes = useRef<number[]>([])
  const [cuenta, setCuenta] = useState(0)

  // After two seconds without tapping it starts over: otherwise a tap a while
  // from now would be averaged with these and give an impossible tempo.
  useEffect(() => {
    if (!cuenta) return
    const id = setTimeout(() => {
      golpes.current = []
      setCuenta(0)
    }, 2000)
    return () => clearTimeout(id)
  }, [cuenta])

  function tocar() {
    const ahora = performance.now()
    golpes.current = [...golpes.current, ahora].slice(-8)
    setCuenta(golpes.current.length)

    const intervalos: number[] = []
    for (let i = 1; i < golpes.current.length; i++) {
      intervalos.push(golpes.current[i] - golpes.current[i - 1])
    }
    if (intervalos.length < 2) return

    // Median and not mean: a single off-beat tap drags the whole mean along.
    const orden = [...intervalos].sort((a, b) => a - b)
    const mediana = orden[Math.floor(orden.length / 2)]
    const buenos = intervalos.filter((v) => Math.abs(v - mediana) < mediana * 0.35)
    if (!buenos.length) return

    const medio = buenos.reduce((a, b) => a + b, 0) / buenos.length
    const bpm = 60000 / medio
    if (bpm >= 20 && bpm <= 400) onTempo(Math.round(bpm * 10) / 10)
  }

  return (
    <button className="load-btn small" onClick={tocar} title={t('Marca el pulso con el ratón')}>
      {cuenta > 1 ? t('Marcando… ({0})', cuenta) : t('⊙ Marcar')}
    </button>
  )
}

/** ONE oscillator's controls. */
function LfoCard({ lfo, borrable }: { lfo: Lfo; borrable: boolean }) {
  const setLfo = useStore((s) => s.setLfo)
  const removeLfo = useStore((s) => s.removeLfo)
  const [abierto, setAbierto] = useState(false)

  return (
    <div className="lfo-card">
      <div className="effect-head">
        <button className="effect-name-btn" onClick={() => setAbierto((v) => !v)}>
          <span className="chev">{abierto ? '▾' : '▸'}</span>
          {lfo.name}
        </button>
        <span className="lfo-badge">
          {lfo.sync
            ? (DIVISIONS.find((d) => Math.abs(d.value - lfo.division) < 1e-6)?.label ?? '—')
            : t('{0} Hz', lfo.hz)}
        </span>
        <div className="effect-actions">
          {borrable && (
            <button
              className="icon-btn small"
              onClick={() => removeLfo(lfo.id)}
              title={t('Quitar este oscilador')}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {abierto && (
        <div className="effect-body">
          <label className="field-label">{t('Forma')}</label>
          <select
            className="source-select wide"
            value={lfo.wave}
            onChange={(e) => {
              const wave = e.target.value as LfoWave
              // When switching to drawing it, the curve is born with the
              // shape it had: you retouch what was there instead of starting
              // from a flat line.
              if (wave === 'custom' && !lfo.points) {
                setLfo(lfo.id, { wave, points: sampleWave(lfo, 16) })
              } else {
                setLfo(lfo.id, { wave })
              }
            }}
          >
            {LFO_WAVES.map((w) => (
              <option key={w} value={w}>
                {WAVE_LABELS[w]}
              </option>
            ))}
          </select>
          <p className="hint no-margin">{WAVE_HELP[lfo.wave]}</p>
          {lfo.wave === 'custom' && <LfoCurveEditor lfo={lfo} />}

          <label className="field-label">{t('Velocidad')}</label>
          {lfo.sync ? (
            <div className="tempo-row">
              <select
                className="source-select wide"
                value={lfo.division}
                onChange={(e) => setLfo(lfo.id, { division: Number(e.target.value) })}
              >
                {DIVISIONS.map((d) => (
                  <option key={d.label} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
              {/* Duplicar y partir la velocidad es un escalón de la lista, que
                  es como se piensa esto montando con música. */}
              <button
                className="mini-btn"
                onClick={() => setLfo(lfo.id, { division: stepDivision(lfo.division, false) })}
                title={t('La mitad de rápido')}
              >
                ÷2
              </button>
              <button
                className="mini-btn"
                onClick={() => setLfo(lfo.id, { division: stepDivision(lfo.division, true) })}
                title={t('El doble de rápido')}
              >
                ×2
              </button>
            </div>
          ) : (
            <input
              type="range"
              min={0.01}
              max={10}
              step={0.01}
              value={lfo.hz}
              onChange={(e) => setLfo(lfo.id, { hz: Number(e.target.value) }, true)}
            />
          )}

          <label className="check-row">
            <input
              type="checkbox"
              checked={lfo.sync}
              onChange={(e) => setLfo(lfo.id, { sync: e.target.checked })}
            />
            <span>{t('Al compás de la canción')}</span>
          </label>
          {!lfo.sync && (
            <p className="hint no-margin">
              {t('Suelto del tempo, a')} {lfo.hz} {t('ciclos por segundo. Para derivas muy lentas o para temas sin pulso, donde cuadrar al compás no significa nada.')}
            </p>
          )}

          <label className="check-row">
            <input
              type="checkbox"
              checked={lfo.bipolar}
              onChange={(e) => setLfo(lfo.id, { bipolar: e.target.checked })}
            />
            <span>{t('A los dos lados del valor')}</span>
          </label>
          <p className="hint no-margin">
            {lfo.bipolar
              ? t('El mando oscila por encima y por debajo de su valor: un balanceo de −5° a +5°, por ejemplo. Esto es justo lo que el sonido NO puede hacer.')
              : t('El mando sale de su valor y vuelve, siempre hacia el mismo lado, como con el sonido.')}
          </p>

          <div className="effect-param">
            <div className="slider-row">
              <span>{t('Desfase')}</span>
              <NumberValue
                value={lfo.phase}
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(phase) => setLfo(lfo.id, { phase })}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={lfo.phase}
              onChange={(e) => setLfo(lfo.id, { phase: Number(e.target.value) }, true)}
            />
            <p className="hint no-margin">
              {t('Corre la onda dentro del ciclo sin cambiar su velocidad: dos LFOs iguales con desfases distintos se turnan en vez de ir a la vez.')}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
