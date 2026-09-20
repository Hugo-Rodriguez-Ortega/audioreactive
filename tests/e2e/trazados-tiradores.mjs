/**
 * Tiradores de Bézier en los trazados (2026-09-20).
 *
 * Lo que se comprueba, y por qué:
 *
 *  - que al elegir un punto salgan sus DOS tiradores, aunque nunca se hayan
 *    tocado: los de un punto automático son los que la curva ya está usando, y
 *    son los que hay que poder agarrar la primera vez;
 *  - que arrastrar uno doble la línea de verdad y quede escrito en el proyecto;
 *  - que el opuesto siga alineado, y que ⌥ rompa esa alineación;
 *  - que doble clic alterne esquina y automático;
 *  - que un punto hecho a mano deje de obedecer a «Suavizado» — que es la
 *    pregunta que abría esta feature;
 *  - que mover el punto se lleve sus tiradores en vez de borrarlos.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/trazados-tiradores.mjs 5199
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

const trazado = () =>
  pagina.evaluate(() => {
    const n = window.__store.getState().layers.find((l) => l.shape?.kind === 'path')
    return n ? { id: n.id, points: n.shape.points } : null
  })

/**
 * Píxeles claros del lienzo, y cuántos caen por ENCIMA de la mitad.
 *
 * Contar el total no sirve para ver si la línea se ha doblado: una curva y una
 * recta de largo parecido pintan casi los mismos píxeles. Lo que delata la
 * curva es que aparezcan píxeles donde antes no había ninguno.
 */
