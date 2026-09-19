/**
 * Editor visual de LFO: dibujar la curva a mano (2026-09-19, punto 9).
 *
 * Con gestos de ratón de verdad sobre el recuadro de la curva:
 *
 *  - pasar a «Dibujada a mano» conserva la forma que tenía (no nace plana);
 *  - arrastrar en vacío dibuja, y el trazo entero se deshace DE UNA VEZ;
 *  - un punto se arrastra sin pasar a sus vecinos;
 *  - doble clic quita un punto;
 *  - la señal del LFO sigue la curva dibujada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/lfo-dibujado.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1100 } })
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

const lfo = () => pagina.evaluate(() => window.__store.getState().lfos[0])

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => window.__store.getState().setLfo(window.__store.getState().lfos[0].id, { wave: 'triangle', points: undefined }))

  const tarjeta = pagina.locator('.lfo-card').first()
  await tarjeta.locator('.effect-name-btn').click()
  await tarjeta.locator('select').first().selectOption('custom')
  const inicial = await lfo()
  check('pasar a dibujada conserva la forma que tenía', inicial.wave === 'custom' && inicial.points?.length === 16 && Math.max(...inicial.points.map((p) => p.y)) > 0.9, JSON.stringify(inicial.points?.slice(0, 3)))

  const caja = await tarjeta.locator('svg.lfo-curve').boundingBox()
  const en = (x, y) => ({ x: caja.x + x * caja.width, y: caja.y + (1 - y) * caja.height })

  // --- Dibujar: una línea plana arriba entre 0,1 y 0,4 del ciclo ---------------
  let p = en(0.1, 0.95)
  await pagina.mouse.move(p.x, p.y)
  await pagina.mouse.down()
  for (let i = 1; i <= 12; i++) {
    p = en(0.1 + (0.3 * i) / 12, 0.95)
    await pagina.mouse.move(p.x, p.y)
  }
  await pagina.mouse.up()
  const dibujada = await lfo()
  const tramo = dibujada.points.filter((q) => q.x > 0.12 && q.x < 0.38)
  check('arrastrar dibuja: el tramo barrido sigue el trazo', tramo.length >= 3 && tramo.every((q) => q.y > 0.85), JSON.stringify(tramo.map((q) => q.y.toFixed(2))))
  check('y lo de fuera no se toca', dibujada.points.some((q) => q.x > 0.45 && q.x < 0.55 && q.y > 0.9))

  await pagina.evaluate(() => window.__store.getState().undo())
  const deshecha = await lfo()
  check('deshacer quita el trazo entero de una vez', JSON.stringify(deshecha.points) === JSON.stringify(inicial.points))

  // --- Mover un punto ---------------------------------------------------------
  const q = inicial.points[4]
  const desde = en(q.x, q.y)
  await pagina.mouse.move(desde.x, desde.y)
  await pagina.mouse.down()
  const hasta = en(0.9, 0.1)
  await pagina.mouse.move(hasta.x, hasta.y, { steps: 5 })
  await pagina.mouse.up()
  const movida = await lfo()
  const m = movida.points[4]
  check('un punto se arrastra sin pasar a su vecino', m.x < inicial.points[5].x && m.y < 0.2, JSON.stringify(m))

  // --- Doble clic lo quita ------------------------------------------------------
  const r = en(m.x, m.y)
  await pagina.mouse.dblclick(r.x, r.y)
  check('doble clic quita el punto', (await lfo()).points.length === 15)

  // --- La señal sigue la curva ---------------------------------------------------
  const senal = await pagina.evaluate(async () => {
    const l = window.__store.getState().lfos[0]
    const { lfoSignal, customWave } = await import('/src/engine/lfo.ts')
    const tempo = { bpm: 120, offset: 0, beatsPerBar: 4, detected: false }
    // Un compás de 2 s: el segundo 0,5 es la fase 0,25.
    return { senal: lfoSignal({ ...l, sync: true, division: 1, phase: 0, bipolar: false }, tempo, 0.5), curva: customWave(l.points, 0.25) }
  })
  check('la señal del LFO es la curva dibujada', Math.abs(senal.senal - senal.curva) < 1e-9, JSON.stringify(senal))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
