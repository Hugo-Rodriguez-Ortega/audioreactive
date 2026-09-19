import { useEffect, useRef, useState } from 'react'
import { audioEngine } from '../engine/audio'
import { pickDevice } from '../engine/devicePick'
import { autoGainDb } from '../engine/loudness'
import { listDevices, onDevicesChanged, openAudioDevice, type InputDevice } from '../engine/mediaDevices'
import { explainMediaError } from '../engine/mediaErrors'
import { useStore } from '../store/useStore'
import { useTick } from './clock'
import {
  selectLiveInput,
  setAudioSource,
  setLiveSensitivity,
  startLiveAudio,
  stopLiveAudio,
} from './liveAudio'
import type { LiveKind } from './liveAudioState'
import { NumberValue } from './NumberValue'
import './live.css'

/**
 * El panel de Audio: de dónde sale lo que mueve la escena.
 *
 * Dos fuentes que no se mezclan (decisión de Hugo): el **fichero** de siempre, o
 * una entrada **en directo** —una pestaña del navegador, el sonido de todo el
 * ordenador o un micrófono / interfaz / dispositivo virtual—. El input oculto
 * del fichero se queda en `App.tsx`: los tests lo buscan por su selector.
 */
export function AudioPanel({ onLoadFile }: { onLoadFile: () => void }) {
  const audioSource = useStore((s) => s.audioSource)
  const isExporting = useStore((s) => s.isExporting)

  return (
    <section className="group">
      <h2>Audio</h2>
      {/* Mientras se graba no se cambia de fuente: la grabación va con la que había. */}
      <div className="container-selector">
        <button
          className={`container-btn ${audioSource === 'file' ? 'active' : ''}`}
          onClick={() => setAudioSource('file')}
          disabled={isExporting}
        >
          Fichero
        </button>
        <button
          className={`container-btn ${audioSource === 'live' ? 'active' : ''}`}
          onClick={() => setAudioSource('live')}
          disabled={isExporting}
        >
          En directo
        </button>
      </div>
      {audioSource === 'file' ? <FileSource onLoadFile={onLoadFile} /> : <LiveSource />}
    </section>
  )
}

function FileSource({ onLoadFile }: { onLoadFile: () => void }) {
  const audioName = useStore((s) => s.audioName)
  const autoGain = useStore((s) => s.autoGain)
  const setAutoGain = useStore((s) => s.setAutoGain)
  const trackLufs = useStore((s) => s.trackLufs)
  const correccionDb = autoGain && trackLufs !== null ? autoGainDb(trackLufs) : 0
  const deviceLatencyMs = useStore((s) => s.deviceLatencyMs)
  const setDeviceLatencyMs = useStore((s) => s.setDeviceLatencyMs)

  return (
    <>
      <button className="load-btn" onClick={onLoadFile}>
        🎵 {audioName ? 'Cambiar audio' : 'Cargar MP3'}
      </button>
      {audioName && <p className="filename">{audioName}</p>}

      {/*
        El auto-gain estaba funcionando sin que se viera por ninguna parte:
        corregía la reacción de todos los efectos y no había forma de saber
        cuánto ni de apagarlo. Un ajuste que cambia el resultado y no se puede
        ni ver ni desactivar es indistinguible de un fallo.
      */}
      <label
        className="check-row"
        title="Iguala cuánto reaccionan los efectos entre temas de volumen distinto. No cambia el volumen al que suena la música."
      >
        <input type="checkbox" checked={autoGain} onChange={(e) => setAutoGain(e.target.checked)} />
        <span>Igualar volumen entre temas</span>
      </label>
      {/* Basta con que haya pista o medida: colgarlo del nombre del fichero
          dejaba el dato escondido cuando el audio se carga por cualquier vía
          que no lo rellene. */}
      {(audioName || trackLufs !== null) && (
        <p className="hint no-margin">
          {trackLufs === null
            ? 'Midiendo la sonoridad…'
            : autoGain
              ? `${trackLufs.toFixed(1)} LUFS · corrigiendo ${correccionDb >= 0 ? '+' : ''}${correccionDb.toFixed(1)} dB`
              : `${trackLufs.toFixed(1)} LUFS · sin corregir`}
          {autoGain && Math.abs(correccionDb) >= 12 && ' (al tope)'}
        </p>
      )}

      {/*
        Con unos auriculares Bluetooth el sonido llega ~150-250 ms tarde y la
        imagen se adelanta al golpe. Esto hace que la imagen espere. Es de la
        MÁQUINA: se guarda en el navegador, no en el proyecto, y no cambia el
        vídeo exportado (allí imagen y sonido van juntos en el fichero).
      */}
      <div className="effect-param">
        <div className="slider-row">
          <span>Latencia del equipo</span>
          <NumberValue
            value={deviceLatencyMs}
            min={0}
            max={800}
            step={5}
            unit=" ms"
            onChange={setDeviceLatencyMs}
          />
        </div>
        <input
          type="range"
          min={0}
          max={400}
          step={5}
          value={Math.min(400, deviceLatencyMs)}
          onChange={(e) => setDeviceLatencyMs(Number(e.target.value))}
        />
        <p className="hint no-margin">
          {deviceLatencyMs > 0
            ? `La imagen espera ${deviceLatencyMs} ms al sonido. No cambia el vídeo exportado.`
            : 'Si con auriculares Bluetooth la imagen se adelanta al golpe, súbelo hasta que cuadren (suele ser 150-250 ms).'}
        </p>
      </div>
    </>
  )
}

