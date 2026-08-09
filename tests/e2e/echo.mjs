/**
 * Efecto Echo: la capa entera, RETARDADA.
 *
 * Cada copia es lo que la capa fue hace N pasos — no solo dónde estaba, sino
 * con los efectos que tenía entonces y el fotograma de vídeo que enseñaba. El
 * eco no recalcula el pasado: lo archiva.
 *
 * Eso cambia una garantía respecto del resto del motor, y conviene tenerlo
 * escrito: el eco SÍ es historia acumulada. Un instante suelto no basta para
 * saber qué debe verse; hace falta haber reproducido el rato anterior. Por eso
 * este test dibuja secuencias completas en vez de fotogramas sueltos, y por eso
 * el exportador rellena el eco antes de empezar (ver `preRollEcho`).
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

/**
 * Reproduce `segundos` desde el principio y devuelve el último fotograma.
 * El eco necesita que el tiempo haya PASADO: pedir un instante suelto lo
 * pillaría vacío, que es justo lo que hay que entender de este efecto.
 */
const reproducir = (segundos = 1.5) =>
  pagina.evaluate((segundos) => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      const dt = 1 / 60
      const n = Math.round(segundos / dt)
      for (let i = 0; i < n; i++) engine.renderFrame(dt, i * dt)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  }, segundos)

/** Cuántos píxeles no son fondo, y cuántos TONOS distintos hay entre ellos. */
const analizar = (segundos = 1.5) =>
  pagina.evaluate((segundos) => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      const dt = 1 / 60
      const n = Math.round(segundos / dt)
      for (let i = 0; i < n; i++) engine.renderFrame(dt, i * dt)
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
    let cuerpo = 0
    const tonos = new Set()
    for (let i = 0; i < d.length; i += 4) {
      const [R, G, B] = [d[i], d[i + 1], d[i + 2]]
      if (R < 40 && G < 40 && B < 60) continue
      cuerpo++
      // Se cuantiza para que el antialias de los bordes no invente tonos.
      tonos.add(`${R >> 5}:${G >> 5}:${B >> 5}`)
    }
    return { cuerpo, tonos: tonos.size }
  }, segundos)