const claros = () =>
  pagina.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const c = window.__engine.app.canvas
    const g = document.createElement('canvas')
    g.width = 320
    g.height = 180
    const x = g.getContext('2d')
    x.drawImage(c, 0, 0, 320, 180)
    const d = x.getImageData(0, 0, 320, 180).data
    let total = 0
    let arriba = 0
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 150 && d[i + 1] > 150 && d[i + 2] > 150) {
        total++
        if (Math.floor(i / 4 / 320) < 80) arriba++
      }
    }
    return { total, arriba }
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 1920, height: 1080 },
      canvasColor: '#000000',
    })
  })
  await pagina.waitForTimeout(200)
  const lienzo = await pagina.locator('.pixi-host canvas').boundingBox()
  const en = (fx, fy) => ({ x: lienzo.x + fx * lienzo.width, y: lienzo.y + fy * lienzo.height })

  // Una línea de tres puntos, recta y horizontal: cualquier curva se ve.
  await pagina.getByRole('button', { name: '✎ Trazado' }).click()
  await pagina.waitForTimeout(200)
  for (const [fx, fy] of [[0.25, 0.5], [0.5, 0.5], [0.75, 0.5]]) {
    const p = en(fx, fy)
    await pagina.mouse.click(p.x, p.y)
    await pagina.waitForTimeout(60)
  }
  await pagina.keyboard.press('Enter')
  await pagina.waitForTimeout(200)
  // Recta del todo: así el efecto de un tirador no se confunde con el suavizado.
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const n = s.layers.find((l) => l.shape?.kind === 'path')
    s.selectLayer(n.id)
    s.setShapeBase('smooth', 0)
  })
  await pagina.waitForTimeout(150)

  // A editar. Se entra por el store y no con doble clic sobre la línea: acertar
  // con el ratón en una recta de dos píxeles es una lotería que no es lo que
  // este test mira (el doble clic ya lo cubre `trazados.mjs`).
  const medio = en(0.5, 0.5)
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const n = s.layers.find((l) => l.shape?.kind === 'path')
    s.setPathEditing({ id: n.id, mode: 'edit' })
  })
  await pagina.waitForTimeout(250)
  check('se está editando el trazado', (await pagina.locator('.path-editor').count()) === 1)

  // --- Elegir un punto enseña sus tiradores ------------------------------------------
  check('sin punto elegido no hay tiradores a la vista', (await pagina.locator('.path-handle').count()) === 0)
  await pagina.mouse.click(medio.x, medio.y)
  await pagina.waitForTimeout(200)
  check('al elegir el punto aparecen sus dos tiradores', (await pagina.locator('.path-handle').count()) === 2)
  check('y el punto queda marcado como elegido', (await pagina.locator('.path-point.elegido').count()) === 1)

  // --- Arrastrar un tirador dobla la línea --------------------------------------------
  const recto = await claros()
  check('de partida la línea es recta: no pinta nada en la mitad de arriba', recto.arriba === 0, String(recto.arriba))
  const tirador = await pagina.locator('.path-handle').first().boundingBox()
  const destino = en(0.62, 0.25)
  await pagina.mouse.move(tirador.x + tirador.width / 2, tirador.y + tirador.height / 2)
  await pagina.mouse.down()
  await pagina.mouse.move(destino.x, destino.y, { steps: 8 })
  await pagina.mouse.up()
  await pagina.waitForTimeout(250)

  let pts = (await trazado()).points
  check('el tirador queda escrito en el proyecto', !!(pts[1].hIn && pts[1].hOut), JSON.stringify(pts[1]))
  const curvo = await claros()
  check('y la línea se dobla de verdad hacia arriba', curvo.arriba > 20, `${recto.arriba} → ${curvo.arriba}`)

  // El opuesto, en línea con el arrastrado.
  {
    const a = pts[1].hIn
    const b = pts[1].hOut
    const cruz = Math.abs(a.x * b.y - a.y * b.x)
    const norma = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)
    check('el tirador opuesto se mantiene en línea', norma > 0 && cruz / norma < 0.02, `${cruz} / ${norma}`)
    check('y apunta al lado contrario', a.x * b.x + a.y * b.y < 0, JSON.stringify([a, b]))
  }

  // --- «Suavizado» ya no manda sobre ese punto ------------------------------------------
  {
    await pagina.evaluate(() => window.__store.getState().setShapeBase('smooth', 1))
    await pagina.waitForTimeout(200)
    const despues = await claros()
    const puntos = (await trazado()).points
    // El punto de en medio lo manda su tirador; los extremos no tienen, así que
    // el trazado cambia algo, pero el punto manual conserva SUS valores.
    check(
      'el punto hecho a mano conserva sus tiradores con «Suavizado» al máximo',
      JSON.stringify(puntos[1].hOut) === JSON.stringify(pts[1].hOut),
      JSON.stringify(puntos[1].hOut),
    )
    check('y la línea sigue dibujándose', despues.total > 20, String(despues.total))
    await pagina.evaluate(() => window.__store.getState().setShapeBase('smooth', 0))
    await pagina.waitForTimeout(150)
  }

  // --- ⌥ rompe la alineación --------------------------------------------------------
  {
    const t = await pagina.locator('.path-handle').last().boundingBox()
    const hacia = en(0.55, 0.78)
    await pagina.keyboard.down('Alt')
    await pagina.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
    await pagina.mouse.down()
    await pagina.mouse.move(hacia.x, hacia.y, { steps: 8 })
    await pagina.mouse.up()
    await pagina.keyboard.up('Alt')
    await pagina.waitForTimeout(250)
    const p = (await trazado()).points[1]
    const cruz = Math.abs(p.hIn.x * p.hOut.y - p.hIn.y * p.hOut.x)
    const norma = Math.hypot(p.hIn.x, p.hIn.y) * Math.hypot(p.hOut.x, p.hOut.y)
    check('con ⌥ los dos tiradores dejan de ir en línea', norma > 0 && cruz / norma > 0.05, `${cruz / norma}`)
  }

  // --- Mover el punto se lleva sus tiradores -------------------------------------------
  {
    const antes = (await trazado()).points[1]
    const desde = en(0.5, 0.5)
    const hasta = en(0.5, 0.62)
    await pagina.mouse.move(desde.x, desde.y)
    await pagina.mouse.down()
    await pagina.mouse.move(hasta.x, hasta.y, { steps: 6 })
    await pagina.mouse.up()
    await pagina.waitForTimeout(250)
    const despues = (await trazado()).points[1]
    check('arrastrar el punto lo mueve', despues.y > antes.y + 1, JSON.stringify([antes.y, despues.y]))
    check(
      'y sus tiradores viajan con él en vez de borrarse',
      JSON.stringify(despues.hOut) === JSON.stringify(antes.hOut),
      JSON.stringify(despues.hOut),
    )
  }

  // --- Doble clic: esquina ⇄ automático --------------------------------------------------
  {
    const punto = await pagina.locator('.path-point.elegido').first().boundingBox()
    const c = { x: punto.x + punto.width / 2, y: punto.y + punto.height / 2 }
    await pagina.mouse.dblclick(c.x, c.y)
    await pagina.waitForTimeout(250)
    let p = (await trazado()).points[1]
    check(
      'doble clic lo convierte en esquina',
      p.hIn && p.hOut && Math.hypot(p.hIn.x, p.hIn.y) < 1e-6 && Math.hypot(p.hOut.x, p.hOut.y) < 1e-6,
      JSON.stringify(p),
    )
    await pagina.mouse.dblclick(c.x, c.y)
    await pagina.waitForTimeout(250)
    p = (await trazado()).points[1]
    check('y otro doble clic lo devuelve a automático', p.hIn === undefined && p.hOut === undefined, JSON.stringify(p))
  }

  // --- Y sobreviven a cerrar y volver a abrir el proyecto --------------------------------
  {
    const id = (await trazado()).id
    await pagina.evaluate((capa) => {
      const s = window.__store.getState()
      const n = s.layers.find((l) => l.id === capa)
      const puntos = n.shape.points.map((p, i) =>
        i === 1 ? { ...p, hIn: { x: -7, y: -9 }, hOut: { x: 7, y: 9 } } : p,
      )
      s.setPathPoints(capa, puntos)
    }, id)
    // El autoguardado espera a que haya calma.
    await pagina.waitForTimeout(1200)
    await pagina.reload({ waitUntil: 'networkidle' })
    await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
    await pagina.waitForTimeout(400)
    const p = (await trazado())?.points?.[1]
    check(
      'los tiradores siguen ahí al reabrir el proyecto',
      !!p && JSON.stringify(p.hOut) === JSON.stringify({ x: 7, y: 9 }),
      JSON.stringify(p),
    )
  }

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