function LiveSource() {
  const live = useStore((s) => s.live)
  const liveTrimDb = useStore((s) => s.liveTrimDb)
  const isExporting = useStore((s) => s.isExporting)
  const activa = live.status === 'on'
  const pidiendo = live.status === 'requesting'

  const estado = activa
    ? `Escuchando: ${live.label}`
    : pidiendo
      ? live.kind === 'display'
        ? 'Elige en el selector de Chrome qué compartir y marca que se comparta el audio.'
        : 'Abriendo la entrada…'
      : live.kind === 'display'
        ? 'Parado. Al activar, Chrome te deja elegir una pestaña (YouTube, por ejemplo), una ventana o la pantalla entera con el sonido del sistema.'
        : 'Parado.'

  return (
    <>
      <label className="field-label">Qué escuchar</label>
      <select
        className="source-select wide"
        value={live.kind}
        onChange={(e) => selectLiveInput(e.target.value as LiveKind, live.deviceId)}
        disabled={pidiendo}
      >
        <option value="display">Pestaña, ventana o todo el ordenador</option>
        <option value="device">Micrófono, interfaz o dispositivo virtual</option>
      </select>

      {live.kind === 'device' && <DeviceSelect />}

      <button
        className={`load-btn live-toggle ${activa ? 'on' : ''}`}
        onClick={() => (activa ? stopLiveAudio() : void startLiveAudio())}
        disabled={pidiendo || (isExporting && !activa)}
      >
        {activa ? '■ Parar' : pidiendo ? 'Abriendo…' : '● Activar'}
      </button>
      <p className="hint no-margin">{estado}</p>
      {live.error && <p className="hint no-margin warn-hint">{live.error}</p>}
      {activa && <LiveMeter />}

      <div className="effect-param">
        <div className="slider-row">
          <span>Sensibilidad</span>
          <NumberValue
            value={liveTrimDb}
            min={-24}
            max={24}
            step={0.5}
            unit=" dB"
            onChange={setLiveSensitivity}
          />
        </div>
        <input
          type="range"
          min={-24}
          max={24}
          step={0.5}
          value={liveTrimDb}
          onChange={(e) => setLiveSensitivity(Number(e.target.value))}
        />
      </div>
      <p className="hint no-margin">
        Cuánto reaccionan los efectos a la entrada. No cambia lo que suena: el directo nunca sale
        por los altavoces desde aquí.
      </p>

      <details className="live-guide">
        <summary>¿Cómo meto el sonido de Ableton o de Spotify?</summary>
        <p>
          <b>Lo más fácil:</b> «Pestaña, ventana o todo el ordenador» y, en el selector de Chrome,
          elige la pantalla entera con «Compartir el audio del sistema». La primera vez macOS pide
          permiso en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del
          sistema.
        </p>
        <p>
          <b>Con un dispositivo virtual</b> (lo más fiable para un DAW): instala BlackHole 2ch, pon
          la salida de Ableton en BlackHole y elígelo aquí en «Micrófono, interfaz o dispositivo
          virtual». Para seguir oyéndolo, crea en Configuración de Audio MIDI un dispositivo de
          salida múltiple con tus altavoces y BlackHole. En Windows, lo mismo con VB-Cable.
        </p>
      </details>
    </>
  )
}

