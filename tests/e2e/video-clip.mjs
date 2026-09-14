/**
 * El sub-bucle del vídeo: se repite un TRAMO, no el clip entero.
 *
 * Los tests de Vitest comprueban la aritmética (`videoTime.ts`), pero lo que de
 * verdad puede romperse está aquí: que el motor coloque el elemento `<video>` en
 * el instante que dice esa cuenta, que espere a que el fotograma esté decodificado
 * y que el bucle padre del audio siga siendo el origen. Nada de eso da un error
 * si falla — simplemente se ve material de fuera del tramo.
 *
 * Se fabrica un vídeo donde CADA SEGUNDO es de un color distinto, así que un
 * fotograma dice por sí solo de qué parte del clip viene. Con el tramo puesto en
 * el segundo 1, cualquier otro color es un fallo.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/video-clip.mjs 5199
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

  // --- Sin tramo: el vídeo entero, cada segundo su color ------------------
  const entero = []
  for (const t of [0.5, 1.5, 2.5, 3.5]) entero.push(cual(await colorEn(t)))
  check(
    'sin tramo se recorre el vídeo entero',
    new Set(entero).size >= 3,
    entero.join(' → '),
  )

  // --- Con tramo en el segundo 1: solo el verde ---------------------------
  await pagina.evaluate(() => {
    const store = window.__store
    const id = store.getState().layers[0].id
    store.getState().setClip(id, { start: 1.15, length: 0.7, unit: 'seconds' })
  })

  const dentro = []
  for (const t of [0, 0.3, 0.7, 1.1, 2.4, 5.9, 11.2]) dentro.push(cual(await colorEn(t)))
  check(
    'con tramo, TODO el bucle sale del tramo elegido',
    dentro.every((c) => c === 'verde'),
    dentro.join(' → '),
  )

  // --- La longitud en compases sale del tempo ------------------------------
  // 1/4 de compás a 120 BPM (compás de 2 s) = 0,5 s. Con el tramo desde 2,15
  // toca el azul y solo el azul.
  await pagina.evaluate(() => {
    const store = window.__store
    const id = store.getState().layers[0].id
    store.getState().setClip(id, { start: 2.15, length: 0.25, unit: 'bars' })
  })
  const enCompases = []
  for (const t of [0, 0.4, 1.3, 3.7]) enCompases.push(cual(await colorEn(t)))
  check(
    'la longitud en compases se resuelve con el tempo',
    enCompases.every((c) => c === 'azul'),
    enCompases.join(' → '),
  )

  // --- El bucle del audio es el ORIGEN del tramo --------------------------
  //
  // Se compara el caso con bucle contra el mismo SIN bucle, en vez de exigir un
  // color concreto: con el bucle padre empezando en el segundo 10, el instante
  // 10+x tiene que verse igual que el instante 0+x sin bucle. Eso es justo la
  // definición de "el arranque del bucle es el origen del tramo".
  //
  // OJO con qué tramo se elige para esto: el WebM que graba MediaRecorder lleva
  // pocos fotogramas clave, así que buscar a un instante pegado a un cambio de
  // color cae en el fotograma clave anterior y el color sale inestable. El tramo
  // de aquí está bien metido dentro de una franja de color, igual que los de
  // arriba — si se acerca a un borde, el test empieza a fallar sin que nada esté
  // roto.
  await pagina.evaluate(() => {
    const store = window.__store
    const id = store.getState().layers[0].id
    store.getState().setClip(id, { start: 1.15, length: 0.7, unit: 'seconds' })
    store.setState({ loopEnabled: false, loopStart: 0, loopEnd: null })
  })
  const desplazamientos = [0, 0.2, 0.9, 3.4]
  const sinBucle = []
  for (const x of desplazamientos) sinBucle.push(cual(await colorEn(x)))

  await pagina.evaluate(() => {
    window.__store.setState({ loopEnabled: true, loopStart: 10, loopEnd: 20 })
  })
  const conBucle = []
  for (const x of desplazamientos) conBucle.push(cual(await colorEn(10 + x)))

  check(
    'el tramo cuelga del arranque del bucle del audio',
    conBucle.join('|') === sinBucle.join('|'),
    `con bucle: ${conBucle.join(' → ')} · sin bucle: ${sinBucle.join(' → ')}`,
  )
  // --- Limpieza -----------------------------------------------------------
  // El proyecto activo se queda como estaba: si no, la capa de vídeo (con una
  // url `blob:` ya muerta) y el bucle quedan guardados y el siguiente test se
  // los encuentra puestos.
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
    store.setState({ loopEnabled: false, loopStart: 0, loopEnd: null })
  })
  await pagina.waitForTimeout(800) // que el autoguardado escriba la limpieza
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el vídeo repite el tramo elegido, dentro del bucle del audio')
