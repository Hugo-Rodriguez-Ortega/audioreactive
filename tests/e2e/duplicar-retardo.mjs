/**
 * Retardo escalonado de «Duplicar» (2026-09-19, punto 4 del plan).
 *
 * Con el vídeo de cuatro colores (uno por segundo) y tres columnas de copias,
 * se renderiza por el camino del EXPORT —fotograma a fotograma, con el vídeo
 * buscado en cada instante— y se mira el color del centro de cada columna:
 *
 *  - sin retardo, las tres columnas enseñan lo mismo;
 *  - con retardo, la primera enseña el presente y cada columna un momento
 *    anterior (colores distintos);
 *  - el pasado se guarda: un salto del reloj lo vacía y, mientras se rellena,
 *    las copias enseñan el presente en vez de un hueco.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/duplicar-retardo.mjs 5199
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
    // Encoded frame by frame, so each colour starts exactly on its second
    // (MediaRecorder timestamps depend on how busy the machine is).
    const { Output, WebMOutputFormat, BufferTarget, CanvasSource, QUALITY_HIGH } = await import(
      '/@id/mediabunny'
    )
    const target = new BufferTarget()
    const output = new Output({ format: new WebMOutputFormat(), target })
    const fuente = new CanvasSource(lienzo, { codec: 'vp8', bitrate: QUALITY_HIGH })
    output.addVideoTrack(fuente, { frameRate: 30 })
    await output.start()
    for (let f = 0; f < COLORES.length * 30; f++) {
      ctx.fillStyle = `rgb(${COLORES[Math.floor(f / 30)].rgb.join(',')})`
      ctx.fillRect(0, 0, 160, 160)
      await fuente.add(f / 30, 1 / 30)
    }
    await output.finalize()

    const blob = new Blob([target.buffer], { type: 'video/webm' })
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

  // --- Montaje: Duplicar 3×1, a tamaño completo de cada casilla --------------
  const fx = await pagina.evaluate(async () => {
    const s = window.__store.getState()
    const capa = s.layers[0].id
    s.selectLayer(capa)
    s.addEffect('duplicate')
    const id = window.__store.getState().layers[0].effects[0].id
    const st = window.__store.getState()
    st.setParamBase(id, 'columns', 3)
    st.setParamBase(id, 'rows', 1)
    await new Promise((r) => setTimeout(r, 400))
    return id
  })

  /**
   * Renderiza como el export, de `desde` a `hasta`, y devuelve el color del
   * centro de cada columna en el último fotograma.
   */
  const columnasTras = (desde, hasta) =>
    pagina.evaluate(
      async ([desde, hasta]) => {
        const engine = window.__engine
        window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
        engine.beginOffline(1, desde)
        try {
          const dt = 1 / 30
          for (let t = desde; t <= hasta + 1e-6; t += dt) {
            await engine.seekVideos(t)
            engine.renderFrame(dt, t)
          }
          const c = engine.app.canvas
          const g = document.createElement('canvas')
          g.width = c.width
          g.height = c.height
          const gx = g.getContext('2d')
          gx.drawImage(c, 0, 0)
          const y = Math.floor(c.height / 2)
          return [1, 3, 5].map((k) => Array.from(gx.getImageData(Math.floor((c.width * k) / 6), y, 1, 1).data.slice(0, 3)))
        } finally {
          engine.endOffline()
          window.__audio.setFrozenSpectrum(null)
        }
      },
      [desde, hasta],
    )

  // --- Sin retardo: las tres columnas iguales ----------------------------------
  const sin = (await columnasTras(3.0, 3.5)).map(cual)
  check('sin retardo, las tres columnas enseñan lo mismo', sin[0] === sin[1] && sin[1] === sin[2], sin.join(' · '))

  // --- Con retardo de 1 s ------------------------------------------------------
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'delay', 1), fx)
  await pagina.waitForTimeout(200)
  const con = (await columnasTras(0, 3.5)).map(cual)
  check('con retardo, la primera columna es el presente', con[0] === sin[0], `${con[0]} vs ${sin[0]}`)
  check(
    'y cada columna enseña un momento anterior',
    con[0] !== con[1] && con[1] !== con[2] && con[0] !== con[2],
    con.join(' · '),
  )

  // --- Tras un salto, mientras el anillo se rellena, el presente ---------------
  const trasSalto = (await columnasTras(0.5, 0.6)).map(cual)
  check(
    'recién saltado, las copias enseñan el presente y no un hueco',
    trasSalto.every((c) => c === trasSalto[0] && !c.startsWith('otro')),
    trasSalto.join(' · '),
  )

  // --- Hacia la derecha ← -----------------------------------------------------
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'delayDir', 1), fx)
  await pagina.waitForTimeout(200)
  const alReves = (await columnasTras(0, 3.5)).map(cual)
  check('en la dirección contraria, el presente pasa a la derecha', alReves[2] === sin[0] && alReves[0] === con[2], alReves.join(' · '))
  // --- «Copia a copia»: un momento distinto por copia, en orden de lectura ----
  // Pedido por Hugo el 2026-09-19. Con 2×2 y retardo de 1 s, las cuatro copias
  // tienen que enseñar cuatro momentos seguidos: el presente y tres anteriores.
  const copias = await pagina.evaluate(
    async ([id]) => {
      const st = window.__store.getState()
      st.setParamBase(id, 'columns', 2)
      st.setParamBase(id, 'rows', 2)
      st.setParamBase(id, 'delayDir', 4)
      st.setParamBase(id, 'delay', 1)
      await new Promise((r) => setTimeout(r, 300))
      const engine = window.__engine
      window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
      engine.beginOffline(1, 0)
      try {
        const dt = 1 / 30
        for (let t = 0; t <= 3.5 + 1e-6; t += dt) {
          await engine.seekVideos(t)
          engine.renderFrame(dt, t)
        }
        const c = engine.app.canvas
        const g = document.createElement('canvas')
        g.width = c.width
        g.height = c.height
        const gx = g.getContext('2d')
        gx.drawImage(c, 0, 0)
        // El centro de cada casilla de la rejilla 2×2, en orden de lectura.
        return [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ].map(([fx, fy]) =>
          Array.from(
            gx.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data.slice(0, 3),
          ),
        )
      } finally {
        engine.endOffline()
        window.__audio.setFrozenSpectrum(null)
      }
    },
    [fx],
  )
  const nombres = copias.map(cual)
  // Se comparan copias CONSECUTIVAS y no el conjunto entero: el vídeo de prueba
  // dura menos de cuatro segundos y se repite, así que la cuarta copia puede
  // caer en el mismo color que la primera sin que eso sea un fallo.
  check(
    '«copia a copia»: cada copia enseña un momento distinto de la anterior',
    nombres[0] !== nombres[1] && nombres[1] !== nombres[2] && nombres[2] !== nombres[3],
    nombres.join(' · '),
  )
  check(
    'y la primera es el presente',
    nombres[0] === sin[0],
    `${nombres[0]} vs ${sin[0]}`,
  )
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
