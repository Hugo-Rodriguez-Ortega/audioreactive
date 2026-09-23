/**
 * Trazados y la pluma (2026-09-19).
 *
 * Con gestos de verdad: «✎ Trazado», clics en el lienzo, cerrar en el primero,
 * doble clic para editar y arrastrar un punto. Se mide la imagen para el
 * recorte. Lo que se busca:
 *
 *  - que cada clic ponga un punto DONDE se hace clic;
 *  - que clic en el primero cierre y termine;
 *  - que ⌫ quite el último punto y no borre la capa entera;
 *  - que el recorte (Fin al 50 %) enseñe menos línea;
 *  - que editar mueva el punto arrastrado y deshacer lo devuelva de una vez;
 *  - que un clic SOBRE la línea inserte un punto ahí, en su sitio de la lista;
 *  - que un trazado de menos de dos puntos no deje una capa vacía;
 *  - que «Distorsión» (2026-09-23) saque la línea de su sitio, sea determinista
 *    y vuelva a la figura exacta al ponerla a cero.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/trazados.mjs 5199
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
    return n ? { id: n.id, points: n.shape.points, closed: n.shape.params.closed.base } : null
  })

/**
 * El punto de la línea DIBUJADA más cercano a uno de la página.
 *
 * La guía del editor es la misma polilínea que se pinta, así que preguntarle a
 * ella evita que el test tenga que repetir la interpolación del trazado.
 */
const sobreLaLinea = async (objetivo) =>
  pagina.evaluate(({ x, y }) => {
    const guia = document.querySelector('.path-guide')
    const svg = guia.ownerSVGElement.getBoundingClientRect()
    const muestras = guia
      .getAttribute('points')
      .trim()
      .split(' ')
      .map((par) => {
        const [mx, my] = par.split(',').map(Number)
        return { x: svg.left + mx, y: svg.top + my }
      })
    let mejor = muestras[0]
    let dist = Infinity
    for (const m of muestras) {
      const d = Math.hypot(m.x - x, m.y - y)
      if (d < dist) {
        dist = d
        mejor = m
      }
    }
    return mejor
  }, objetivo)

/** Píxeles claros del lienzo (la línea es blanca sobre negro). */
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
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] > 150 && d[i + 2] > 150) n++
    return n
  })

