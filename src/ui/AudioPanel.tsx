import { t } from '../i18n'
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
import { StemsSection } from './StemsSection'
import './live.css'

/**
 * The Audio panel: where whatever moves the scene comes from.
 *
 * Two sources that do not mix (Hugo's decision): the usual **file**, or a
 * **live** input — a browser tab, the whole computer's sound, or a microphone /
 * interface / virtual device. The hidden file input stays in `App.tsx`: the
 * tests look for it by its selector.
 */
export function AudioPanel({ onLoadFile }: { onLoadFile: () => void }) {
  const audioSource = useStore((s) => s.audioSource)
  const isExporting = useStore((s) => s.isExporting)

  return (
    <section className="group">
      <h2>{t('Audio')}</h2>
      {/* Mientras se graba no se cambia de fuente: la grabación va con la que había. */}
      <div className="container-selector">
        <button
          className={`container-btn ${audioSource === 'file' ? 'active' : ''}`}
          onClick={() => setAudioSource('file')}
          disabled={isExporting}
        >
          {t('Fichero')}
        </button>
        <button
          className={`container-btn ${audioSource === 'live' ? 'active' : ''}`}
          onClick={() => setAudioSource('live')}
          disabled={isExporting}
        >
          {t('En directo')}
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
        🎵 {audioName ? t('Cambiar audio') : t('Cargar MP3')}
      </button>
      {audioName && <p className="filename">{audioName}</p>}

      {/*
        Auto-gain was working without showing up anywhere: it corrected how
        every effect reacted and there was no way to know by how much, nor to
        turn it off. A setting that changes the result and can neither be seen
        nor disabled is indistinguishable from a bug.
      */}
      <label
        className="check-row"
        title={t('Iguala cuánto reaccionan los efectos entre temas de volumen distinto. No cambia el volumen al que suena la música.')}
      >
        <input type="checkbox" checked={autoGain} onChange={(e) => setAutoGain(e.target.checked)} />
        <span>{t('Igualar volumen entre temas')}</span>
      </label>
      {/* A track or a measurement is enough: hanging this off the file name
          hid the figure whenever the audio is loaded by any route that does
          not fill it in. */}
      {(audioName || trackLufs !== null) && (
        <p className="hint no-margin">
          {trackLufs === null
            ? t('Midiendo la sonoridad…')
            : autoGain
              ? t('{0} LUFS · corrigiendo {1}{2} dB', trackLufs.toFixed(1), correccionDb >= 0 ? '+' : '', correccionDb.toFixed(1))
              : t('{0} LUFS · sin corregir', trackLufs.toFixed(1))}
          {autoGain && Math.abs(correccionDb) >= 12 && t(' (al tope)')}
        </p>
      )}

      {/*
        With Bluetooth headphones the sound arrives ~150-250 ms late and the
        image runs ahead of the beat. This makes the image wait. It belongs to
        the MACHINE: it is saved in the browser, not in the project, and it does
        not change the exported video (there image and sound travel together in
        the file).
      */}
      <div className="effect-param">
        <div className="slider-row">
          <span>{t('Latencia del equipo')}</span>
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
            ? t('La imagen espera {0} ms al sonido. No cambia el vídeo exportado.', deviceLatencyMs)
            : t('Si con auriculares Bluetooth la imagen se adelanta al golpe, súbelo hasta que cuadren (suele ser 150-250 ms).')}
        </p>
      </div>

      {audioName && <StemsSection key={audioName} />}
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
        ? t('Elige en el selector de Chrome qué compartir y marca que se comparta el audio.')
        : t('Abriendo la entrada…')
      : live.kind === 'display'
        ? t('Parado. Al activar, Chrome te deja elegir una pestaña (YouTube, por ejemplo), una ventana o la pantalla entera con el sonido del sistema.')
        : t('Parado.')

  return (
    <>
      <label className="field-label">{t('Qué escuchar')}</label>
      <select
        className="source-select wide"
        value={live.kind}
        onChange={(e) => selectLiveInput(e.target.value as LiveKind, live.deviceId)}
        disabled={pidiendo}
      >
        <option value="display">{t('Pestaña, ventana o todo el ordenador')}</option>
        <option value="device">{t('Micrófono, interfaz o dispositivo virtual')}</option>
      </select>

      {live.kind === 'device' && <DeviceSelect />}

      <button
        className={`load-btn live-toggle ${activa ? 'on' : ''}`}
        onClick={() => (activa ? stopLiveAudio() : void startLiveAudio())}
        disabled={pidiendo || (isExporting && !activa)}
      >
        {activa ? t('■ Parar') : pidiendo ? t('Abriendo…') : t('● Activar')}
      </button>
      <p className="hint no-margin">{estado}</p>
      {live.error && <p className="hint no-margin warn-hint">{live.error}</p>}
      {activa && <LiveMeter />}

      <div className="effect-param">
        <div className="slider-row">
          <span>{t('Sensibilidad')}</span>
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
        {t('Cuánto reaccionan los efectos a la entrada. No cambia lo que suena: el directo nunca sale por los altavoces desde aquí.')}
      </p>

      <details className="live-guide">
        <summary>{t('¿Cómo meto el sonido de Ableton o de Spotify?')}</summary>
        <p>
          <b>{t('Lo más fácil:')}</b> {t('«Pestaña, ventana o todo el ordenador» y, en el selector de Chrome, elige la pantalla entera con «Compartir el audio del sistema». La primera vez macOS pide permiso en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del sistema.')}
        </p>
        <p>
          <b>{t('Con un dispositivo virtual')}</b> {t('(lo más fiable para un DAW): instala BlackHole 2ch, pon la salida de Ableton en BlackHole y elígelo aquí en «Micrófono, interfaz o dispositivo virtual». Para seguir oyéndolo, crea en Configuración de Audio MIDI un dispositivo de salida múltiple con tus altavoces y BlackHole. En Windows, lo mismo con VB-Cable.')}
        </p>
      </details>
    </>
  )
}

/** The audio inputs that are connected, with their name once permission exists. */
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
    Finding the saved device again. The id changes between computers and when
    site data is cleared, but the name does not: if only the name matches, the
    new id is adopted. Only while the input is stopped, so it is not reopened on
    its own.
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
          <option value="">{savedLabel ? t('{0} (no conectado)', savedLabel) : t('Elige una entrada')}</option>
        )}
        {lista.devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || t('Entrada sin nombre')}
          </option>
        ))}
      </select>
      {!lista.labelsKnown && lista.devices.length > 0 && (
        <button className="add-effect-btn" onClick={() => void permitir()}>
          {t('Permitir para ver los nombres')}
        </button>
      )}
      {error && <p className="hint no-margin warn-hint">{error}</p>}
    </>
  )
}

/**
 * The input's level. It writes to the DOM from the central clock, like the fps
 * counter: repainting it through React sixty times a second would be measuring
 * the repaint itself.
 */
function LiveMeter() {
  const barra = useRef<HTMLDivElement>(null)
  useTick(() => {
    if (!barra.current) return
    // Square root of the RMS: a linear meter stays nearly empty with normal music.
    const nivel = Math.min(100, Math.sqrt(audioEngine.readLevel()) * 140)
    barra.current.style.width = `${nivel.toFixed(1)}%`
  })
  return (
    <div className="live-meter" title={t('Nivel de la entrada')}>
      <div className="live-meter-fill" ref={barra} />
    </div>
  )
}
