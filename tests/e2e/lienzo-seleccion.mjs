/**
 * Seleccionar en el lienzo con clic, como en Figma (decidido el 2026-09-18).
 *
 * Todo por gestos de ratón de verdad. Los fallos que se buscan dan una pantalla
 * plausible, por eso se comprueba el store y no solo que el marco exista:
 *
 *  - un clic en vacío que deja la selección (y el marco) donde estaba;
 *  - un clic sobre una capa de un grupo que coge la capa en vez del grupo;
 *  - un doble clic que no entra en el grupo, o que además ajusta la vista;
 *  - un clic entre hermanos que vuelve a coger el grupo entero;
 *  - arrastrar una capa sin seleccionar que mueve la que SÍ lo estaba;
 *  - ⇧ clic que reemplaza en vez de añadir;
 *  - ⇧ + arrastrar que quita de la selección en vez de bloquear el eje.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/lienzo-seleccion.mjs 5199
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
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Lo seleccionado, en el orden del store. */
const seleccion = () =>
  pagina.evaluate(() => {
    const s = window.__store.getState()
    return { activo: s.selectedLayerId, ids: s.selectedLayerIds }
  })

/** La X base de un nodo, esté donde esté del árbol. */
const xDe = (id) =>
  pagina.evaluate((nodeId) => {
    const buscar = (list) => {
      for (const n of list) {
        if (n.id === nodeId) return n
        if (n.kind === 'group') {
          const hit = buscar(n.children)
          if (hit) return hit
        }
      }
      return null
    }
    return buscar(window.__store.getState().layers)?.transform.x.base
  }, id)

/** El centro de un nodo en pantalla, medido con la misma caja que el marco. */
const centro = (id) =>
  pagina.evaluate((nodeId) => {
    const e = window.__engine
    const q = e.selectionQuads([nodeId])[0]
    const h = e.app.canvas.parentElement.getBoundingClientRect()
    const x = q.points.reduce((a, p) => a + p.x, 0) / 4
    const y = q.points.reduce((a, p) => a + p.y, 0) / 4
    return { x: x + h.left, y: y + h.top }
  }, id)

const hayMarco = async () => (await pagina.locator('.selection-frame polygon').count()) > 0

