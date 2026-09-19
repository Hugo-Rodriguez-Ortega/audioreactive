/**
 * Efectos de profundidad (2026-09-19, punto 10 del plan).
 *
 * Una foto sintética (un damero de colores) con un mapa de profundidad
 * INYECTADO —de lejos a la izquierda a cerca a la derecha—, para no descargar
 * el modelo (~50 MB) en cada pasada. Se mide la imagen del camino del export:
 *
 *  - «Recorte por profundidad» deja lo cercano (la derecha) y quita el fondo;
 *  - «Niebla» tiñe lo lejano y no lo cercano;
 *  - «Desenfoque por profundidad» emborrona lo que está fuera de foco;
 *  - «Paralaje» mueve la imagen;
 *  - en una capa que no es foto, el efecto avisa y no hace nada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/profundidad.mjs 5199
 */

import { chromium } from 'playwright'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1000 } })
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

/** Media y varianza del brillo, y el rojo medio, en una franja vertical (0..1) del fotograma exportado. */
const franja = (desde, hasta) =>
  pagina.evaluate(
    async ([desde, hasta]) => {
      const e = window.__engine
      window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
      e.beginOffline(1, 0.5)
      try {
        e.renderFrame(1 / 30, 0.5)
        const c = e.app.canvas
        const g = document.createElement('canvas')
        g.width = c.width
        g.height = c.height
        const x = g.getContext('2d')
        x.drawImage(c, 0, 0)
        const x0 = Math.floor(c.width * desde)
        const w = Math.max(1, Math.floor(c.width * (hasta - desde)))
        const d = x.getImageData(x0, Math.floor(c.height * 0.25), w, Math.floor(c.height * 0.5)).data
        let s = 0
        let s2 = 0
        let r = 0
        const n = d.length / 4
        for (let i = 0; i < d.length; i += 4) {
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3
          s += l
          s2 += l * l
          r += d[i] - (d[i + 1] + d[i + 2]) / 2
        }
        const media = s / n
        return { media, varianza: s2 / n - media * media, rojo: r / n }
      } finally {
        e.endOffline()
        window.__audio.setFrozenSpectrum(null)
      }
    },
    [desde, hasta],
  )

const efecto = async (tipo, mandos = {}) => {
  await pagina.evaluate(
    async ([tipo, mandos]) => {
      const s = window.__store.getState()
      s.layers[0].effects.forEach((e) => s.removeEffect(e.id))
      window.__store.getState().addEffect(tipo)
      const fx = window.__store.getState().layers[0].effects[0].id
      for (const [k, v] of Object.entries(mandos)) window.__store.getState().setParamBase(fx, k, v)
      await new Promise((r) => setTimeout(r, 250))
    },
    [tipo, mandos],
  )
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 320, height: 180 }, canvasColor: '#000000' })
    // La foto: un damero de colores, con detalle fino para que se note el desenfoque.
    const foto = document.createElement('canvas')
    foto.width = 320
    foto.height = 180
    const g = foto.getContext('2d')
    for (let y = 0; y < 180; y += 6) for (let x = 0; x < 320; x += 6) {
      g.fillStyle = (x + y) % 12 ? '#e0e0e0' : '#303060'
      g.fillRect(x, y, 6, 6)
    }
    const url = foto.toDataURL('image/png')
    const capa = s().addLayer(url, 'foto.png', 'image')
    s().selectLayer(capa)
    // El mapa: de 0 (lejos) a la izquierda a 255 (cerca) a la derecha.
    const mapa = document.createElement('canvas')
    mapa.width = 160
    mapa.height = 90
    const m = mapa.getContext('2d')
    const grad = m.createLinearGradient(0, 0, 160, 0)
    grad.addColorStop(0, '#000')
    grad.addColorStop(1, '#fff')
    m.fillStyle = grad
    m.fillRect(0, 0, 160, 90)
    window.__depth.set(s().layers[0].imageUrl, mapa)
    await new Promise((r) => setTimeout(r, 500))
  })

  const sin = { izq: await franja(0.05, 0.25), der: await franja(0.75, 0.95) }

  await efecto('depthKey', { cut: 0.5, softness: 0.02, keep: 0 })
  const rec = { izq: await franja(0.05, 0.25), der: await franja(0.75, 0.95) }
  check('el recorte quita el fondo (izquierda)', rec.izq.media < 5, rec.izq.media.toFixed(1))
  check('y deja lo cercano (derecha)', Math.abs(rec.der.media - sin.der.media) < 5, `${rec.der.media.toFixed(1)} vs ${sin.der.media.toFixed(1)}`)

  await efecto('depthFog', { color: 0xff0000, start: 1, density: 1 })
  const nie = { izq: await franja(0.02, 0.12), der: await franja(0.88, 0.98) }
  check('la niebla tiñe lo lejano', nie.izq.rojo > sin.izq.rojo + 60, `${nie.izq.rojo.toFixed(0)} vs ${sin.izq.rojo.toFixed(0)}`)
  check('y no lo cercano', Math.abs(nie.der.rojo - sin.der.rojo) < 25, `${nie.der.rojo.toFixed(0)} vs ${sin.der.rojo.toFixed(0)}`)

  // Foco en lo más cercano con 0,6 de profundidad de campo: la franja de la
  // derecha (profundidad 0,9-0,99) cae dentro; la de la izquierda (0,05-0,25), fuera.
  await efecto('depthBlur', { focus: 1, range: 0.6, amount: 8 })
  const des = { izq: await franja(0.05, 0.25), der: await franja(0.9, 0.99) }
  check('el desenfoque emborrona lo que está fuera de foco', des.izq.varianza < sin.izq.varianza * 0.5, `${des.izq.varianza.toFixed(0)} vs ${sin.izq.varianza.toFixed(0)}`)
  const sinDer = await (async () => {
    await pagina.evaluate(() => {
      const s = window.__store.getState()
      s.layers[0].effects.forEach((e) => s.removeEffect(e.id))
    })
    const r = await franja(0.9, 0.99)
    await efecto('depthBlur', { focus: 1, range: 0.6, amount: 8 })
    return r
  })()
  check('y deja nítido lo enfocado', des.der.varianza > sinDer.varianza * 0.7, `${des.der.varianza.toFixed(0)} vs ${sinDer.varianza.toFixed(0)}`)

  await efecto('depthParallax', { amount: 30, angle: 0 })
  const par = await franja(0.4, 0.6)
  const sinMedio = await (async () => {
    await pagina.evaluate(() => {
      const s = window.__store.getState()
      s.layers[0].effects.forEach((e) => s.removeEffect(e.id))
    })
    return franja(0.4, 0.6)
  })()
  check('el paralaje mueve la imagen', Math.abs(par.media - sinMedio.media) > 0.5 || Math.abs(par.varianza - sinMedio.varianza) > 50, JSON.stringify({ par, sinMedio }))

  // --- En una capa que no es foto -----------------------------------------------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const f = s.addShape('rect')
    s.selectLayer(f)
    window.__store.getState().addEffect('depthFog')
  })
  await pagina.waitForTimeout(200)
  const aviso = await pagina.locator('.effect-card').first().locator('.warn-hint').textContent().catch(() => '')
  check('en una capa que no es foto, avisa', /solo funciona en capas de foto/i.test(aviso ?? ''), aviso ?? '')

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
