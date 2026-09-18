/**
 * Bucle de ida y vuelta (A→B→A) en un vídeo (2026-09-18).
 *
 * Con un vídeo de cuatro segundos, un color por segundo (rojo, verde, azul,
 * amarillo), se comprueba lo que ve el EXPORT —fotograma exacto, con
 * `seekVideos`—: pasado el final, el vídeo vuelve hacia atrás en vez de saltar
 * al rojo. Y se MIDE lo que cuesta la vuelta en la vista previa, que no puede
 * reproducir hacia atrás y busca cada fotograma: si una búsqueda tarda más que
 * un fotograma, la vuelta irá a tirones.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/video-pingpong.mjs 5199
 */

import { chromium } from 'playwright'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

/** Los cuatro colores del vídeo, uno por segundo. */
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
  // Sin esto, Chromium sin cabeza no decodifica el WebM que acaba de grabar.
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const pagina = await navegador.newPage({ viewport: { width: 1200, height: 800 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })

  // --- Fabricar el vídeo de cuatro segundos -------------------------------
  const duracion = await pagina.evaluate(async (COLORES) => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 160
    lienzo.height = 160
    const ctx = lienzo.getContext('2d')
    const flujo = lienzo.captureStream(30)
    const trozos = []
    const rec = new MediaRecorder(flujo, { mimeType: 'video/webm' })
    rec.ondataavailable = (e) => e.data.size && trozos.push(e.data)

    const acabado = new Promise((r) => (rec.onstop = r))
    rec.start()
    for (const c of COLORES) {
      ctx.fillStyle = `rgb(${c.rgb.join(',')})`
      ctx.fillRect(0, 0, 160, 160)
      await new Promise((r) => setTimeout(r, 1000))
    }
    rec.stop()
    await acabado

    const blob = new Blob(trozos, { type: 'video/webm' })
    const url = URL.createObjectURL(blob)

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

    // Esperar a que el motor tenga la duración (o sea, los metadatos).
    const id = store.getState().layers[0].id
    for (let i = 0; i < 60; i++) {
      const d = window.__engine?.videoDuration(id) ?? 0
      if (d > 0) return d
      await new Promise((r) => setTimeout(r, 100))
    }
    return 0
  }, COLORES)

  check('el vídeo de prueba se carga y da su duración', duracion > 3, `duración = ${duracion}`)

  /** Color medio del lienzo tras colocar el vídeo en un instante de canción. */
  const colorEn = (songTime) =>
    pagina.evaluate(async (songTime) => {
      const engine = window.__engine
      window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
      engine.beginOffline(1, songTime)
      try {
        // Reintentos: los saltos del test son grandes y el plazo de seguridad
        // de `seekVideos` (300 ms) puede agotarse con la máquina cargada,
        // dejando el fotograma anterior. Si el seek llegó, no hacen nada.
        for (let i = 0; i < 6; i++) {
          await engine.seekVideos(songTime)
          await new Promise((r) => setTimeout(r, 80))
        }
        engine.renderFrame(1 / 30, songTime)
        const c = engine.app.canvas
        const g = document.createElement('canvas')
        g.width = g.height = 1
        const gx = g.getContext('2d')
        gx.drawImage(c, 0, 0, 1, 1)
        const [r, gg, b] = gx.getImageData(0, 0, 1, 1).data
        return [r, gg, b]
      } finally {
        engine.endOffline()
        window.__audio.setFrozenSpectrum(null)
      }
    }, songTime)

  /** ¿A qué color de los cuatro se parece más? */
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

  // El vídeo grabado no cambia de color justo en cada segundo (MediaRecorder
  // arranca con retraso), así que no se compara con un color supuesto: se
  // compara con lo que da el MISMO vídeo sin ida y vuelta en el instante espejo.
  const d = duracion
  const espejos = [0.5, 1.5, 2.5, 3.5].filter((x) => x < d - 0.1)
  const normal = {}
  for (const x of espejos) normal[x] = cual(await colorEn(x))
  check('el vídeo de prueba tiene varios colores', new Set(Object.values(normal)).size >= 3, JSON.stringify(normal))

  // --- Sin ida y vuelta: al pasar el final vuelve de golpe al principio ----
  check(
    'sin ida y vuelta, pasado el final salta al principio',
    cual(await colorEn(d + 0.5)) === normal[0.5],
  )

  // --- Con ida y vuelta: en d + x se ve lo mismo que en d − x ---------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setPingPong(s.layers[0].id, true)
  })
  const vistos = []
  const esperados = []
  for (const x of espejos) {
    vistos.push(cual(await colorEn(2 * d - x)))
    esperados.push(normal[x])
  }
  check(
    'con ida y vuelta, la vuelta recorre el vídeo al revés',
    vistos.every((c, i) => c === esperados[i]),
    `visto ${vistos.join(' → ')} · esperado ${esperados.join(' → ')}`,
  )
  check(
    'y al acabar la vuelta empieza otra ida',
    cual(await colorEn(2 * d + 0.5)) === normal[0.5],
  )

  // --- El documento lo guarda y deshacer lo quita --------------------------
  const guardado = await pagina.evaluate(() => window.__store.getState().layers[0].pingPong)
  check('el documento guarda la ida y vuelta', guardado === true)
  await pagina.evaluate(() => window.__store.getState().undo())
  const deshecho = await pagina.evaluate(() => window.__store.getState().layers[0].pingPong)
  check('deshacer la quita', deshecho === false)
  await pagina.evaluate(() => window.__store.getState().redo())

  // --- Cuánto cuesta la vuelta en la vista previa ---------------------------
  // 30 búsquedas hacia atrás de 1/30 s, como las haría el motor al volver.
  const ms = await pagina.evaluate(async (d) => {
    const s = window.__store.getState()
    // `views` es privado para TypeScript, no para el navegador.
    const v = window.__engine.views.get(s.layers[0].id)?.video
    if (!v) return null
    v.pause()
    const tiempos = []
    for (let i = 0; i < 30; i++) {
      const objetivo = d - 0.1 - i / 30
      const t0 = performance.now()
      await new Promise((r) => {
        const listo = () => {
          v.removeEventListener('seeked', listo)
          r()
        }
        v.addEventListener('seeked', listo)
        v.currentTime = objetivo
        setTimeout(listo, 1000)
      })
      tiempos.push(performance.now() - t0)
    }
    tiempos.sort((a, b) => a - b)
    return { mediana: tiempos[15], peor: tiempos[29] }
  }, d)
  console.log(`  ·     búsqueda hacia atrás: mediana ${ms?.mediana?.toFixed(1)} ms, peor ${ms?.peor?.toFixed(1)} ms`)
  check('se pudo medir la vuelta', ms !== null)
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