const mando = (key, valor) =>
  pagina.evaluate(
    ({ key, valor }) => {
      const s = () => window.__store.getState()
      const fx = s().layers[0].effects.find((e) => e.type === 'echo')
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

  // --- Escena: un círculo pequeño que se mueve en X con un LFO ------------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 320, height: 320 },
      canvasColor: '#111118',
    })
    s().addShape('ellipse')
    s().setShapeBase('width', 14)
    s().setShapeBase('height', 14)
    s().setShapeBase('fill', 0x22ddff)
    s().setLfo(s().lfos[0].id, { wave: 'sine', division: 2, sync: true, bipolar: true })
    s().setTransformSource('x', { kind: 'lfo', lfoId: s().lfos[0].id })
    s().setTransformAmount('x', 20)
  })
  await pagina.waitForTimeout(400)
  const sinEco = await reproducir()
  const soloCapa = await analizar()
  check('la capa se ve antes de empezar', soloCapa.cuerpo > 100, `${soloCapa.cuerpo} px`)

  // --- 1· El efecto existe -------------------------------------------------
  const tipo = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addEffect('echo')
    return s().layers[0].effects[0]?.type
  })
  check('«Echo» está en el catálogo', tipo === 'echo')

  await mando('steps', 7)
  await mando('spacing', 0.09)
  await mando('decay', 0.85)
  await mando('scale', 1)
  await pagina.waitForTimeout(400)

  check('el eco cambia la imagen', (await reproducir()) !== sinEco)

  // --- 2· Las copias siguen el recorrido -----------------------------------
  // La fila de pasos ocupa mucho más sitio que la capa sola. Es la comprobación
  // que separa un eco de un efecto que dibuje copias encima.
  const conEco = await analizar()
  check(
    'las copias dejan una fila detrás de la capa',
    conEco.cuerpo > soloCapa.cuerpo * 2.5,
    `${soloCapa.cuerpo} px de capa → ${conEco.cuerpo} px con eco`,
  )

  // --- 3· LO QUE PEDÍA EL ENCARGO: los EFECTOS también se retardan ---------
  /*
    Es la diferencia entre este eco y uno que solo recoloque la capa. Se monta
    un tono que gira con un LFO y se mira cuántos tonos distintos hay en pantalla:
    si cada copia lleva el color que la capa tenía en SU instante, salen muchos;
    si todas llevan el color de ahora, sale uno.
  */
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addEffect('hsl')
    const hsl = s().layers[0].effects.find((e) => e.type === 'hsl')
    s().setParamSource(hsl.id, 'hue', { kind: 'lfo', lfoId: s().lfos[0].id })
    s().setParamAmount(hsl.id, 'hue', 100)
  })
  await pagina.waitForTimeout(400)
  const conTono = await analizar()
  check(
    'cada copia lleva el efecto que la capa tenía ENTONCES, no el de ahora',
    conTono.tonos >= 5,
    `solo ${conTono.tonos} tonos distintos en pantalla`,
  )

  /*
    Y aprovechando que las copias tienen colores DISTINTOS, se comprueba aquí
    delante/detrás. Tiene que ser aquí y no con la figura de un color plano:
    componer dos capas del mismo color da exactamente el mismo resultado en
    cualquier orden —sale de la propia fórmula del alfa, no es una casualidad de
    esta escena—, así que el test parecía fallar cuando el efecto funcionaba.
  */
  const tonoDetras = await reproducir()
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const fx = s().layers[0].effects.find((e) => e.type === 'echo')
    s().setParamBase(fx.id, 'order', 1)
  })
  await pagina.waitForTimeout(320)
  check('poner las copias delante cambia el resultado', (await reproducir()) !== tonoDetras)
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const fx = s().layers[0].effects.find((e) => e.type === 'echo')
    s().setParamBase(fx.id, 'order', 0)
    const hsl = s().layers[0].effects.find((e) => e.type === 'hsl')
    s().removeEffect(hsl.id)
  })
  await pagina.waitForTimeout(300)

  // --- 4· Los mandos llegan ------------------------------------------------
  const sieteParos = await reproducir()
  await mando('steps', 2)
  await pagina.waitForTimeout(320)
  const dosPasos = await analizar()
  check('menos pasos, menos fila', dosPasos.cuerpo < conEco.cuerpo)

  await mando('steps', 7)
  await mando('spacing', 0.03)
  await pagina.waitForTimeout(320)
  check('la separación cambia el resultado', (await reproducir()) !== sieteParos)

  await mando('spacing', 0.09)
  await mando('scale', 0.85)
  await pagina.waitForTimeout(320)
  check('la escala por paso cambia el resultado', (await reproducir()) !== sieteParos)
  await mando('scale', 1)

  // --- 5· A cero pasos, el efecto no hace nada ----------------------------
  await mando('steps', 0)
  await pagina.waitForTimeout(350)
  check('con 0 pasos vuelve a verse como sin eco', (await reproducir()) === sinEco)

  // --- 6· Reproducir lo mismo da lo mismo ---------------------------------
  // El eco es historia, así que ya NO vale «el mismo instante da el mismo
  // fotograma». Lo que sí tiene que cumplirse —y es lo que hace reproducible un
  // export— es que la misma SECUENCIA dé el mismo resultado.
  await mando('steps', 7)
  await pagina.waitForTimeout(350)
  const unaVez = await reproducir(1.5)
  check('reproducir la misma secuencia da el mismo fotograma', (await reproducir(1.5)) === unaVez)
  check('y una secuencia más larga da otro', (await reproducir(1.9)) !== unaVez)

  // --- 7· Quitar el efecto lo deja todo como estaba ------------------------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers[0].effects.slice().forEach((e) => s().removeEffect(e.id))
  })
  await pagina.waitForTimeout(400)
  check('al quitar el efecto no quedan copias sueltas', (await reproducir()) === sinEco)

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
console.log('\nPASS  el eco retarda la capa entera, efectos incluidos')
