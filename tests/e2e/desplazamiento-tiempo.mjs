/**
 * «Desplazamiento de tiempo»: un mapa decide de qué momento se lee cada píxel
 * (nota de Hugo del 2026-09-19, el *time displacement* de After Effects).
 *
 * Con un vídeo que cambia de color cada segundo y un mapa lineal, la imagen
 * tiene que salir PARTIDA: un lado enseña el presente y el otro un color de
 * antes. Se comprueba además que el mapa se invierte, que sin retraso no pasa
 * nada y que el resultado es el mismo en el mismo instante (determinista, que
 * es lo que hace que el export coincida con la vista previa).
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/desplazamiento-tiempo.mjs 5199
 */

import { chromium } from 'playwright'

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
  return dist < 100 ? mejor : `otro(${rgb.join(',')})`
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') erroresConsola.push(m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })

  // Vídeo de prueba: un color por segundo, repintado para que haya fotogramas.
  const duracion = await pagina.evaluate(async (COLORES) => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 160
    lienzo.height = 160
    const ctx = lienzo.getContext('2d')
    const trozos = []
    const rec = new MediaRecorder(lienzo.captureStream(30), { mimeType: 'video/webm' })
    rec.ondataavailable = (e) => e.data.size && trozos.push(e.data)
    const acabado = new Promise((r) => (rec.onstop = r))
    rec.start()
    for (const c of COLORES) {
      const hasta = performance.now() + 1000
      while (performance.now() < hasta) {
        ctx.fillStyle = `rgb(${c.rgb.join(',')})`
        ctx.fillRect(0, 0, 160, 160)
        await new Promise((r) => requestAnimationFrame(r))
      }
    }
    rec.stop()
    await acabado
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
    const capa = store.getState().addLayer(url, 'colores.webm', 'video')
    store.getState().selectLayer(capa)
    for (let i = 0; i < 80; i++) {
      const d = window.__engine?.videoDuration?.(capa)
      if (d) return d
      await new Promise((r) => setTimeout(r, 100))
    }
    return 0
  }, COLORES)
  check('el vídeo de prueba se carga', duracion > 2, `duración = ${duracion}`)

  const fx = await pagina.evaluate(async () => {
    const s = window.__store.getState()
    s.addEffect('timeDisplace')
    const id = window.__store.getState().layers[0].effects[0].id
    const st = window.__store.getState()
    st.setParamBase(id, 'map', 0)
    st.setParamBase(id, 'delay', 0.5)
    st.setParamBase(id, 'steps', 4)
    st.setParamBase(id, 'angle', 0)
    st.setParamBase(id, 'scale', 1)
    await new Promise((r) => setTimeout(r, 300))
    return id
  })

  /** Los colores de izquierda y derecha en el último fotograma del recorrido. */
  const lados = (hasta) =>
    pagina.evaluate(async (hasta) => {
      const engine = window.__engine
      window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
      engine.beginOffline(1, 0)
      try {
        const dt = 1 / 30
        for (let t = 0; t <= hasta + 1e-6; t += dt) {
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
        const leer = (fx) => Array.from(gx.getImageData(Math.floor(c.width * fx), y, 1, 1).data.slice(0, 3))
        return { izq: leer(0.12), der: leer(0.88) }
      } finally {
        engine.endOffline()
        window.__audio.setFrozenSpectrum(null)
      }
    }, hasta)

  const partida = await lados(3.4)
  const nIzq = cual(partida.izq)
  const nDer = cual(partida.der)
  check('con el mapa lineal, los dos lados enseñan momentos distintos', nIzq !== nDer, `${nIzq} · ${nDer}`)

  // Invertir el mapa intercambia los lados.
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'invert', 1), fx)
  await pagina.waitForTimeout(200)
  const alReves = await lados(3.4)
  check(
    'invertir el mapa cambia los lados de sitio',
    cual(alReves.izq) === nDer && cual(alReves.der) === nIzq,
    `${cual(alReves.izq)} · ${cual(alReves.der)}`,
  )

  // Sin escalones no hay desplazamiento: la imagen entera es el presente.
  await pagina.evaluate((id) => {
    const st = window.__store.getState()
    st.setParamBase(id, 'invert', 0)
    st.setParamBase(id, 'mix', 0)
  }, fx)
  await pagina.waitForTimeout(200)
  const sinMezcla = await lados(3.4)
  check(
    'con la mezcla a 0 se ve solo el presente',
    cual(sinMezcla.izq) === cual(sinMezcla.der),
    `${cual(sinMezcla.izq)} · ${cual(sinMezcla.der)}`,
  )

  // Determinista: el mismo instante, el mismo fotograma.
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'mix', 1), fx)
  await pagina.waitForTimeout(200)
  const a = await lados(3.4)
  const b = await lados(3.4)
  check(
    'el mismo instante da el mismo fotograma',
    JSON.stringify(a) === JSON.stringify(b),
    `${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
