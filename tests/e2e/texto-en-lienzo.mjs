/**
 * Editar el texto de una capa sobre el lienzo (2026-09-19).
 *
 * Con gestos de verdad: clic para seleccionar la capa de texto, doble clic
 * para editarla, escribir, y Esc para terminar. Lo que se busca:
 *
 *  - que el doble clic abra el cuadro y no ajuste la vista;
 *  - que lo escrito llegue al documento mientras se escribe;
 *  - que escribir no dispare los atajos del lienzo (Espacio, borrar capa…);
 *  - que Esc y el clic fuera lo cierren, y que deshacer quite lo escrito de
 *    una vez (no letra a letra).
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/texto-en-lienzo.mjs 5199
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

const contenido = () =>
  pagina.evaluate(() => window.__store.getState().layers[0]?.text?.params.content.value ?? null)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  const id = await pagina.evaluate(async () => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const t = s().addText()
    s().selectLayer(t)
    await new Promise((r) => setTimeout(r, 500))
    return t
  })
  const centro = await pagina.evaluate((id) => {
    const e = window.__engine
    const q = e.selectionQuads([id])[0]
    const h = e.app.canvas.parentElement.getBoundingClientRect()
    return { x: h.left + q.points.reduce((a, p) => a + p.x, 0) / 4, y: h.top + q.points.reduce((a, p) => a + p.y, 0) / 4 }
  }, id)
  const zoomAntes = await pagina.evaluate(() => window.__engine.viewZoom)

  await pagina.mouse.dblclick(centro.x, centro.y)
  await pagina.waitForTimeout(200)
  const area = pagina.locator('.text-edit-overlay textarea')
  check('doble clic en una capa de texto abre el cuadro', (await area.count()) === 1)
  check('y no ajusta la vista', (await pagina.evaluate(() => window.__engine.viewZoom)) === zoomAntes)
  check('el cuadro tiene el foco', await area.evaluate((el) => el === document.activeElement))

  const antes = await contenido()
  await pagina.keyboard.type('Hola mundo')
  check('lo escrito llega al documento mientras se escribe', (await contenido()) === 'Hola mundo', await contenido())

  await pagina.keyboard.press('Space')
  await pagina.keyboard.press('Backspace')
  check('Espacio y borrar escriben, no disparan atajos', (await contenido()) === 'Hola mundo' && (await pagina.evaluate(() => window.__store.getState().layers.length)) === 1)
  check('Espacio no reproduce', (await pagina.evaluate(() => window.__store.getState().isPlaying)) === false)

  await pagina.keyboard.press('Escape')
  await pagina.waitForTimeout(100)
  check('Esc cierra el cuadro', (await area.count()) === 0)

  await pagina.evaluate(() => window.__store.getState().undo())
  check('deshacer quita lo escrito de una vez', (await contenido()) === antes, await contenido())

  // Clic fuera también cierra.
  await pagina.mouse.dblclick(centro.x, centro.y)
  await pagina.waitForTimeout(150)
  const hueco = await pagina.evaluate(() => window.__engine.app.canvas.parentElement.getBoundingClientRect())
  await pagina.mouse.click(hueco.left + 10, hueco.top + 10)
  await pagina.waitForTimeout(150)
  check('un clic fuera lo cierra', (await area.count()) === 0)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