/** La caja de lo dibujado (píxeles claros) y cuántos son. */
const caja = () =>
  pagina.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const c = window.__engine.app.canvas
    const g = document.createElement('canvas')
    g.width = 320
    g.height = 180
    const x = g.getContext('2d')
    x.drawImage(c, 0, 0, 320, 180)
    const d = x.getImageData(0, 0, 320, 180).data
    let n = 0
    let x0 = 320
    let x1 = -1
    let y0 = 180
    let y1 = -1
    for (let i = 0; i < d.length; i += 4) {
      if (!(d[i] > 150 && d[i + 1] > 150 && d[i + 2] > 150)) continue
      n++
      const px = (i / 4) % 320
      const py = Math.floor(i / 4 / 320)
      if (px < x0) x0 = px
      if (px > x1) x1 = px
      if (py < y0) y0 = py
      if (py > y1) y1 = py
    }
    return { n, ancho: x1 - x0, alto: y1 - y0 }
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({ format: { id: 't', label: 't', width: 1920, height: 1080 }, canvasColor: '#000000' })
  })
  await pagina.waitForTimeout(200)
  const lienzo = await pagina.locator('.pixi-host canvas').boundingBox()
  const en = (fx, fy) => ({ x: lienzo.x + fx * lienzo.width, y: lienzo.y + fy * lienzo.height })

  // --- Dibujar un triángulo -------------------------------------------------------
  await pagina.getByRole('button', { name: '✎ Trazado' }).click()
  await pagina.waitForTimeout(200)
  for (const [fx, fy] of [[0.3, 0.3], [0.7, 0.3], [0.5, 0.75]]) {
    const p = en(fx, fy)
    await pagina.mouse.click(p.x, p.y)
    await pagina.waitForTimeout(60)
  }
  let t = await trazado()
  check('cada clic pone un punto', t?.points.length === 3, JSON.stringify(t?.points))
  // El centro de la mesa es el origen; a la izquierda y arriba, negativo.
  check('donde se hace clic', t.points[0].x < 0 && t.points[0].y < 0 && t.points[1].x > 0 && t.points[2].y > 0, JSON.stringify(t.points))

  await pagina.keyboard.press('Backspace')
  t = await trazado()
  check('⌫ quita el último punto y no borra la capa', t?.points.length === 2)
  const p3 = en(0.5, 0.75)
  await pagina.mouse.click(p3.x, p3.y)

  const primero = en(0.3, 0.3)
  await pagina.mouse.click(primero.x, primero.y)
  await pagina.waitForTimeout(150)
  t = await trazado()
  check('clic en el primero cierra el trazado', t.closed === 1 && t.points.length === 3, JSON.stringify(t))
  check('y termina de dibujar', (await pagina.locator('.path-editor').count()) === 0)

  const entero = await claros()
  check('el trazado se dibuja', entero > 50, String(entero))

  // --- El recorte ------------------------------------------------------------------
  await pagina.evaluate(() => window.__store.getState().setShapeBase('trimEnd', 50))
  const medio = await claros()
  check('con «Fin» al 50 % se ve menos línea', medio < entero * 0.75 && medio > entero * 0.25, `${medio} de ${entero}`)
  await pagina.evaluate(() => window.__store.getState().setShapeBase('trimEnd', 100))

  // --- Editar: doble clic y arrastrar un punto --------------------------------------
  const centroTri = en(0.5, 0.45)
  await pagina.mouse.dblclick(centroTri.x, centroTri.y)
  await pagina.waitForTimeout(200)
  check('doble clic en el trazado entra a editarlo', (await pagina.locator('.path-editor').count()) === 1)
  const antes = (await trazado()).points[1]
  const desde = en(0.7, 0.3)
  await pagina.mouse.move(desde.x, desde.y)
  await pagina.mouse.down()
  const hasta = en(0.85, 0.2)
  await pagina.mouse.move(hasta.x, hasta.y, { steps: 5 })
  await pagina.mouse.up()
  const despues = (await trazado()).points[1]
  check('arrastrar mueve el punto', despues.x > antes.x + 5 && despues.y < antes.y, JSON.stringify({ antes, despues }))
  await pagina.evaluate(() => window.__store.getState().undo())
  const deshecho = (await trazado()).points[1]
  check('deshacer devuelve el arrastre de una vez', Math.abs(deshecho.x - antes.x) < 1e-6, JSON.stringify(deshecho))

  // --- Insertar un punto en mitad de un tramo (2026-09-20) ---------------------------
  // Sigue en modo edición. Se apunta a la mitad del lado de arriba del
  // triángulo, pero SOBRE la línea dibujada: con «Suavizado» la curva se comba
  // y no pasa por la recta que une los dos puntos, así que el sitio se saca de
  // la propia guía en vez de calcularlo a mano.
  const enLaLinea = await sobreLaLinea(en(0.5, 0.3))
  await pagina.mouse.move(enLaLinea.x, enLaLinea.y)
  await pagina.waitForTimeout(120)
  check('al pasar por la línea aparece el punto que se añadiría', (await pagina.locator('.path-point.fantasma').count()) === 1)

  const puntosAntes = (await trazado()).points
  await pagina.mouse.down()
  await pagina.mouse.up()
  await pagina.waitForTimeout(120)
  const puntosDespues = (await trazado()).points
  check('clic en la línea añade un punto', puntosDespues.length === puntosAntes.length + 1, `${puntosAntes.length} → ${puntosDespues.length}`)
  // Y va DENTRO del tramo, entre los dos que ya estaban, no al final de la lista.
  check(
    'el punto nuevo entra entre los dos de su tramo',
    Math.abs(puntosDespues[1].x) < Math.abs(puntosAntes[1].x) && puntosDespues[2].x === puntosAntes[1].x,
    JSON.stringify({ antes: puntosAntes, despues: puntosDespues }),
  )
  // El gesto sigue: el punto recién puesto se arrastra sin soltar y volver a coger.
  await pagina.mouse.move(enLaLinea.x, enLaLinea.y)
  await pagina.mouse.down()
  const arriba = en(0.5, 0.15)
  await pagina.mouse.move(arriba.x, arriba.y, { steps: 5 })
  await pagina.mouse.up()
  check('y se puede arrastrar', (await trazado()).points[1].y < puntosDespues[1].y - 5, JSON.stringify((await trazado()).points[1]))

  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.evaluate(() => window.__store.getState().undo())
  check('deshacer devuelve el punto insertado', (await trazado()).points.length === puntosAntes.length, JSON.stringify((await trazado()).points))

  await pagina.keyboard.press('Escape')
  await pagina.waitForTimeout(150)

  // --- «Distorsión» (2026-09-23) ------------------------------------------------------
  // La hermana fuerte de «Suavizado»: no decide cuánto se curva la línea, la
  // saca de su sitio. Se mide la CAJA de la figura, que es lo que crece cuando
  // la línea se va de paseo.
  const quieto = await caja()
  await pagina.evaluate(() => window.__store.getState().setShapeBase('distort', 12))
  await pagina.waitForTimeout(250)
  const torcido = await caja()
  check(
    'la distorsión saca la línea de su sitio',
    torcido.ancho > quieto.ancho + 4 || torcido.alto > quieto.alto + 4,
    JSON.stringify({ quieto, torcido }),
  )
  check('y sigue habiendo línea que ver', torcido.n > quieto.n * 0.4, `${torcido.n} de ${quieto.n}`)

  await pagina.waitForTimeout(200)
  check('el mismo valor pinta lo mismo', JSON.stringify(await caja()) === JSON.stringify(torcido))

  await pagina.evaluate(() => window.__store.getState().setShapeBase('distortSeed', 9))
  await pagina.waitForTimeout(250)
  check('otra semilla, otra forma', JSON.stringify(await caja()) !== JSON.stringify(torcido))

  await pagina.evaluate(() => window.__store.getState().setShapeBase('distortType', 1))
  await pagina.waitForTimeout(250)
  const angular = await caja()
  await pagina.evaluate(() => window.__store.getState().setShapeBase('distortType', 0))
  await pagina.waitForTimeout(250)
  check('«Angular» no pinta lo mismo que «Suave»', JSON.stringify(angular) !== JSON.stringify(await caja()))

  await pagina.evaluate(() => window.__store.getState().setShapeBase('distortPhase', 40))
  await pagina.waitForTimeout(250)
  check('la fase mueve la distorsión', JSON.stringify(await caja()) !== JSON.stringify(torcido))

  await pagina.evaluate(() => window.__store.getState().setShapeBase('distort', 90))
  await pagina.waitForTimeout(250)
  const destrozado = await caja()
  // Al máximo la figura ya no es la que era: la línea da tantas vueltas que
  // pinta muchos más píxeles y su caja no se parece a la del triángulo. No se
  // mide «más ancha» a propósito: retorcida del todo, la caja puede encogerse
  // por un lado y estirarse por el otro (fue lo que pasó al escribir esto).
  check(
    'al máximo la deja irreconocible',
    destrozado.n > quieto.n * 1.4 &&
      Math.abs(destrozado.alto - quieto.alto) + Math.abs(destrozado.ancho - quieto.ancho) > 40,
    JSON.stringify({ quieto, destrozado }),
  )

  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setShapeBase('distort', 0)
    s.setShapeBase('distortPhase', 0)
    s.setShapeBase('distortSeed', 0)
  })
  await pagina.waitForTimeout(250)
  const devuelto = await caja()
  check(
    'a cero vuelve exactamente a la figura de antes',
    JSON.stringify(devuelto) === JSON.stringify(quieto),
    JSON.stringify({ quieto, devuelto }),
  )

  // --- Un trazado vacío no deja capa ---------------------------------------------------
  const capasAntes = await pagina.evaluate(() => window.__store.getState().layers.length)
  await pagina.getByRole('button', { name: '✎ Trazado' }).click()
  await pagina.waitForTimeout(150)
  await pagina.keyboard.press('Escape')
  await pagina.waitForTimeout(150)
  check('terminar sin puntos no deja una capa vacía', (await pagina.evaluate(() => window.__store.getState().layers.length)) === capasAntes)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)
