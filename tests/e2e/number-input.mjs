/**
 * Los valores numéricos se pueden escribir a mano.
 *
 * El deslizador sirve para buscar, pero no para acertar: si quieres exactamente
 * 45° o una escala de 1.5, arrastrar es una lotería. Lo que se comprueba aquí
 * es lo que puede romperse sin que se note a simple vista:
 *
 *   - que escribir un valor lo aplique de verdad al documento;
 *   - que valores intermedios como «-» o «0.» no lleguen nunca al documento
 *     (si llegaran, el valor daría tumbos mientras tecleas);
 *   - que Escape cancele;
 *   - que se acote al rango en vez de aceptar cualquier número;
 *   - que ⌫ dentro del campo NO borre la capa seleccionada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/number-input.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

/** Estado de la colocación de la capa activa. */
const transform = () =>
  pagina.evaluate(() => {
    const s = window.__store.getState()
    const n = s.layers.find((l) => l.id === s.selectedLayerId)
    return n?.transform ?? null
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })

  // Una capa cualquiera y el bloque «Colocación» desplegado.
  await pagina.evaluate(() => {
    window.__store.setState({ layers: [], selectedLayerId: null, selectedLayerIds: [] })
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')
    g.fillStyle = '#5cf'
    g.fillRect(0, 0, 64, 64)
    window.__store.getState().addLayer(c.toDataURL('image/png'), 'n.png', 'image')
  })
  await pagina.waitForTimeout(400)
  await pagina.getByRole('button', { name: /Colocación/ }).click()

  // Los canales se buscan por su ETIQUETA, no por posición: añadir un canal
  // nuevo (como pasó con «Estirar X/Y») no debe romper el test.
  const canal = (etiqueta) =>
    pagina
      .locator('.node-transform .effect-param')
      .filter({ has: pagina.getByText(etiqueta, { exact: true }) })
      .first()
      .locator('.num-input')

  const escala = canal('Escala')
  const rotacion = canal('Rotación')

  // --- Escribir un valor ----------------------------------------------------
  await escala.click()
  await escala.fill('1.5')
  await escala.press('Enter')
  await pagina.waitForTimeout(150)
  check('escribir aplica el valor', (await transform()).scale.base === 1.5,
    String((await transform()).scale.base))

  // --- Nada a medio escribir llega al documento -----------------------------
  await rotacion.click()
  await rotacion.press('Control+a')
  // Se teclea carácter a carácter: '-' y '-0.' no son números válidos y no
  // pueden colarse en el documento.
  await rotacion.pressSequentially('-45.5', { delay: 40 })
  const durante = (await transform()).rotation.base
  check('mientras tecleas el documento no se toca', durante === 0, `quedó en ${durante}`)
  await rotacion.press('Enter')
  await pagina.waitForTimeout(150)
  check('al confirmar entra el número negativo', (await transform()).rotation.base === -45.5,
    String((await transform()).rotation.base))

  // --- Escape cancela -------------------------------------------------------
  await rotacion.click()
  await rotacion.fill('999')
  await rotacion.press('Escape')
  await pagina.waitForTimeout(150)
  check('Escape deja el valor como estaba', (await transform()).rotation.base === -45.5,
    String((await transform()).rotation.base))

  // --- Se acota al rango ----------------------------------------------------
  await escala.click()
  await escala.fill('9999')
  await escala.press('Enter')
  await pagina.waitForTimeout(150)
  check('se acota al máximo del mando', (await transform()).scale.base === 5,
    String((await transform()).scale.base))

  // --- Las flechas mueven un paso ------------------------------------------
  await escala.click()
  await escala.press('ArrowDown')
  await pagina.waitForTimeout(150)
  check('↓ baja un paso', (await transform()).scale.base === 4.99,
    String((await transform()).scale.base))

  // --- ⌫ dentro del campo no borra la capa ---------------------------------
  const antes = await pagina.evaluate(() => window.__store.getState().layers.length)
  await escala.click()
  await escala.press('Control+a')
  await escala.press('Backspace')
  await escala.press('Escape')
  await pagina.waitForTimeout(200)
  const despues = await pagina.evaluate(() => window.__store.getState().layers.length)
  check('⌫ en el campo NO borra la capa', antes === despues && despues === 1,
    `${antes} → ${despues}`)

  // --- La opacidad es un canal más de la colocación -------------------------
  // Desde la v6 no vive en el panel de capas: se escribe aquí, en %, y por eso
  // el documento guarda 40 y no 0.4.
  const opacidad = canal('Opacidad')
  await opacidad.click()
  await opacidad.fill('40')
  await opacidad.press('Enter')
  await pagina.waitForTimeout(200)
  check('la opacidad se escribe en la colocación', (await transform()).opacity.base === 40,
    String((await transform()).opacity.base))
  check(
    'ya no hay deslizador de opacidad en el panel de capas',
    (await pagina.locator('.layer-card.selected .num-input').count()) === 0,
  )

  // --- Un valor escalado: el umbral se enseña en % y se guarda 0..1 ---------
  // El único mando que sigue guardando en otra unidad de la que enseña. Se
  // llega por la «Respuesta al audio» del canal de escala.
  const bloqueEscala = pagina
    .locator('.node-transform .param-block')
    .filter({ has: pagina.getByText('Escala', { exact: true }) })
    .first()
  await bloqueEscala.locator('.shape-toggle').click()
  const umbral = bloqueEscala
    .locator('.effect-param')
    .filter({ has: pagina.getByText('Umbral', { exact: true }) })
    .first()
    .locator('.num-input')
  await umbral.click()
  await umbral.fill('40')
  await umbral.press('Enter')
  await pagina.waitForTimeout(200)
  const umbralGuardado = (await transform()).scale.mod.shape.threshold
  check('escribir 40 en un % guarda 0.4', Math.abs(umbralGuardado - 0.4) < 1e-9,
    String(umbralGuardado))
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  los valores numéricos se escriben a mano sin efectos raros')
