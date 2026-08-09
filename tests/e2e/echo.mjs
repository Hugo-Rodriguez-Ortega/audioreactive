/**
 * Efecto Echo: copias de la capa en instantes anteriores.
 *
 * Lo que se vigila aquí no es «se ve distinto» sino las dos propiedades que lo
 * hacen usable:
 *
 *  1. Que las copias SIGAN AL MOVIMIENTO — con la capa quieta caen todas en el
 *     mismo sitio y el efecto no debería notarse apenas; con la capa moviéndose
 *     se separan. Un eco que dibujara copias en sitios arbitrarios pasaría un
 *     test de "cambió la imagen" y no serviría para nada.
 *  2. Que siga siendo FUNCIÓN del tiempo de canción. El eco mira al pasado, que
 *     es justo lo que suele romper esa garantía; aquí no la rompe porque no
 *     guarda historia — recalcula dónde estaba la capa evaluando sus LFOs en el
 *     instante pasado.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/echo.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Dibuja en un instante concreto de la canción. */
const pintar = (songTime) =>
  pagina.evaluate((songTime) => {
    const engine = window.__engine
    engine.beginOffline(1, songTime)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, songTime)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  }, songTime)

/** Cuántos píxeles no son fondo: mide cuánta figura hay en la mesa. */
const cuerpo = () =>
  pagina.evaluate(() => {
    const engine = window.__engine
    engine.beginOffline(1, 0.6)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0.6)
    } finally {
      engine.endOffline()
    }
    const origen = engine.app.canvas
    const copia = document.createElement('canvas')
    copia.width = origen.width
    copia.height = origen.height
    const ctx = copia.getContext('2d')
    ctx.drawImage(origen, 0, 0)
    const d = ctx.getImageData(0, 0, copia.width, copia.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) {
      if (!(d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 60)) n++
    }
    return n
  })