async function arrastrar(desde, dx, dy) {
  await pagina.mouse.move(desde.x, desde.y)
  await pagina.mouse.down()
  for (let i = 1; i <= 5; i++) await pagina.mouse.move(desde.x + (dx * i) / 5, desde.y + (dy * i) / 5)
  await pagina.mouse.up()
  await pagina.waitForTimeout(80)
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // --- Montaje: A suelta a la izquierda; B y C dentro del grupo G --------
  const ids = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({ format: { id: 't', label: 't', width: 1920, height: 1080 } })
    const forma = (x, y) => {
      const id = s().addShape('rect')
      s().selectLayer(id)
      s().setTransformBase('scale', 0.2)
      s().setTransformBase('x', x)
      s().setTransformBase('y', y)
      return id
    }
    const A = forma(-30, 0)
    const B = forma(15, 0)
    const C = forma(35, 0)
    s().selectLayers([B, C], C)
    s().groupSelected()
    const G = s().selectedLayerId
    return { A, B, C, G }
  })
  await pagina.waitForTimeout(300)
  const { A, B, C, G } = ids
  const hueco = await pagina.evaluate(() => {
    const h = window.__engine.app.canvas.parentElement.getBoundingClientRect()
    return { x: h.left, y: h.top }
  })
  const vacio = { x: hueco.x + 10, y: hueco.y + 10 }

  // --- 1· Clic en vacío quita la selección y el marco --------------------
  await pagina.mouse.click(vacio.x, vacio.y)
  await pagina.waitForTimeout(80)
  check('clic en vacío deja la selección vacía', (await seleccion()).ids.length === 0)
  check('y el marco desaparece', !(await hayMarco()))

  // --- 2· Clic sobre una capa suelta la coge -----------------------------
  const pA = await centro(A)
  await pagina.mouse.click(pA.x, pA.y)
  await pagina.waitForTimeout(80)
  check('clic sobre una capa la selecciona', (await seleccion()).activo === A)
  check('y aparece su marco', await hayMarco())

  // --- 3· Un grupo se coge entero; doble clic entra ------------------------
  const pB = await centro(B)
  const pC = await centro(C)
  await pagina.mouse.click(pB.x, pB.y)
  await pagina.waitForTimeout(80)
  check('clic sobre una capa de un grupo coge el GRUPO', (await seleccion()).activo === G)
  const zoomAntes = await pagina.evaluate(() => window.__engine.viewZoom)
  await pagina.mouse.dblclick(pB.x, pB.y)
  await pagina.waitForTimeout(80)
  check('doble clic entra y coge la capa de dentro', (await seleccion()).activo === B)
  check('sin tocar la vista', (await pagina.evaluate(() => window.__engine.viewZoom)) === zoomAntes)

  // --- 4· Dentro del grupo, los clics cogen a los hermanos ----------------
  await pagina.mouse.click(pC.x, pC.y)
  await pagina.waitForTimeout(80)
  check('ya dentro, clic en la hermana la coge directamente', (await seleccion()).activo === C)
  await pagina.mouse.click(pA.x, pA.y)
  await pagina.waitForTimeout(80)
  check('clic fuera del grupo vuelve a subir de nivel', (await seleccion()).activo === A)

  // --- 5· ⇧ clic añade y quita --------------------------------------------
  await pagina.keyboard.down('Shift')
  await pagina.mouse.click(pC.x, pC.y)
  await pagina.keyboard.up('Shift')
  await pagina.waitForTimeout(80)
  let sel = await seleccion()
  check('⇧ clic añade a la selección', sel.ids.length === 2 && sel.ids.includes(A) && sel.ids.includes(G), JSON.stringify(sel))

  // --- 6· Arrastrar sobre lo seleccionado mueve todo lo seleccionado ------
  const xA0 = await xDe(A)
  const xG0 = await xDe(G)
  await arrastrar(pA, 60, 0)
  check('arrastrar sobre la selección mueve las dos', (await xDe(A)) !== xA0 && (await xDe(G)) !== xG0)
  check('sin cambiar la selección', (await seleccion()).ids.length === 2)

  // --- 6b· ⇧ + arrastrar sobre lo seleccionado bloquea el eje, no lo quita
  const pA1 = await centro(A)
  const yA0 = await pagina.evaluate((id) => window.__store.getState().layers.find((n) => n.id === id).transform.y.base, A)
  const xA0b = await xDe(A)
  await pagina.keyboard.down('Shift')
  await arrastrar(pA1, 60, 20)
  await pagina.keyboard.up('Shift')
  const yA1 = await pagina.evaluate((id) => window.__store.getState().layers.find((n) => n.id === id).transform.y.base, A)
  check('⇧ + arrastrar bloquea el eje', (await xDe(A)) !== xA0b && yA1 === yA0)
  check('y no quita nada de la selección', (await seleccion()).ids.length === 2)

  // --- 7· Clic quieto sobre una de varias se queda solo con ella ----------
  const pA2 = await centro(A)
  await pagina.mouse.click(pA2.x, pA2.y)
  await pagina.waitForTimeout(80)
  sel = await seleccion()
  check('clic quieto dentro de la selección se queda solo con esa', sel.ids.length === 1 && sel.activo === A, JSON.stringify(sel))

  await pagina.keyboard.down('Shift')
  await pagina.mouse.click(pA2.x, pA2.y)
  await pagina.keyboard.up('Shift')
  await pagina.waitForTimeout(80)
  check('⇧ clic sobre lo seleccionado lo quita', (await seleccion()).ids.length === 0)

  // --- 8· Arrastrar algo sin seleccionar lo coge y lo mueve en un gesto ---
  await pagina.mouse.click(pA2.x, pA2.y)
  await pagina.waitForTimeout(80)
  const xA1 = await xDe(A)
  const xG1 = await xDe(G)
  const pG = await centro(C)
  await arrastrar(pG, 0, 50)
  check('arrastrar otra capa la selecciona', (await seleccion()).activo === G)
  check('y la mueve a ella, no a la que estaba seleccionada', (await xDe(A)) === xA1 && (await pagina.evaluate((id) => window.__store.getState().layers.find((n) => n.id === id).transform.y.base, G)) !== 0)
  check('la X del grupo no se toca en un arrastre vertical', (await xDe(G)) === xG1)

  // --- 9· Arrastrar desde vacío no mueve nada -----------------------------
  const xG2 = await xDe(G)
  await arrastrar(vacio, 80, 40)
  check('arrastrar desde vacío no mueve nada', (await xDe(G)) === xG2)
  check('y deja la selección vacía', (await seleccion()).ids.length === 0)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
