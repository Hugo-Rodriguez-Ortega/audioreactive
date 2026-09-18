import { useEffect, useRef, useState } from 'react'
import { useStore, DEFAULT_CLIP, type Layer, type VideoClip } from '../store/useStore'
import { engineRef } from '../engine/VisualEngine'
import { stepDivision } from '../engine/lfo'
import { barSeconds } from '../engine/videoTime'

/** Margen de agarre de los corchetes, en píxeles. */
const HANDLE_HIT = 10
/** Tramo mínimo, para que no se pueda dejar en nada arrastrando. */
const MIN_LEN = 0.05

/**
 * Divisiones de compás para el tramo, de lento a rápido.
 *
 * Lista DISCRETA y binaria a propósito: un número libre de compases deja poner
 * 1,37 compases, que no cuadra con nada y en un bucle de vídeo se nota
 * enseguida. Cada escalón es la mitad del anterior, así que «el doble de corto»
 * es bajar una posición.
 */
const DIVISIONES: { value: number; label: string }[] = [
  { value: 8, label: '8 compases' },
  { value: 4, label: '4 compases' },
  { value: 2, label: '2 compases' },
  { value: 1, label: '1 compás' },
  { value: 0.5, label: '1/2 compás' },
  { value: 0.25, label: '1/4 de compás' },
  { value: 0.125, label: '1/8 de compás' },
]

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const fmt = (t: number) => `${t.toFixed(2)} s`

/**
 * Tramo del vídeo de una capa: un bucle DENTRO del bucle del audio.
 *
 * Solo sale en capas de vídeo. Va aquí, con las propiedades de la capa, y no en
 * la cadena de efectos: no transforma nada, dice QUÉ trozo del material se está
 * usando — es de la misma familia que la imagen que tiene cargada.
 *
 * Dos maneras de decir cuánto dura el tramo, porque son dos intenciones
 * distintas:
 *
 *  - **En compases**, atado al BPM: la longitud se recalcula si se corrige el
 *    tempo, así que el bucle sigue cuadrando con la música. Es lo que se quiere
 *    casi siempre, y por eso es lo que viene puesto.
 *  - **En segundos**, eligiendo el trozo a ojo sobre la barra. Para material que
 *    no va a tempo, o cuando lo que importa es un gesto concreto del vídeo.
 */
