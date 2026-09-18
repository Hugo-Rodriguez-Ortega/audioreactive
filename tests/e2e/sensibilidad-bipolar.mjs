/**
 * La sensibilidad en los dos sentidos (2026-09-18).
 *
 * En positivo la señal SUBE el mando; en negativo lo BAJA, en la misma medida.
 * Se mide lo que pinta el motor (la caja de la capa), no el documento: el fallo
 * que se busca es un mando que acepta el −50 % en el panel pero que el motor
 * trata como 0 o como +50 %.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/sensibilidad-bipolar.mjs 5199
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
const cerca = (a, b, tol = 0.02) => Math.abs(a - b) <= tol

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1000 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Ancho en pantalla de la capa tal como se ha pintado. */
const ancho = (id) =>
  pagina.evaluate((nodeId) => {
    const p = window.__engine.selectionQuads([nodeId])[0].points
    return Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y)
  }, id)

const conSensibilidad = async (id, amount) => {
  await pagina.evaluate((a) => window.__store.getState().setTransformAmount('scale', a), amount)
  await pagina.waitForTimeout(250)
  return ancho(id)
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // Una forma a escala 1 cuya escala cuelga de un LFO cuadrado: al empezar la
  // canción su señal vale 1, así que el efecto de la sensibilidad es máximo y fijo.
  const id = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const capa = s().addShape('rect')
    s().selectLayer(capa)
    s().setTransformBase('scale', 1)
    const lfo = s().addLfo()
    s().setLfo(lfo, { wave: 'square', bipolar: false })
    s().setTransformSource('scale', { kind: 'lfo', lfoId: lfo })
    return capa
  })

  const w0 = await conSensibilidad(id, 0)
  const wMas = await conSensibilidad(id, 10)
  const wMenos = await conSensibilidad(id, -10)

  // Escala de 0,1 a 5: el 10 % del recorrido son 0,49.
  check('en positivo agranda', cerca(wMas / w0, 1.49), `×${(wMas / w0).toFixed(3)}`)
  check('en negativo encoge en la misma medida', cerca(wMenos / w0, 0.51), `×${(wMenos / w0).toFixed(3)}`)

  await pagina.evaluate(() => window.__store.getState().setTransformAmount('scale', -100))
  await pagina.waitForTimeout(250)
  const wTope = await ancho(id)
  check('en negativo se planta en el mínimo del mando', cerca(wTope / w0, 0.1), `×${(wTope / w0).toFixed(3)}`)

  // --- El panel deja escribirlo --------------------------------------------
  // El primer deslizador de sensibilidad de la forma («Ancho»). Es un control
  // CONTROLADO: lo que enseña es lo que guardó el store, así que leerlo basta.
  const deslizador = pagina.locator('.audio-slider.bipolar').first()
  check('el deslizador de sensibilidad tiene lado negativo', Number(await deslizador.getAttribute('min')) < 0)
  await deslizador.fill('-40')
  await pagina.waitForTimeout(100)
  check('acepta un valor negativo y se queda con él', (await deslizador.inputValue()) === '-40', await deslizador.inputValue())
  await deslizador.dblclick()
  await pagina.waitForTimeout(100)
  check('doble clic lo devuelve a 0', (await deslizador.inputValue()) === '0', await deslizador.inputValue())

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
