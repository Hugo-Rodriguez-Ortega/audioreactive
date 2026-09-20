/**
 * Transformar VARIAS capas a la vez (2026-09-20).
 *
 * Mover ya iba; lo que no iba era escalar, estirar y girar: se pintaba un marco
 * por capa pero las asas seguían siendo las de la capa activa, así que tirar de
 * una esquina afectaba a una sola. Lo que se comprueba aquí:
 *
 *  - que con varias marcadas aparece UN marco que las envuelve, y que las asas
 *    son las suyas (no hay dos juegos);
 *  - que al escalar, las capas crecen Y se separan del centro común — que es lo
 *    que distingue escalar una selección de escalar cada capa en su sitio;
 *  - que girar las lleva alrededor de ese mismo centro;
 *  - que un lado estira solo en su eje;
 *  - que todo el gesto es UNA entrada de historial;
 *  - que arrastrar sigue moviéndolas todas.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/seleccion-multiple.mjs 5199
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

/** Las cuatro capas, redondeadas: es lo que se compara antes y después. */
const estado = () =>
  pagina.evaluate(() =>
    window.__store.getState().layers.map((n) => ({
      x: +n.transform.x.base.toFixed(2),
      y: +n.transform.y.base.toFixed(2),
      s: +n.transform.scale.base.toFixed(3),
      sx: +n.transform.stretchX.base.toFixed(3),
      sy: +n.transform.stretchY.base.toFixed(3),
      r: +n.transform.rotation.base.toFixed(1),
    })),
  )

/** Las cuatro en las esquinas de un rectángulo, para ver si se separan. */
const cuatroEnCruz = async () => {
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    for (const [x, y] of [[-25, -15], [25, -15], [-25, 15], [25, 15]]) {
      s().addShape('rect')
      const id = s().layers[0].id
      s().setTransformBase('x', x, id)
      s().setTransformBase('y', y, id)
    }
    const st = window.__store.getState()
    st.selectLayers(st.layers.map((n) => n.id), st.layers[0].id)
  })
  await pagina.waitForTimeout(300)
}

