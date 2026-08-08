/**
 * El efecto «Velocidad»: el vídeo va más rápido o más lento, y la posición
 * sigue siendo una FUNCIÓN del tiempo de canción.
 *
 * Lo segundo es lo que de verdad se vigila. Con velocidad variable, la posición
 * es la integral de la velocidad; si el motor la acumulara fotograma a
 * fotograma, el scrub, el export y la preview se separarían sin dar ningún
 * error. El mapa de tiempo precalculado es la respuesta, y este test comprueba
 * sus tres promesas: mismo instante → mismo fotograma; llegar por otro camino
 * no cambia nada; y el efecto apagado es EXACTAMENTE la identidad.
 *
 * Se usa el vídeo de colores (cada segundo, un color): un fotograma dice por sí
 * solo qué instante del clip se está viendo, así que «va al doble» se comprueba
 * mirando qué color sale.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/video-speed.mjs 5199
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

const COLORES = [
  { nombre: 'rojo', rgb: [220, 30, 30] },
  { nombre: 'verde', rgb: [30, 200, 60] },
  { nombre: 'azul', rgb: [40, 70, 230] },
  { nombre: 'amarillo', rgb: [230, 210, 40] },
]

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const pagina = await navegador.newPage({ viewport: { width: 1200, height: 800 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  // --- El vídeo de cuatro segundos, un color por segundo ------------------
  const duracion = await pagina.evaluate(async (COLORES) => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 160
    lienzo.height = 160
    const ctx = lienzo.getContext('2d')
    const trozos = []
    const rec = new MediaRecorder(lienzo.captureStream(30), { mimeType: 'video/webm' })
    rec.ondataavailable = (e) => e.data.size && trozos.push(e.data)
    const fin = new Promise((r) => (rec.onstop = r))
    rec.start()
    for (const c of COLORES) {
      ctx.fillStyle = `rgb(${c.rgb.join(',')})`
      ctx.fillRect(0, 0, 160, 160)
      await new Promise((r) => setTimeout(r, 1000))
    }
    rec.stop()
    await fin
    const url = URL.createObjectURL(new Blob(trozos, { type: 'video/webm' }))

    const store = window.__store
    store.setState({
      format: { id: 't', label: 't', width: 160, height: 160 },
      canvasColor: '#000000',
      tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false },
      loopEnabled: false,
      loopStart: 0,
      loopEnd: null,
    })
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
    store.getState().addLayer(url, 'colores.webm', 'video')

    const id = store.getState().layers[0].id
    for (let i = 0; i < 60; i++) {
      const d = window.__engine?.videoDuration(id) ?? 0
      if (d > 0) return d
      await new Promise((r) => setTimeout(r, 100))
    }
    return 0
  }, COLORES)

  check('el vídeo de prueba se carga', duracion > 3, `duración = ${duracion}`)

  /** Pone el mando de velocidad y espera a que el mapa esté construido. */
  const ponVelocidad = (rate, mod = null) =>
    pagina.evaluate(
      async ({ rate, mod }) => {
        const store = window.__store
        const capa = store.getState().layers[0]
        const mando = {
          // v10: el estado de un mando es una unión discriminada. Este test
          // escribe en el store a mano, saltándose la normalización que
          // completa lo que llega de un fichero, así que el discriminante hay
          // que ponerlo aquí.
          kind: 'number',
          base: rate,
          mod: mod ?? {
            kind: 'audio',
            amount: 0,
            band: { low: 20, high: 20000 },
            shape: {
              mode: 'follow',
              gain: 1,
              attack: 20,
              release: 180,
              curve: 1.6,
              threshold: 0,
            },
          },
        }
        store.setState({
          layers: [
            {
              ...capa,
              effects: [
                { id: 'fxV', type: 'speed', enabled: true, params: { rate: mando } },
              ],
            },
          ],
        })
        await window.__engine.timeMapsReady()
      },
      { rate, mod },
    )

  const colorEn = (songTime) =>
    pagina.evaluate(async (songTime) => {
      const engine = window.__engine
      window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
      engine.beginOffline(1, songTime)
      try {
        // Los saltos de este test son GRANDES y al azar (el export real avanza
        // de 1/30 en 1/30), y `seekVideos` lleva un plazo de seguridad de
        // 300 ms: con la máquina cargada, un salto gordo puede agotarlo y
        // dejar el fotograma anterior en pantalla. Se reintenta hasta que el
        // vídeo está de verdad donde se le pidió — si el primer seek llegó,
        // las vueltas siguientes no hacen nada.
        for (let i = 0; i < 6; i++) {
          await engine.seekVideos(songTime)
          await new Promise((r) => setTimeout(r, 80))
        }
        engine.renderFrame(1 / 30, songTime)
        const g = document.createElement('canvas')
        g.width = g.height = 1
        const gx = g.getContext('2d')
        gx.drawImage(engine.app.canvas, 0, 0, 1, 1)
        return [...gx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
      } finally {
        engine.endOffline()
        window.__audio.setFrozenSpectrum(null)
      }
    }, songTime)

  const cual = (rgb) => {
    let mejor = null
    let dist = Infinity
    for (const c of COLORES) {
      const d = Math.hypot(rgb[0] - c.rgb[0], rgb[1] - c.rgb[1], rgb[2] - c.rgb[2])
      if (d < dist) {
        dist = d
        mejor = c.nombre
      }
    }
    return dist < 90 ? mejor : `otro(${rgb.join(',')})`
  }
  const hash = (rgb) => createHash('sha256').update(rgb.join(',')).digest('hex')

  // --- 1 · Velocidad +1 octava: el vídeo va al DOBLE ----------------------
  // En el instante t se ve el fotograma 2t. Instantes elegidos lejos de los
  // bordes de color (MediaRecorder los desplaza unas décimas) y SIEMPRE por
  // debajo del tercer segundo: la duración del vídeo grabado varía entre ~3 y
  // ~4 s según la tanda, y un fotograma pedido más allá del final da la vuelta
  // y sale del color equivocado sin que nada esté roto.
  await ponVelocidad(1)
  const v1 = await colorEn(0.35)
  check('a +1 octava, el segundo 0,35 enseña el fotograma 0,7', cual(v1) === 'rojo', cual(v1))
  const v2 = await colorEn(0.7)
  check('a +1 octava, el segundo 0,7 enseña el fotograma 1,4', cual(v2) === 'verde', cual(v2))
  const v3 = await colorEn(1.3)
  check('a +1 octava, el segundo 1,3 enseña el fotograma 2,6', cual(v3) === 'azul', cual(v3))

  // --- 2 · Velocidad −1 octava: a la MITAD --------------------------------
  await ponVelocidad(-1)
  const m1 = await colorEn(3)
  check('a −1 octava, el segundo 3 enseña el fotograma 1,5', cual(m1) === 'verde', cual(m1))
  const m2 = await colorEn(5)
  check('a −1 octava, el segundo 5 enseña el fotograma 2,5', cual(m2) === 'azul', cual(m2))

  // --- 3 · A cero, la IDENTIDAD exacta ------------------------------------
  await ponVelocidad(0)
  const n1 = await colorEn(2.5)
  check('a 0, el vídeo va a su velocidad natural', cual(n1) === 'azul', cual(n1))

  // --- 4 · Determinismo con el mando modulado por un LFO ------------------
  // La promesa central: el mismo instante da el mismo fotograma, se llegue
  // como se llegue. Con el LFO moviendo la velocidad, cualquier acumulación
  // oculta rompería esto.
  await pagina.evaluate(() => {
    window.__store.setState({
      lfos: [
        {
          id: 'lfoV',
          name: 'LFO 1',
          wave: 'sine',
          sync: true,
          division: 1,
          hz: 0.5,
          phase: 0,
          bipolar: true,
        },
      ],
    })
  })
  await ponVelocidad(0, { kind: 'lfo', amount: 50, lfoId: 'lfoV' })

  const directo = hash(await colorEn(6.4))
  // Un desvío: dibujar otros instantes por medio y volver a pedir el mismo.
  await colorEn(1.1)
  await colorEn(9.7)
  const trasDesvio = hash(await colorEn(6.4))
  check('modulado por LFO, el mismo instante da el mismo fotograma', directo === trasDesvio)

  // Y una pasada secuencial tipo export termina donde la consulta directa.
  const secuencial = await pagina.evaluate(async () => {
    const engine = window.__engine
    window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
    engine.beginOffline(1, 5)
    try {
      const dt = 1 / 30
      for (let i = 0; i <= 42; i++) {
        await engine.seekVideos(5 + i * dt)
        engine.renderFrame(dt, 5 + i * dt)
      }
      const g = document.createElement('canvas')
      g.width = g.height = 1
      const gx = g.getContext('2d')
      gx.drawImage(engine.app.canvas, 0, 0, 1, 1)
      return [...gx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  })
  // 5 + 42/30 = 6.4: el último fotograma de la pasada ES el instante 6.4.
  check(
    'una pasada secuencial tipo export termina en el mismo fotograma',
    hash(secuencial) === directo,
    `secuencial ${secuencial.join(',')}`,
  )

  // --- 5 · Modulado por el SONIDO: el mapa sale del espectrograma ----------
  // Un tono continuo y fuerte en una banda concreta: la señal de esa banda
  // satura enseguida, así que la velocidad sube muy por encima de la natural.
  // No se asevera un multiplicador exacto (depende de cuánta energía reparte
  // la FFT por los bins vecinos): se asevera lo que no puede fallar — que el
  // vídeo va CLARAMENTE adelantado respecto a la identidad, y que sigue
  // siendo determinista.
  await pagina.evaluate(async () => {
    // WAV PCM de 8 s con un tono de 440 Hz, fabricado a mano.
    const sr = 44100
    const n = sr * 8
    const buf = new ArrayBuffer(44 + n * 2)
    const dv = new DataView(buf)
    const escribir = (off, texto) => {
      for (let i = 0; i < texto.length; i++) dv.setUint8(off + i, texto.charCodeAt(i))
    }
    escribir(0, 'RIFF')
    dv.setUint32(4, 36 + n * 2, true)
    escribir(8, 'WAVEfmt ')
    dv.setUint32(16, 16, true)
    dv.setUint16(20, 1, true) // PCM
    dv.setUint16(22, 1, true) // mono
    dv.setUint32(24, sr, true)
    dv.setUint32(28, sr * 2, true)
    dv.setUint16(32, 2, true)
    dv.setUint16(34, 16, true)
    escribir(36, 'data')
    dv.setUint32(40, n * 2, true)
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / sr) * 29000, true)
    }
    window.__audio.loadFile(new Blob([buf], { type: 'audio/wav' }))
    // Esperar a que el store publique la duración (la lee la barra de
    // transporte de los metadatos): es parte de la clave del mapa.
    for (let i = 0; i < 100; i++) {
      if (window.__store.getState().duration > 7) return
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('el WAV no publicó su duración')
  })

  await ponVelocidad(0, {
    kind: 'audio',
    amount: 100,
    band: { low: 380, high: 520 },
    shape: { mode: 'follow', gain: 2, attack: 20, release: 180, curve: 1, threshold: 0 },
  })

  const conAudio = await colorEn(0.55)
  check(
    'modulado por el sonido, el vídeo va claramente adelantado',
    cual(conAudio) !== 'rojo' && !cual(conAudio).startsWith('otro'),
    cual(conAudio),
  )
  const otraVez = hash(await colorEn(0.55))
  check('y sigue siendo determinista', otraVez === hash(conAudio))

  // --- 6 · Quitar el efecto lo deja todo como estaba ----------------------
  await pagina.evaluate(async () => {
    const store = window.__store
    const capa = store.getState().layers[0]
    store.setState({ layers: [{ ...capa, effects: [] }] })
  })
  check('sin el efecto, el segundo 2,5 vuelve a ser el fotograma 2,5', cual(await colorEn(2.5)) === 'azul')

  // --- Limpieza -----------------------------------------------------------
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
    store.setState({ loopEnabled: false, loopStart: 0, loopEnd: null, duration: 0 })
    window.__audio.clear()
  })
  await pagina.waitForTimeout(800)
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  la velocidad del vídeo va por el mapa de tiempo y sigue siendo determinista')