const mando = (key, valor) =>
  pagina.evaluate(
    ({ key, valor }) => {
      const s = () => window.__store.getState()
      const fx = s().layers[0].effects[0]
      s().setParamBase(fx.id, key, valor)
      s().setParamAmount(fx.id, key, 0)
    },
    { key, valor },
  )

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  // --- Escena: un círculo pequeño que se mueve con un LFO -----------------
  // Pequeño y con recorrido moderado a propósito: con una figura grande las
  // copias se solapan del todo y no se puede medir si se separan, y con
  // demasiado recorrido la capa se sale de la mesa (que fue justo lo que
  // despistó al montar esto la primera vez: parecía que el eco no hacía nada y
  // lo que pasaba es que no había nada en pantalla).
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 320, height: 320 },
      canvasColor: '#111118',
    })
    s().addShape('ellipse')
    s().setShapeBase('width', 16)
    s().setShapeBase('height', 16)
    s().setShapeBase('fill', 0x22ddff)
    s().setLfo(s().lfos[0].id, { wave: 'sine', division: 2, sync: true, bipolar: true })
    s().setTransformSource('x', { kind: 'lfo', lfoId: s().lfos[0].id })
    s().setTransformAmount('x', 15)
  })
  await pagina.waitForTimeout(400)
  const sinEco = await pintar(0.6)
  const cuerpoSinEco = await cuerpo()
  check('la capa se ve antes de empezar', cuerpoSinEco > 200, `${cuerpoSinEco} px`)

  // --- 1· El efecto existe y se añade -------------------------------------
  const tipo = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addEffect('echo')
    return s().layers[0].effects[0]?.type
  })
  check('«Echo» está en el catálogo', tipo === 'echo')

  await mando('steps', 6)
  await mando('spacing', 0.2)
  await mando('decay', 0.78)
  await mando('scale', 1)
  await mando('spin', 0)
  await pagina.waitForTimeout(400)

  const conEco = await pintar(0.6)
  check('el eco cambia la imagen', conEco !== sinEco)

  // --- 2· Las copias SIGUEN al movimiento ---------------------------------
  // Con la capa en marcha hay más figura en pantalla que sin eco: las copias
  // caen en sitios distintos. Es la comprobación que separa un eco de verdad de
  // uno que dibuje copias encima.
  const cuerpoConEco = await cuerpo()
  check(
    'con la capa en movimiento, las copias ocupan sitio propio',
    cuerpoConEco > cuerpoSinEco * 1.3,
    `${cuerpoSinEco} px sin eco → ${cuerpoConEco} px con eco`,
  )

  // Y con la capa QUIETA las copias caen todas encima: la figura ocupa
  // prácticamente lo mismo que sin eco.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().setTransformSource('x', { kind: 'audio' })
    s().setTransformAmount('x', 0)
  })
  await pagina.waitForTimeout(400)
  const cuerpoQuieta = await cuerpo()
  check(
    'con la capa quieta, las copias caen encima y no engordan la figura',
    cuerpoQuieta < cuerpoSinEco * 1.15,
    `${cuerpoQuieta} px frente a ${cuerpoSinEco} px`,
  )

  // Se devuelve el movimiento para el resto del test.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().setTransformSource('x', { kind: 'lfo', lfoId: s().lfos[0].id })
    s().setTransformAmount('x', 15)
  })
  await pagina.waitForTimeout(350)

  // --- 3· Los mandos llegan ------------------------------------------------
  const seisPasos = await pintar(0.6)
  await mando('steps', 2)
  await pagina.waitForTimeout(320)
  check('el número de pasos cambia el resultado', (await pintar(0.6)) !== seisPasos)

  await mando('steps', 6)
  await mando('spacing', 0.05)
  await pagina.waitForTimeout(320)
  check('la separación cambia el resultado', (await pintar(0.6)) !== seisPasos)

  await mando('spacing', 0.2)
  await mando('scale', 0.85)
  await pagina.waitForTimeout(320)
  const conEscala = await pintar(0.6)
  check('la escala por paso cambia el resultado', conEscala !== seisPasos)

  await mando('scale', 1)
  await mando('order', 1)
  await pagina.waitForTimeout(320)
  check('poner las copias delante cambia el resultado', (await pintar(0.6)) !== seisPasos)
  await mando('order', 0)

  // --- 4· A cero pasos, el efecto no hace nada ----------------------------
  await mando('steps', 0)
  await pagina.waitForTimeout(350)
  check('con 0 pasos vuelve a verse como sin eco', (await pintar(0.6)) === sinEco)

  // --- 5· Sigue siendo función del tiempo de canción -----------------------
  // Es LA propiedad en riesgo: un eco que guardara los últimos fotogramas
  // dependería del camino recorrido, y entonces exportar desde el segundo 30
  // daría algo distinto de la vista previa. Aquí se comprueba que el mismo
  // instante da el mismo fotograma aunque se llegue desde otro sitio.
  await mando('steps', 6)
  await pagina.waitForTimeout(350)
  const enUnSitio = await pintar(0.6)
  await pintar(4.2)
  await pintar(0.1)
  check('el mismo instante da el mismo fotograma, se llegue como se llegue', (await pintar(0.6)) === enUnSitio)
  check('y dos instantes distintos dan fotogramas distintos', (await pintar(1.4)) !== enUnSitio)

  // --- 6· Quitar el efecto lo deja todo como estaba ------------------------
  // Si el holder de las copias se quedara en el árbol, la capa seguiría
  // enseñando ecos fantasma sin ninguna tarjeta que los explicara.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers[0].effects.slice().forEach((e) => s().removeEffect(e.id))
  })
  await pagina.waitForTimeout(400)
  check('al quitar el efecto no quedan copias sueltas', (await pintar(0.6)) === sinEco)

  check('ningún error de consola', erroresConsola.length === 0)

  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el eco sigue al movimiento y sigue siendo función del tiempo')
