/**
 * Capa de cámara: la cámara en directo como una capa más.
 *
 * Con la cámara falsa de Chromium, que emite un patrón en movimiento. Lo que se
 * vigila son los fallos que no dan error:
 *
 *  - una capa de cámara que se ve quieta (la textura no se actualiza);
 *  - un espejo que se pierde en el fotograma siguiente;
 *  - una cámara que falta y deja la capa en blanco sin decir por qué;
 *  - que no vuelva tras recargar el proyecto;
 *  - que al borrarla la cámara siga encendida (la luz no la ve un test: se mira
 *    el pool de cámaras abiertas);
 *  - que el panel del tramo de vídeo se ponga a sondear con la cámara seleccionada;
 *  - y que el export fotograma a fotograma se ofrezca con una cámara delante.
 *
 * El flujo de «Activar» tras un permiso «esta vez» caducado se prueba a mano: la
 * cámara falsa de Chromium ya viene con permiso.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/camara.mjs 5199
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

const navegador = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const contexto = await navegador.newContext({ viewport: { width: 1500, height: 950 } })
const pagina = await contexto.newPage()
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

const capa = () => pagina.evaluate(() => window.__store.getState().layers[0] ?? null)
const estadoCamara = (id) => pagina.evaluate((id) => window.__cameras.status(id), id)
const esperarEstado = (id, estado, timeout = 10000) =>
  pagina.waitForFunction(({ id, estado }) => window.__cameras.status(id) === estado, { id, estado }, { timeout })
const dibujar = () =>
  pagina.evaluate(() => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      engine.renderFrame(1 / 30, 0)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  })
const escalaX = (id) => pagina.evaluate((id) => window.__engine.views.get(id)?.sprite?.scale.x ?? null, id)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.layers.slice().forEach((n) => s.removeNode(n.id))
  })

  // --- 1· Crear la capa desde el botón ------------------------------------
  await pagina.getByRole('button', { name: '📷 Cámara' }).click()
  await pagina.waitForFunction(() => window.__store.getState().layers[0]?.mediaType === 'camera', null, { timeout: 10000 })
  const nueva = await capa()
  await esperarEstado(nueva.id, 'on')
  check('el botón crea una capa de cámara conectada', nueva.name === 'Cámara 1' && (await estadoCamara(nueva.id)) === 'on', JSON.stringify(nueva.camera))
  check('guarda la cámara por id y por nombre', !!nueva.camera?.deviceId && !!nueva.camera?.label)
  check('nace en espejo', nueva.camera?.mirror === true)
  check('el botón y la capa comparten UNA cámara abierta', (await pagina.evaluate(() => window.__cameras.pool.stats())).entries === 1)

  // --- 2· Se ve en directo -----------------------------------------------
  await pagina.waitForTimeout(500)
  const a = await dibujar()
  await pagina.waitForTimeout(400)
  const b = await dibujar()
  check('la imagen de la cámara cambia con el tiempo (la textura se actualiza)', a !== b)
  check('tampoco en el export se congela: la cámara no pasa por los vídeos de fichero', await pagina.evaluate((id) => {
    const v = window.__engine.views.get(id)
    return !!v.liveVideo && v.video === null && !v.liveVideo.paused
  }, nueva.id))

  // --- 3· Espejo ---------------------------------------------------------
  check('en espejo la capa se dibuja invertida', ((await escalaX(nueva.id)) ?? 0) < 0)
  await pagina.getByLabel('Espejo').uncheck()
  await pagina.waitForTimeout(250)
  check('quitar el espejo la endereza y se queda así', ((await escalaX(nueva.id)) ?? 0) > 0 && (await capa()).camera.mirror === false)

  // A phone that is rotated: the layer has to take the new shape.
  const rotated = await pagina.evaluate((id) => {
    const { liveVideo: v, sprite } = window.__engine.views.get(id)
    const shape = () => sprite.getLocalBounds().width / sprite.getLocalBounds().height
    const [w, h] = [v.videoWidth, v.videoHeight]
    const before = shape()
    Object.defineProperty(v, 'videoWidth', { value: h, configurable: true })
    Object.defineProperty(v, 'videoHeight', { value: w, configurable: true })
    v.dispatchEvent(new Event('resize'))
    const after = shape()
    delete v.videoWidth
    delete v.videoHeight
    v.dispatchEvent(new Event('resize'))
    return { before, after, expected: h / w }
  }, nueva.id)
  check('al girar la cámara, la capa toma la nueva forma', Math.abs(rotated.after - rotated.expected) < 0.01, JSON.stringify(rotated))

  // --- 4· El tramo de vídeo no sondea con la cámara seleccionada -------
  const sondeos = await pagina.evaluate(async () => {
    const engine = window.__engine
    const original = engine.videoDuration.bind(engine)
    let n = 0
    engine.videoDuration = (...args) => {
      n++
      return original(...args)
    }
    await new Promise((r) => setTimeout(r, 1200))
    engine.videoDuration = original
    return n
  })
  check('el panel del tramo no sondea la duración con una cámara', sondeos === 0, String(sondeos))

  // --- 5· Export con una cámara delante ----------------------------------
  const aviso = pagina.locator('.warn-hint').filter({ hasText: 'cámara en directo en la mesa' })
  check('el export fotograma a fotograma avisa de que la cámara no se puede procesar', (await aviso.count()) > 0)

  // --- 6· Una cámara que no está ------------------------------------------
  const original = (await capa()).camera
  await pagina.evaluate((id) => window.__store.getState().setCameraDevice(id, { deviceId: 'no-existe', label: 'Otra cámara' }), nueva.id)
  await esperarEstado(nueva.id, 'missing')
  check('una cámara que falta se dice, con su nombre', (await pagina.locator('.warn-hint').filter({ hasText: 'No encuentro «Otra cámara»' }).count()) > 0)
  check('y en su sitio queda el marcador, sin cámara abierta', await pagina.evaluate((id) => {
    const v = window.__engine.views.get(id)
    return !!v.sprite && v.liveVideo === null
  }, nueva.id))
  await pagina.evaluate(({ id, cam }) => window.__store.getState().setCameraDevice(id, { deviceId: cam.deviceId, label: cam.label }), { id: nueva.id, cam: original })
  await esperarEstado(nueva.id, 'on')
  check('volver a elegir la buena la reconecta', (await estadoCamara(nueva.id)) === 'on')

  // --- 7· Vuelve tras recargar --------------------------------------------
  await pagina.waitForTimeout(1500) // el autoguardado espera a que haya calma
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__store.getState().layers[0]?.mediaType === 'camera', null, { timeout: 15000 })
  const recargada = await capa()
  await esperarEstado(recargada.id, 'on')
  check('tras recargar la capa sigue siendo de cámara y se reconecta', (await estadoCamara(recargada.id)) === 'on')
  check('con su espejo tal cual se dejó', recargada.camera.mirror === false)

  // --- 8· Borrarla apaga la cámara -----------------------------------------
  await pagina.evaluate((id) => window.__store.getState().removeNode(id), recargada.id)
  await pagina.waitForTimeout(2500)
  check('al borrar la capa la cámara se apaga (tras el margen)', (await pagina.evaluate(() => window.__cameras.pool.stats())).entries === 0, JSON.stringify(await pagina.evaluate(() => window.__cameras.pool.stats())))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