export function ClipSection({ node }: { node: Layer }) {
  const setClip = useStore((s) => s.setClip)
  const setPingPong = useStore((s) => s.setPingPong)
  const tempo = useStore((s) => s.tempo)
  const clip = node.clip

  // La duración del vídeo no está en el documento: la sabe el elemento cuando
  // el navegador lee sus metadatos. Se sondea hasta que aparece.
  const [duracion, setDuracion] = useState(0)
  useEffect(() => {
    // Solo un vídeo tiene duración que sondear. Sin esta salida, con cualquier
    // otra capa seleccionada esto preguntaba cada 300 ms para siempre: el
    // `return null` de abajo no puede ir antes que los hooks.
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
      <h2>Tramo del vídeo</h2>

      <label className="check-row">
        <input
          type="checkbox"
          checked={activo}
          onChange={(e) => setClip(node.id, e.target.checked ? DEFAULT_CLIP() : null)}
        />
        <span>Repetir solo un trozo</span>
      </label>

      {/* Ida y vuelta: vale para el vídeo entero y para el trozo, así que va
          fuera del bloque del tramo. */}
      <label className="check-row">
        <input
          type="checkbox"
          checked={node.pingPong}
          onChange={(e) => setPingPong(node.id, e.target.checked)}
        />
        <span>Ida y vuelta (A→B→A)</span>
      </label>

      {!activo && (
        <p className="hint no-margin">
          {node.pingPong
            ? 'Ahora el vídeo entero va y vuelve, sin el corte al volver a empezar.'
            : 'Ahora se repite el vídeo entero, encajado en el bucle del audio.'}
        </p>
      )}

      {activo && clip && (
        <>
          <div className="mode-selector">
            {(
              [
                ['bars', 'Compases', 'La longitud va al BPM: el bucle cuadra con la música'],
                ['seconds', 'Segundos', 'Longitud fija, elegida a ojo sobre la barra'],
              ] as const
            ).map(([unit, label, help]) => (
              <button
                key={unit}
                className={`mode-btn ${clip.unit === unit ? 'active' : ''}`}
                title={help}
                onClick={() => {
                  if (unit === clip.unit) return
                  // Se CONVIERTE la longitud en vez de dejar el número tal cual:
                  // pasar de «2» compases a «2» segundos cambiaría el tramo sin
                  // que nadie lo haya pedido.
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
                title="El doble de largo"
                onClick={() =>
                  setClip(node.id, { ...clip, length: stepDivision(clip.length, false) })
                }
              >
                ×2
              </button>
              <button
                className="mini-btn"
                title="La mitad de largo"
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
              ? `Arrastra para elegir DÓNDE empieza; la longitud la pone el compás (${(
                  clip.length * compas
                ).toFixed(2)} s a ${tempo.bpm} BPM). Si corriges el tempo, el tramo se ajusta solo.`
              : 'Arrastra los corchetes para elegir el trozo, o el bloque de en medio para moverlo entero.'}
          </p>
          <p className="hint no-margin">
            El tramo cuelga del arranque del bucle del audio, así que cuando el
            bucle padre vuelve al principio, el tramo también.
          </p>
        </>
      )}
    </section>
  )
}

/** La división de la lista más cercana a un número de compases cualquiera. */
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
 * La barra del vídeo: el rectángulo entero es el clip al 100 %, y el bloque
 * marcado con corchetes es lo que se repite.
 *
 * En COMPASES los corchetes no cambian la longitud —la manda la división—, así
 * que arrastrar cualquiera de los dos mueve el tramo entero. Dejar que el
 * corchete derecho estirara el bloque contradiría al selector de división, y
 * entonces uno de los dos controles estaría mintiendo.
 */
function ClipTrack({
  clip,
  compas,
  duracion,
  onChange,
}: {
  clip: VideoClip
  /** Duración de un compás en segundos, ya resuelta con el BPM. */
  compas: number
  duracion: number
  onChange: (clip: VideoClip) => void
}) {
  const pista = useRef<HTMLDivElement>(null)
  const arrastre = useRef<'in' | 'out' | 'move' | null>(null)
  // Distancia del punto agarrado al inicio del tramo, para que mover el bloque
  // no lo centre de golpe bajo el cursor.
  const agarre = useRef(0)

  if (duracion <= 0) {
    return <p className="hint no-margin">Leyendo la duración del vídeo…</p>
  }

  // La longitud PEDIDA en segundos, y el tramo ya recortado contra el final del
  // vídeo. Se recorta igual que en el motor (`clipRange`), porque lo que se
  // dibuja tiene que ser lo que se va a ver: un bloque que se saliera de la
  // barra estaría prometiendo un tramo que el motor no va a reproducir.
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

    // En compases la longitud no se toca: cualquier agarre mueve el tramo.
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
      // Clic fuera del bloque: se coloca ahí el principio.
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
          title={`Empieza en ${fmt(inicio)}`}
        >
          <span>[</span>
        </div>
        <div
          className="clip-bracket out"
          style={{ left: `${pct(fin)}%` }}
          title={`Acaba en ${fmt(fin)}`}
        >
          <span>]</span>
        </div>
      </div>
      <div className="clip-legend">
        <span>{fmt(inicio)}</span>
        <span className="clip-len">
          {fmt(fin - inicio)}
          {fin - inicio < largo - 0.01 ? ' · recortado al final del vídeo' : ''}
        </span>
        <span>{fmt(duracion)}</span>
      </div>
    </>
  )
}