/** Arrastra un asa alejándola del centro del conjunto (o acercándola). */
const tirarDe = async (selector, factor) => {
  const asa = await pagina.locator(selector).first().boundingBox()
  const marco = await pagina.locator('.selection-frame .marco.conjunto').boundingBox()
  const centro = { x: marco.x + marco.width / 2, y: marco.y + marco.height / 2 }
  const dx = asa.x + asa.width / 2 - centro.x
  const dy = asa.y + asa.height / 2 - centro.y
  await pagina.mouse.move(centro.x + dx, centro.y + dy)
  await pagina.mouse.down()
  await pagina.mouse.move(centro.x + dx * factor, centro.y + dy * factor, { steps: 8 })
  await pagina.mouse.up()
  await pagina.waitForTimeout(250)
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    window.__store.setState({
      format: { id: 't', label: 't', width: 1920, height: 1080 },
      canvasColor: '#000000',
    })
  })

  // --- El marco y las asas --------------------------------------------------------
  await cuatroEnCruz()
  check('las cuatro quedan seleccionadas', (await pagina.evaluate(() => window.__store.getState().selectedLayerIds.length)) === 4)
  check('aparece un marco que las envuelve', (await pagina.locator('.selection-frame .marco.conjunto').count()) === 1)
  check('cada capa conserva su propio marco', (await pagina.locator('.selection-frame .marco').count()) === 5)
  // Cuatro esquinas + cuatro lados + cuatro zonas de giro: un solo juego.
  check('y hay un único juego de asas', (await pagina.locator('.selection-frame circle').count()) === 12)

  // --- Escalar: crecen Y se separan ------------------------------------------------
  let antes = await estado()
  await tirarDe('.selection-frame circle.asa-esquina', 1.5)
  let despues = await estado()
  check(
    'tirar de una esquina escala las cuatro',
    despues.every((d, i) => d.s > antes[i].s + 0.05),
    JSON.stringify(despues.map((d) => d.s)),
  )
  check(
    'y las separa del centro común',
    despues.every((d, i) => Math.abs(d.x) > Math.abs(antes[i].x) + 1 && Math.abs(d.y) > Math.abs(antes[i].y) + 1),
    JSON.stringify(despues.map((d) => [d.x, d.y])),
  )
  check(
    'la escala es la misma para todas (el conjunto no se deforma)',
    new Set(despues.map((d) => d.s)).size === 1,
    JSON.stringify(despues.map((d) => d.s)),
  )
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.waitForTimeout(200)
  check('deshacer devuelve el gesto entero de una vez', JSON.stringify(await estado()) === JSON.stringify(antes))

  // --- Girar: alrededor del centro común --------------------------------------------
  antes = await estado()
  {
    const asa = await pagina.locator('.selection-frame circle.asa-girar').first().boundingBox()
    const marco = await pagina.locator('.selection-frame .marco.conjunto').boundingBox()
    const centro = { x: marco.x + marco.width / 2, y: marco.y + marco.height / 2 }
    const r = Math.hypot(asa.x + 5 - centro.x, asa.y + 5 - centro.y)
    const ang0 = Math.atan2(asa.y + 5 - centro.y, asa.x + 5 - centro.x)
    await pagina.mouse.move(centro.x + Math.cos(ang0) * r, centro.y + Math.sin(ang0) * r)
    await pagina.mouse.down()
    const ang1 = ang0 + Math.PI / 2
    await pagina.mouse.move(centro.x + Math.cos(ang1) * r, centro.y + Math.sin(ang1) * r, { steps: 10 })
    await pagina.mouse.up()
    await pagina.waitForTimeout(250)
  }
  despues = await estado()
  check(
    'girar el conjunto gira las cuatro',
    despues.every((d, i) => Math.abs(d.r - antes[i].r) > 45),
    JSON.stringify(despues.map((d) => d.r)),
  )
  check(
    'y las lleva alrededor del centro, no las deja en su sitio',
    despues.some((d, i) => Math.abs(d.x - antes[i].x) > 5),
    JSON.stringify(despues.map((d) => [d.x, d.y])),
  )
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.waitForTimeout(200)

  // --- Un lado estira solo en su eje --------------------------------------------------
  await cuatroEnCruz()
  antes = await estado()
  await tirarDe('.selection-frame circle.asa-lado', 1.6)
  despues = await estado()
  const enX = despues.every((d, i) => Math.abs(d.sx - antes[i].sx) > 0.05) && despues.every((d, i) => Math.abs(d.sy - antes[i].sy) < 0.001)
  const enY = despues.every((d, i) => Math.abs(d.sy - antes[i].sy) > 0.05) && despues.every((d, i) => Math.abs(d.sx - antes[i].sx) < 0.001)
  check('un lado estira en un solo eje', enX || enY, JSON.stringify(despues.map((d) => [d.sx, d.sy])))

  // --- Y arrastrar las sigue moviendo todas ---------------------------------------------
  await cuatroEnCruz()
  antes = await estado()
  {
    // Desde ENCIMA de una de ellas: el centro de la mesa está vacío —las cuatro
    // están en las esquinas— y un clic en el vacío deselecciona, que es lo que
    // tiene que hacer.
    const capa = await pagina.locator('.selection-frame .marco:not(.conjunto)').first().boundingBox()
    const c = { x: capa.x + capa.width / 2, y: capa.y + capa.height / 2 }
    await pagina.mouse.move(c.x, c.y)
    await pagina.mouse.down()
    await pagina.mouse.move(c.x + 100, c.y + 50, { steps: 8 })
    await pagina.mouse.up()
    await pagina.waitForTimeout(250)
  }
  despues = await estado()
  check(
    'arrastrar sigue moviendo las cuatro',
    despues.every((d, i) => Math.abs(d.x - antes[i].x) > 1 && Math.abs(d.y - antes[i].y) > 1),
    JSON.stringify(despues.map((d) => [d.x, d.y])),
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
