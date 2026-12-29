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
 *  - «Luz de relieve» ilumina según de dónde venga la luz;
 *  - «Ver la profundidad» enseña el mapa en vez de la foto;
 *  - los ajustes del mapa (fondo, primer plano, invertir) los ven todos;
 *  - en un VÍDEO el mapa se rehace cada fotograma (con un doble del modelo que
 *    lee el rojo del fotograma), en el camino del export y en la vista previa;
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

  // --- Ver la profundidad --------------------------------------------------------------
  // El mapa es una rampa: enseñarlo da oscuro a la izquierda y claro a la
  // derecha. Que ya no se vea la FOTO se comprueba con la varianza: el damero
  // salta entre dos colores muy distintos cada 6 px y la rampa sube despacio.
  await efecto('depthView', { mix: 1 })
  const mapaIzq = await franja(0.05, 0.25)
  const mapaDer = await franja(0.75, 0.95)
  check(
    'ver la profundidad enseña el mapa y no la foto',
    mapaDer.media > mapaIzq.media + 80 &&
      mapaIzq.varianza < sin.izq.varianza * 0.2 &&
      mapaDer.varianza < sin.der.varianza * 0.2,
    JSON.stringify({
      izq: [mapaIzq.media.toFixed(0), mapaIzq.varianza.toFixed(0), sin.izq.varianza.toFixed(0)],
      der: [mapaDer.media.toFixed(0), mapaDer.varianza.toFixed(0), sin.der.varianza.toFixed(0)],
    }),
  )

  // --- Ajustes del mapa ---------------------------------------------------------------
  // El mapa va de 0 (izquierda) a 1 (derecha). Con el recorte en 0,5 se ve la
  // mitad derecha; si se invierte el mapa, se ve la izquierda; y si se estira el
  // tramo 0,5-1 al rango entero, el corte se va al tres cuartos de la imagen.
  await efecto('depthKey', { cut: 0.5, softness: 0.02, keep: 0 })
  const ajustar = async (patch) => {
    await pagina.evaluate((patch) => {
      const s = window.__store.getState()
      s.setDepthAdjust(s.layers[0].id, patch)
    }, patch)
    await pagina.waitForTimeout(200)
  }

  const normal = { izq: await franja(0.05, 0.25), der: await franja(0.75, 0.95) }
  await ajustar({ invert: true })
  const alReves = { izq: await franja(0.05, 0.25), der: await franja(0.75, 0.95) }
  check(
    'invertir el mapa cambia de lado el recorte',
    alReves.izq.media > 5 && alReves.der.media < 5 && normal.izq.media < 5 && normal.der.media > 5,
    JSON.stringify({ normal: [normal.izq.media.toFixed(1), normal.der.media.toFixed(1)], alReves: [alReves.izq.media.toFixed(1), alReves.der.media.toFixed(1)] }),
  )

  await ajustar(null)
  await ajustar({ far: 0.5, near: 1 })
  const estirado = { tresCuartos: await franja(0.6, 0.7), casiFinal: await franja(0.85, 0.95) }
  check(
    'estirar el tramo mueve el corte a donde toca',
    estirado.tresCuartos.media < 5 && estirado.casiFinal.media > 5,
    `${estirado.tresCuartos.media.toFixed(1)} / ${estirado.casiFinal.media.toFixed(1)}`,
  )

  // Y los ajustes viajan en el proyecto (se guardan y se normalizan).
  const guardado = await pagina.evaluate(() => {
    const s = window.__store.getState()
    return { depth: s.layers[0].depth, version: window.__projects.getState().list.length >= 0 }
  })
  check(
    'el ajuste se guarda en la capa',
    guardado.depth && Math.abs(guardado.depth.far - 0.5) < 1e-6 && guardado.depth.near === 1,
    JSON.stringify(guardado.depth),
  )
  await ajustar(null)
  const limpio = await pagina.evaluate(() => window.__store.getState().layers[0].depth)
  check('y se puede volver al mapa tal cual', limpio === null, JSON.stringify(limpio))

  // --- Luz de relieve -----------------------------------------------------------------
  // El mapa va de lejos (izquierda) a cerca (derecha): es una cuesta que sube
  // hacia la derecha, así que su cara mira a la IZQUIERDA. Una luz desde la
  // izquierda (180°) la ilumina; la misma luz desde la derecha (0°) la deja a
  // oscuras. Que la diferencia sea grande es lo que prueba que hay relieve y no
  // un cambio de brillo cualquiera.
  await efecto('depthLight', { angle: 180, height: 0.3, relief: 40, strength: 1, ambient: 0.2 })
  const desdeIzquierda = await franja(0.3, 0.7)
  await efecto('depthLight', { angle: 0, height: 0.3, relief: 40, strength: 1, ambient: 0.2 })
  const desdeDerecha = await franja(0.3, 0.7)
  check(
    'la luz de relieve ilumina según de dónde venga',
    desdeIzquierda.media > desdeDerecha.media * 1.4,
    `${desdeIzquierda.media.toFixed(1)} vs ${desdeDerecha.media.toFixed(1)}`,
  )

  // --- Pegar el mapa a los bordes de la imagen -----------------------------------------
  // Lo que hace de verdad el refinado es un bilateral GUIADO: promedia el mapa
  // con los vecinos que se le parecen en color. Así que se comprueban sus dos
  // mitades, cada una con su escena:
  //   1. foto de un color plano y mapa con ruido → el ruido se va;
  //   2. foto partida en dos colores y mapa con el mismo escalón → el escalón
  //      se conserva (si difuminara a ciegas, se comería el borde).
  const escena = async (tipoFoto, tipoMapa) =>
    pagina.evaluate(async ([tipoFoto, tipoMapa]) => {
      const st = window.__store
      const s = () => st.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      const foto = document.createElement('canvas')
      foto.width = 320
      foto.height = 180
      const g = foto.getContext('2d')
      if (tipoFoto === 'plana') {
        g.fillStyle = '#909090'
        g.fillRect(0, 0, 320, 180)
      } else {
        g.fillStyle = '#101040'
        g.fillRect(0, 0, 160, 180)
        g.fillStyle = '#e8e8e8'
        g.fillRect(160, 0, 160, 180)
      }
      const capa = s().addLayer(foto.toDataURL('image/png'), 'foto.png', 'image')
      s().selectLayer(capa)
      const mapa = document.createElement('canvas')
      mapa.width = 160
      mapa.height = 90
      const m = mapa.getContext('2d')
      if (tipoMapa === 'ruido') {
        // Ruido grueso alrededor del gris medio, estable (sin azar).
        for (let y = 0; y < 90; y += 2) {
          for (let x = 0; x < 160; x += 2) {
            const v = 128 + (((x * 7 + y * 13) % 5) - 2) * 34
            m.fillStyle = `rgb(${v},${v},${v})`
            m.fillRect(x, y, 2, 2)
          }
        }
      } else {
        m.fillStyle = '#000000'
        m.fillRect(0, 0, 80, 90)
        m.fillStyle = '#ffffff'
        m.fillRect(80, 0, 80, 90)
      }
      window.__depth.set(s().layers[0].imageUrl, mapa)
      await new Promise((r) => setTimeout(r, 400))
    }, [tipoFoto, tipoMapa])

  await escena('plana', 'ruido')
  await efecto('depthView', { mix: 1 })
  const conRuido = await franja(0.3, 0.7)
  await ajustar({ edge: 1 })
  const sinRuido = await franja(0.3, 0.7)
  check(
    'pegar a la imagen suaviza el ruido del mapa donde la foto es lisa',
    sinRuido.varianza < conRuido.varianza * 0.5,
    `varianza ${conRuido.varianza.toFixed(0)} → ${sinRuido.varianza.toFixed(0)}`,
  )

  await escena('partida', 'escalon')
  await efecto('depthView', { mix: 1 })
  await ajustar({ edge: 1 })
  const izquierda = await franja(0.35, 0.45)
  const derecha = await franja(0.55, 0.65)
  check(
    'y respeta el borde: no difumina de un lado al otro',
    derecha.media - izquierda.media > 200,
    `${izquierda.media.toFixed(0)} vs ${derecha.media.toFixed(0)}`,
  )
  await ajustar(null)

  // --- Vídeo: un mapa por FOTOGRAMA ---------------------------------------------------
  // El modelo se sustituye por un doble que devuelve un mapa plano con el rojo
  // medio del fotograma: así, con un vídeo que pasa de rojo a verde, el mapa
  // pasa de «todo cerca» a «todo lejos» y el recorte por profundidad tiene que
  // dejar la capa entera o quitarla entera según el segundo en el que se mire.
  await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__depth.stub((entrada) => {
      const d = entrada.getContext('2d').getImageData(0, 0, entrada.width, entrada.height).data
      let rojo = 0
      for (let i = 0; i < d.length; i += 4) rojo += d[i]
      const v = Math.round(rojo / (d.length / 4))
      const w = 32
      const h = 18
      return { width: w, height: h, data: new Uint8Array(w * h).fill(v) }
    })

    // Dos segundos de rojo y dos de verde. Hay que REPINTAR el lienzo todo el
    // rato: `captureStream` solo produce fotogramas cuando algo cambia, y con un
    // color quieto el vídeo se quedaría en un fotograma por color.
    const lienzo = document.createElement('canvas')
    lienzo.width = 160
    lienzo.height = 90
    const ctx = lienzo.getContext('2d')
    const trozos = []
    const rec = new MediaRecorder(lienzo.captureStream(30), { mimeType: 'video/webm' })
    rec.ondataavailable = (e) => e.data.size && trozos.push(e.data)
    const acabado = new Promise((r) => (rec.onstop = r))
    rec.start()
    for (const color of ['#ff0000', '#00ff00']) {
      const hasta = performance.now() + 2000
      while (performance.now() < hasta) {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 160, 90)
        await new Promise((r) => requestAnimationFrame(r))
      }
    }
    rec.stop()
    await acabado
    const url = URL.createObjectURL(new Blob(trozos, { type: 'video/webm' }))
    const capa = s().addLayer(url, 'colores.webm', 'video')
    s().selectLayer(capa)
    for (let i = 0; i < 80; i++) {
      if (window.__engine?.videoDuration?.(capa)) break
      await new Promise((r) => setTimeout(r, 100))
    }
    window.__dur = window.__engine.videoDuration(capa)
  })
  const duracion = await pagina.evaluate(() => window.__dur)
  check('el vídeo de prueba dura lo suficiente', duracion > 2.5, duracion.toFixed(2))
  await efecto('depthKey', { cut: 0.5, softness: 0.02, keep: 0 })

  // El mismo camino que el export: llevar el vídeo al fotograma, ESPERAR al
  // mapa y dibujar.
  const brilloEn = (t) =>
    pagina.evaluate(async (t) => {
      const e = window.__engine
      e.beginOffline(1, t)
      try {
        await e.seekVideos(t)
        await e.depthFramesReady()
        e.renderFrame(1 / 30, t)
        const o = document.createElement('canvas')
        o.width = 160
        o.height = 90
        o.getContext('2d').drawImage(e.app.canvas, 0, 0, 160, 90)
        const d = o.getContext('2d').getImageData(40, 25, 80, 40).data
        let suma = 0
        for (let i = 0; i < d.length; i += 4) suma += (d[i] + d[i + 1] + d[i + 2]) / 3
        return suma / (d.length / 4)
      } finally {
        e.endOffline()
      }
    }, t)

  // El vídeo es mitad rojo y mitad verde, pero MediaRecorder recorta el final:
  // se mira cerca de los extremos para no caer justo en el cambio de color.
  const cerca = await brilloEn(duracion * 0.15)
  const lejos = await brilloEn(duracion * 0.95)
  check('en vídeo, el mapa del fotograma rojo deja ver la capa', cerca > 40, cerca.toFixed(1))
  check('y el del fotograma verde la recorta entera', lejos < 5, lejos.toFixed(1))

  // Y en la vista previa, sin esperar a nada: el mapa se renueva solo.
  const previa = await pagina.evaluate(async () => {
    const e = window.__engine
    const t = window.__dur * 0.15
    await e.seekVideos(t)
    for (let i = 0; i < 40; i++) {
      e.renderFrame(1 / 30, t)
      await new Promise((r) => requestAnimationFrame(r))
    }
    const o = document.createElement('canvas')
    o.width = 160
    o.height = 90
    o.getContext('2d').drawImage(e.app.canvas, 0, 0, 160, 90)
    const d = o.getContext('2d').getImageData(40, 25, 80, 40).data
    let suma = 0
    for (let i = 0; i < d.length; i += 4) suma += (d[i] + d[i + 1] + d[i + 2]) / 3
    return suma / (d.length / 4)
  })
  check('en la vista previa el mapa del vídeo también llega', previa > 40, previa.toFixed(1))

  // The preview's map is smaller than the export's: going from one to the other
  // and back, the map still has to cover the whole video.
  await efecto('depthView', { mix: 1 })
  const corners = await pagina.evaluate(async () => {
    window.__depth.stub((input, size) => ({ width: size, height: Math.round((size * 9) / 16), data: new Uint8Array(size * Math.round((size * 9) / 16)).fill(255) }))
    const e = window.__engine
    const corner = () => {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 90
      const g = c.getContext('2d')
      g.drawImage(e.app.canvas, 0, 0, 160, 90)
      return g.getImageData(8, 8, 1, 1).data[0]
    }
    const preview = async (t) => {
      await e.seekVideos(t)
      for (let i = 0; i < 10; i++) {
        e.renderFrame(1 / 30, t)
        await new Promise((r) => setTimeout(r, 30))
      }
      return corner()
    }
    const before = await preview(0.5)
    e.beginOffline(2, 1)
    await e.seekVideos(1)
    await e.depthFramesReady()
    e.renderFrame(1 / 30, 1)
    const exported = corner()
    e.endOffline()
    return { before, exported, after: await preview(1.5) }
  })
  check('al exportar, el mapa del vídeo cubre la imagen entera', Object.values(corners).every((v) => v > 240), JSON.stringify(corners))
  await pagina.evaluate(() => window.__depth.stub(null))

  // --- En una capa que no es foto -----------------------------------------------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const f = s.addShape('rect')
    s.selectLayer(f)
    window.__store.getState().addEffect('depthFog')
  })
  await pagina.waitForTimeout(200)
  const aviso = await pagina.locator('.effect-card').first().locator('.warn-hint').textContent().catch(() => '')
  check('en una capa que no es foto ni vídeo, avisa', /solo funciona en capas de foto/i.test(aviso ?? ''), aviso ?? '')

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