/** Las entradas de audio conectadas, con su nombre si ya hay permiso. */
function DeviceSelect() {
  const live = useStore((s) => s.live)
  const savedLabel = useStore((s) => s.liveDeviceLabel)
  const [lista, setLista] = useState<{ devices: InputDevice[]; labelsKnown: boolean }>({
    devices: [],
    labelsKnown: false,
  })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    const cargar = () => {
      void listDevices('audioinput').then((r) => {
        if (vivo) setLista(r)
      })
    }
    cargar()
    const dejar = onDevicesChanged(cargar)
    return () => {
      vivo = false
      dejar()
    }
  }, [])

  /*
    Reencontrar el dispositivo guardado. El id cambia entre ordenadores y al
    borrar los datos del sitio, pero el nombre no: si solo coincide el nombre,
    se adopta el id nuevo. Solo con la entrada parada, para no reabrirla sola.
  */
  useEffect(() => {
    if (!live.deviceId || live.status !== 'idle') return
    const { device, match } = pickDevice({ deviceId: live.deviceId, label: savedLabel ?? '' }, lista.devices)
    if ((match === 'label' || match === 'label-loose') && device) {
      selectLiveInput('device', device.deviceId)
    }
  }, [lista, live.deviceId, live.status, savedLabel])

  async function permitir() {
    setError(null)
    try {
      const stream = await openAudioDevice(null)
      for (const pista of stream.getTracks()) pista.stop()
      setLista(await listDevices('audioinput'))
    } catch (e) {
      setError(explainMediaError(e, 'microphone'))
    }
  }

  const valor = live.deviceId ?? 'default'
  const conectado = lista.devices.some((d) => d.deviceId === valor)

  return (
    <>
      <select
        className="source-select wide"
        value={conectado ? valor : ''}
        onChange={(e) => selectLiveInput('device', e.target.value === 'default' ? null : e.target.value)}
        disabled={live.status === 'requesting'}
      >
        {!conectado && (
          <option value="">{savedLabel ? `${savedLabel} (no conectado)` : 'Elige una entrada'}</option>
        )}
        {lista.devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || 'Entrada sin nombre'}
          </option>
        ))}
      </select>
      {!lista.labelsKnown && lista.devices.length > 0 && (
        <button className="add-effect-btn" onClick={() => void permitir()}>
          Permitir para ver los nombres
        </button>
      )}
      {error && <p className="hint no-margin warn-hint">{error}</p>}
    </>
  )
}

/**
 * Nivel de la entrada. Escribe en el DOM desde el reloj central, como el
 * contador de fps: repintarlo por React sesenta veces por segundo sería medir
 * el propio repintado.
 */
function LiveMeter() {
  const barra = useRef<HTMLDivElement>(null)
  useTick(() => {
    if (!barra.current) return
    // Raíz del RMS: un medidor lineal se queda casi vacío con música normal.
    const nivel = Math.min(100, Math.sqrt(audioEngine.readLevel()) * 140)
    barra.current.style.width = `${nivel.toFixed(1)}%`
  })
  return (
    <div className="live-meter" title="Nivel de la entrada">
      <div className="live-meter-fill" ref={barra} />
    </div>
  )
}
