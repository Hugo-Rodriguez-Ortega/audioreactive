/**
 * El selector para añadir efectos (2026-09-19, punto 3 del plan).
 *
 * Se comprueba con el teclado y el ratón de verdad lo que lo hace usable:
 * buscar sin tildes, Intro para añadir el primero, que se quede abierto para
 * seguir añadiendo, los filtros por categoría y Esc para cerrarlo.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/selector-efectos.mjs 5199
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

const efectos = () => pagina.evaluate(() => window.__store.getState().layers[0].effects.map((e) => e.type))

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    s().selectLayer(s().addShape('rect'))
  })

  check('cerrado, no hay un botón por efecto a la vista', (await pagina.locator('.effect-picker .add-effect-btn').count()) === 0)

  await pagina.getByRole('button', { name: 'Añadir efecto' }).click()
  const campo = pagina.locator('.picker-search input')
  check('al abrirlo, el buscador tiene el foco', await campo.evaluate((el) => el === document.activeElement))
  check('abierto, están todos los efectos', (await pagina.locator('.effect-picker .add-effect-btn').count()) > 50)

  await campo.fill('senoidal')
  check('buscar filtra', (await pagina.locator('.effect-picker .add-effect-btn').count()) === 1)
  await campo.press('Enter')
  check('Intro añade el primero que encaja', (await efectos()).includes('sineWave'), (await efectos()).join(','))
  check('y el selector sigue abierto', (await pagina.locator('.picker-body').count()) === 1)

  await campo.fill('distorsion')
  check('sin tildes también encuentra (por categoría)', (await pagina.locator('.effect-picker .add-effect-btn').count()) >= 5)

  await campo.fill('')
  await pagina.locator('.picker-chips .chip', { hasText: 'Color' }).click()
  const soloColor = await pagina.locator('.picker-group .category-label').allTextContents()
  check('el filtro de categoría deja solo esa', soloColor.length === 1 && soloColor[0].includes('Color'), soloColor.join(' | '))

  await pagina.getByRole('button', { name: '+ Brillo' }).click()
  check('un clic en un efecto lo añade arriba de la cadena', (await efectos())[0] === 'brightness')

  await campo.press('Escape')
  check('Esc cierra el selector', (await pagina.locator('.picker-body').count()) === 0)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
